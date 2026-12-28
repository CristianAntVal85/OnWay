#!/bin/bash
# Copia de seguridad cifrada (H7, S6). Necesita la pila en marcha y gpg.
#   infra/scripts/backup.sh <carpeta>            base de datos y archivos subidos -> <carpeta>/onway-<fecha>/
#   infra/scripts/backup.sh --secrets <archivo>  las claves del volumen `secrets`, en un archivo aparte
# Guarda las claves en otro sitio que las copias: sin ellas, el documento y la dirección de los perfiles no se pueden leer (doc 04 §6.3).
# La contraseña del cifrado (AES-256) sale de ONWAY_BACKUP_PASSPHRASE_FILE, un archivo que solo pueda leer su dueño.
set -euo pipefail
umask 077

# shellcheck source=infra/scripts/prod-env.sh
. "$(dirname "${BASH_SOURCE[0]}")/prod-env.sh"

usage() { echo "usage: infra/scripts/backup.sh <directory> | --secrets <file>" >&2; exit 2; }
[ $# -ge 1 ] || usage

passphrase="${ONWAY_BACKUP_PASSPHRASE_FILE:-}"
[ -n "$passphrase" ] && [ -s "$passphrase" ] || fail "ONWAY_BACKUP_PASSPHRASE_FILE must point to a file with the passphrase"
[ -z "$(find -L "$passphrase" -perm /077)" ] || fail "$passphrase can be read by others: chmod 600"
passphrase="$(realpath "$passphrase")"
encrypt() { gpg --batch --yes --quiet --no-symkey-cache --pinentry-mode loopback --passphrase-file "$passphrase" --symmetric --cipher-algo AES256 --output "$1"; }

if [ "$1" = --secrets ]; then
  [ $# -eq 2 ] || usage
  target="$(realpath -m "$2")"
  [ ! -e "$target" ] || fail "$target already exists"
  cd "$ONWAY_ROOT"
  onway_lock
  # Sin esto, un proyecto equivocado crearía un volumen vacío y la copia de las claves saldría vacía y «bien».
  keys="$(onway_volume secrets)"
  [ -n "$keys" ] && onway_volume_exists "$keys" || fail "this stack has no secrets volume (wrong project?)"
  [ -n "$(onway_keys_id || true)" ] || fail "the secrets volume has no keys for the personal data: nothing was saved"
  trap 'rm -f "$target.partial"' EXIT
  docker compose run --rm --no-deps -T --entrypoint tar secrets -C /secrets -cf - . | encrypt "$target.partial"
  mv "$target.partial" "$target"
  echo "secrets saved in $target: keep it away from the backups"
  exit 0
fi

[ $# -eq 1 ] || usage
target="$(realpath -m "$1")/onway-$(date -u +%Y%m%dT%H%M%SZ)"
[ ! -e "$target" ] || fail "$target already exists"
cd "$ONWAY_ROOT"
onway_lock
partial="$target.partial"
mkdir -p "$partial"
trap 'rm -rf "$partial"' EXIT

# Primero la base y después los archivos: un archivo que llegue en medio sobra, pero no falta.
docker compose exec -T db pg_dump --username postgres --format custom onway | encrypt "$partial/database.dump.gpg"
docker compose exec -T api tar -C /files -cf - . | encrypt "$partial/files.tar.gpg"
echo "$ONWAY_VERSION" >"$partial/version"
# Con qué claves se cifraron los datos personales: `restore.sh` lo compara antes de dar la restauración por buena.
keys_id="$(onway_keys_id || true)"
[ -n "$keys_id" ] || fail "cannot read the keys of the personal data"
echo "$keys_id" >"$partial/keys-id"
(cd "$partial" && sha256sum database.dump.gpg files.tar.gpg version keys-id >SHA256SUMS)
mv "$partial" "$target"
echo "backup saved in $target"
