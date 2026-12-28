#!/bin/bash
# Devuelve la demo a los datos de la semilla (H7, S2): borra los volúmenes `db-data` y `files` y vuelve a migrar y sembrar. Conserva las claves
# (`secrets`), el mapa y los datos del motor de rutas, así que tarda alrededor de un minuto. Las sesiones abiertas dejan de valer.
# Se siembra de nuevo en vez de restaurar una foto porque las fechas de la semilla son relativas al día.
# BORRA TODOS LOS DATOS: se niega si la configuración de la pila no lleva DEMO_MODE=true.
#   infra/scripts/demo-reset.sh          (lo lanza cada noche infra/systemd/onway-demo-reset.timer)
set -euo pipefail

# shellcheck source=infra/scripts/prod-env.sh
. "$(dirname "${BASH_SOURCE[0]}")/prod-env.sh"
cd "$ONWAY_ROOT"

# El valor que recibe de verdad la API con esta configuración. Se pregunta a un contenedor, no al texto de `docker compose config`: ese texto
# lleva también los bloques `x-…` del compose, que dicen `DEMO_MODE: "true"` aunque la API reciba otra cosa.
configured="$(docker compose run --rm --no-deps -T --entrypoint printenv api DEMO_MODE 2>/dev/null || true)"
[ "$configured" = true ] || fail "DEMO_MODE is not true in this stack: nothing was deleted"
# Y la que está en marcha: una pila normal levantada sin modo demo no se borra porque alguien exporte la variable.
running="$(docker compose ps --quiet api)"
if [ -n "$running" ]; then
  docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$running" | grep -x 'DEMO_MODE=true' >/dev/null \
    || fail "the running API is not in demo mode: nothing was deleted"
fi
onway_lock

database="$(onway_volume db-data)"
uploads="$(onway_volume files)"
[ -n "$database" ] && [ -n "$uploads" ] || fail "cannot find the names of the volumes: nothing was deleted"

echo "$(date -Is) demo reset: recreating $database and $uploads"
docker compose rm --stop --force api worker seed migrate db
# Si otro contenedor retiene un volumen, no se borra ninguno: la demo vuelve con los datos que tenía en vez de quedarse a medias.
held="$(docker ps --all --quiet --filter "volume=$database" --filter "volume=$uploads")"
if [ -n "$held" ]; then
  docker compose up --detach --no-build --wait || true
  fail "another container uses the volumes, nothing was deleted: $held"
fi
for volume in "$database" "$uploads"; do
  if onway_volume_exists "$volume"; then docker volume rm "$volume" >/dev/null; fi
done
if ! docker compose up --detach --no-build --wait; then
  docker compose ps --all >&2
  docker compose logs --no-color --tail 50 db migrate seed api >&2
  fail "the stack did not come back after the reset"
fi
echo "$(date -Is) demo reset: done"
