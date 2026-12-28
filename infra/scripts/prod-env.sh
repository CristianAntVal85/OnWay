#!/bin/bash
# Entorno común de los scripts del servidor (deploy, demo-reset, backup, restore). Se carga con `.`, no se ejecuta.
# Lee la configuración de la máquina de ONWAY_ENV_FILE (por defecto /etc/onway/onway.env, fuera del repositorio) si existe: SITE_ADDRESS y, si se
# quiere, NOMINATIM_CONTACT y ONWAY_BACKUP_PASSPHRASE_FILE. La versión en marcha es el commit que tiene el repositorio del servidor.
ONWAY_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ONWAY_ENV_FILE="${ONWAY_ENV_FILE:-/etc/onway/onway.env}"
if [ -r "$ONWAY_ENV_FILE" ]; then
  set -a
  # shellcheck source=/dev/null
  . "$ONWAY_ENV_FILE"
  set +a
fi
export COMPOSE_FILE="${COMPOSE_FILE:-compose.yml:infra/compose.prod.yml}"
# Misiones y rutas de la demo publicada (`data/seed/public-demo`): las leen la semilla y `smoke.sh`.
export DEMO_CONTENT="${DEMO_CONTENT:-public}"
# Siempre el commit actual: una terminal con este entorno ya cargado no debe arrastrar la versión de antes de un despliegue.
ONWAY_VERSION="$(git -C "$ONWAY_ROOT" rev-parse HEAD)"
export ONWAY_VERSION

fail() {
  echo "FAIL: $*" >&2
  exit 1
}

# Una sola operación a la vez (un reinicio nocturno no puede pisar un despliegue): cerrojo sobre la carpeta del repositorio.
onway_lock() {
  exec 9<"$ONWAY_ROOT"
  flock -n 9 || fail "another OnWay operation is running (deploy, demo-reset, backup or restore)"
}

# Nombre real en Docker de un volumen de la pila (`db-data` -> `onway_db-data`).
onway_volume() {
  docker compose config --format json | sed -n '/^  "volumes": {/,$p' | sed -n "/^    \"$1\": {/,/}/s/.*\"name\": \"\([^\"]*\)\".*/\1/p"
}

onway_volume_exists() { docker volume inspect "$1" >/dev/null 2>&1; }

# Huella de las dos claves de los datos sensibles del volumen `secrets` (doc 04 §6.3), para saber si una copia y unas claves van juntas. Falla si
# falta alguna. No revela nada: las claves son 48 bytes al azar.
onway_keys_id() {
  docker compose run --rm --no-deps -T --entrypoint sh secrets -c \
    'cd /secrets && test -s sensitive/key && test -s fingerprint/key && cat sensitive/key fingerprint/key | sha256sum' 2>/dev/null | cut -d " " -f 1
}
