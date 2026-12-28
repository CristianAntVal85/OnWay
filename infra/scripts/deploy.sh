#!/bin/bash
# Despliega una versión en el servidor; el mismo comando con el commit anterior vuelve atrás (H7, S5).
#   infra/scripts/deploy.sh <commit>
# Pone el repositorio del servidor en ese commit (compose, scripts y migración 0001 son de la misma versión que las imágenes), descarga sus
# imágenes, levanta la pila y pasa `smoke.sh` por la dirección pública. Si las imágenes no están, no toca lo que está en marcha.
# Las migraciones son aditivas: al volver atrás, la base se queda con las columnas nuevas y el código anterior las ignora.
# ONWAY_PUBLIC_URL cambia la dirección del humo (por defecto https://SITE_ADDRESS); solo hace falta para ensayar con otros puertos.
set -euo pipefail

# Todo dentro de una función: bash la lee entera antes de empezar y el cambio de commit puede reescribir este archivo.
main() {
  [ $# -eq 1 ] || { echo "usage: infra/scripts/deploy.sh <commit>" >&2; exit 2; }
  # shellcheck source=infra/scripts/prod-env.sh
  . "$(dirname "${BASH_SOURCE[0]}")/prod-env.sh"
  cd "$ONWAY_ROOT"
  onway_lock
  [ -n "${SITE_ADDRESS:-}" ] || fail "SITE_ADDRESS is not set (see $ONWAY_ENV_FILE)"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || fail "the repository has local changes: commit or discard them first"

  # Una rama local no avanza con `git fetch`: desplegaría una versión vieja sin avisar.
  ! git show-ref --verify --quiet "refs/heads/$1" || fail "$1 is a local branch: use a commit or origin/$1"
  git fetch --quiet origin
  local previous target
  previous="$(git rev-parse HEAD)"
  target="$(git rev-parse --verify --quiet "$1^{commit}")" || fail "unknown commit: $1"

  git checkout --quiet --detach "$target"
  export ONWAY_VERSION="$target"
  if ! docker compose pull --quiet; then
    git checkout --quiet --detach "$previous"
    fail "the images of $target cannot be downloaded (was it published by the CI?): nothing changed, still on $previous"
  fi

  if ! docker compose up --detach --no-build --remove-orphans --wait; then
    docker compose ps --all >&2
    fail "$target does not start. To go back: infra/scripts/deploy.sh $previous"
  fi
  local url="${ONWAY_PUBLIC_URL:-https://$SITE_ADDRESS}"
  # La primera vez Caddy tarda unos segundos en obtener el certificado.
  curl --silent --output /dev/null --fail --retry 18 --retry-delay 5 --retry-all-errors "$url/api/v1/health" || true
  if ! infra/scripts/smoke.sh "$url"; then
    fail "$target is running but the smoke test fails. If visitors changed the demo data, run infra/scripts/demo-reset.sh and repeat the smoke test. To go back: infra/scripts/deploy.sh $previous"
  fi
  echo "deployed $target (before: $previous)"
}

main "$@"
exit
