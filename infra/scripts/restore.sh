#!/bin/bash
# Restaura una copia de `backup.sh` en una pila VACÍA (H7, S6): se niega si ya existe la base de datos o los archivos. Nunca borra nada.
#   infra/scripts/restore.sh <carpeta onway-…> [<archivo de claves>]
# El archivo de claves (`backup.sh --secrets`) hace falta en una máquina nueva; si el volumen `secrets` ya existe, se usa ese y no se pasa.
# Restaura con la misma versión que hizo la copia (archivo `version`) o una posterior: las migraciones que falten se aplican al arrancar.
set -euo pipefail

# shellcheck source=infra/scripts/prod-env.sh
. "$(dirname "${BASH_SOURCE[0]}")/prod-env.sh"

[ $# -ge 1 ] && [ $# -le 2 ] || { echo "usage: infra/scripts/restore.sh <backup directory> [<secrets file>]" >&2; exit 2; }
backup="$(realpath "$1")"
secrets_file="${2:+$(realpath "$2")}"
passphrase="${ONWAY_BACKUP_PASSPHRASE_FILE:-}"
[ -n "$passphrase" ] && [ -s "$passphrase" ] || fail "ONWAY_BACKUP_PASSPHRASE_FILE must point to a file with the passphrase"
passphrase="$(realpath "$passphrase")"
decrypt() { gpg --batch --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-file "$passphrase" --decrypt "$1"; }
exists() { docker volume inspect "$1" >/dev/null 2>&1; }

cd "$ONWAY_ROOT"
onway_lock

# Todas las comprobaciones antes de crear nada.
(cd "$backup" && sha256sum --check --quiet SHA256SUMS) || fail "the backup is damaged"
for file in "$backup/database.dump.gpg" "$backup/files.tar.gpg" ${secrets_file:+"$secrets_file"}; do
  decrypt "$file" >/dev/null || fail "cannot decrypt $file (wrong passphrase?)"
done
for name in db-data files; do
  volume="$(onway_volume "$name")"
  [ -n "$volume" ] || fail "cannot find the name of the volume $name"
  ! exists "$volume" || fail "$volume already exists: restore only into an empty stack"
done
keys="$(onway_volume secrets)"
[ -n "$keys" ] || fail "cannot find the name of the volume secrets"
if exists "$keys"; then
  [ -z "$secrets_file" ] || fail "$keys already exists: run it without the secrets file, or start from a machine without that volume"
else
  [ -n "$secrets_file" ] || fail "$keys does not exist: pass the secrets file (backup.sh --secrets) or the encrypted personal data will be unreadable"
fi

trap 'echo "restore interrupted: this stack is incomplete. Remove the volumes it created before trying again." >&2' ERR
if [ -n "$secrets_file" ]; then
  decrypt "$secrets_file" | docker compose run --rm --no-deps -T --entrypoint tar secrets -C /secrets -xf -
fi
docker compose up --detach --no-build --wait db
# --create: la base se borra y se crea con su dueño y sus permisos; los roles ya los ha creado el primer arranque.
decrypt "$backup/database.dump.gpg" \
  | docker compose exec -T db pg_restore --username postgres --dbname postgres --clean --if-exists --create --exit-on-error
decrypt "$backup/files.tar.gpg" | docker compose run --rm --no-deps -T --entrypoint tar api -C /files -xf -
docker compose up --detach --no-build --wait
echo "restored $backup"
