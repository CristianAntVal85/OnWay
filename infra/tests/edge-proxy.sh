#!/bin/bash
# Prueba de `Caddyfile.proxy` (OnWay detrás de otro proxy, `compose.proxy.yml`): visitante -> Caddy de entrada -> Caddy de OnWay -> API.
# La API es un doble que devuelve el X-Forwarded-For que recibe: de ahí sale la IP del límite de inicios de sesión (`client-ip.ts`).
# Solo necesita Docker; no toca la pila ni sus volúmenes. Uso: infra/tests/edge-proxy.sh [Caddyfile a probar]
set -euo pipefail
cd "$(dirname "$0")/../.."
config="$PWD/infra/${1:-Caddyfile.proxy}"
image="$(sed -n 's/^ARG CADDY_IMAGE=//p' infra/docker/web.Dockerfile)"
id="onway-edge-test-$$"
site=demo.example.org
tmp="$(mktemp -d)"
cleanup() {
  docker rm -f "$id-api" "$id-web" "$id-edge" >/dev/null 2>&1 || true
  docker network rm "$id" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
fail() {
  echo "FAIL: $*" >&2
  docker logs "$id-web" 2>&1 | tail -5 >&2
  exit 1
}

docker network create "$id" >/dev/null
ip_of() { docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$1"; }
printf '{\n\tauto_https off\n}\nhttp://:3000 {\n\trespond "xff=[{http.request.header.X-Forwarded-For}]"\n}\n' >"$tmp/api"
printf '{\n\tauto_https off\n}\nhttp://%s {\n\treverse_proxy web:80\n}\n' "$site" >"$tmp/edge"
chmod -R a+rX "$tmp"

docker run -d --name "$id-api" --network "$id" --network-alias api -v "$tmp/api:/etc/caddy/Caddyfile:ro" "$image" >/dev/null
docker run -d --name "$id-edge" --network "$id" --network-alias edge -v "$tmp/edge:/etc/caddy/Caddyfile:ro" "$image" >/dev/null
edge="$(ip_of "$id-edge")"
docker run -d --name "$id-web" --network "$id" --network-alias web -e SITE_ADDRESS="$site" -e EDGE_PROXY_ADDRESS="$edge" \
  -v "$config:/etc/caddy/Caddyfile:ro" -v "$PWD/infra/site.caddy:/etc/caddy/site.caddy:ro" "$image" >/dev/null

# Un visitante es un contenedor con su propia IP, que además intenta falsear su dirección. Primera línea: su IP; después, la respuesta.
visit() {
  docker run --rm --network "$id" --entrypoint sh "$image" -c \
    "hostname -i; wget -S -q -O - -T 5 --header 'Host: $site' --header 'X-Forwarded-For: 203.0.113.9' http://$1/api/v1/anything 2>&1" || true
}

for _ in $(seq 20); do
  seen="$(visit edge)"
  grep -q 'xff=' <<<"$seen" && break
  sleep 0.5
done
visitor="$(head -1 <<<"$seen" | tr -d ' ')"
grep -qF "xff=[$visitor, $edge]" <<<"$seen" || fail "the API must see the visitor ($visitor) and then the edge ($edge): $seen"
echo "ok  the API sees the visitor's address, not the edge proxy's nor a forged one"
grep -qi 'strict-transport-security: max-age=31536000' <<<"$seen" || fail "no HSTS header: $seen"
echo "ok  HSTS is kept"

direct="$(visit web)"
grep -q ' 403' <<<"$direct" || fail "a visit that does not come from the edge proxy must get 403: $direct"
! grep -q 'xff=' <<<"$direct" || fail "a direct visit reached the API: $direct"
echo "ok  a visit that skips the edge proxy is refused"
