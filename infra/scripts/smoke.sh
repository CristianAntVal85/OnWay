#!/bin/sh
# Comprobación de humo de la pila de `docker compose up`: salud, página de acceso y el ciclo
# login -> getMe -> logout con cookie y CSRF, para un administrador, un coordinador y dos rescatistas (uno con el perfil incompleto). Comprueba también el acceso de H5:
# el administrador lee el código de invitación y los demás reciben 403, lista a los usuarios (H5-usuarios; un coordinador recibe 403 y la ficha no trae documento ni dirección), `register` con un código inválido da REGISTRATION_FAILED,
# `forgotPassword` responde 202, los equipos (H5-equipos: 4 con su código, selector de rescatistas sin contacto, 403 del rescatista y alias del responsable en Mis misiones) y la bandeja del administrador trae la solicitud de `pendiente@example.org`.
# Y la privacidad (H6): historial de rescatista4, registro de accesos de rescatista1 y la lectura auditada del administrador. No registra ninguna cuenta ni
# envía ningún correo (el correo del `forgotPassword` no existe); solo deja en el registro de accesos la línea de esa lectura.
# En modo demostración (D-36) comprueba que el código de invitación, `register` y `forgotPassword` respondan DEMO_RESTRICTED.
# Con DEMO_CONTENT=public (lo exporta prod-env.sh) espera las misiones y rutas de la demo publicada (data/seed/public-demo) en vez de las sintéticas.
# Uso (desde la raíz del repositorio): infra/scripts/smoke.sh [URL]   (por defecto http://localhost:8080)
# La contraseña es la ficticia y pública de data/seed/demo.json (R-10); no hay ninguna otra.
# También comprueba en la base real los roles (regla inviolable 1): necesita `docker compose` y el servicio `db`;
# con SMOKE_SKIP_DB_ROLES=1 se omite (por ejemplo, al probar un despliegue remoto por URL).
set -eu

base="${1:-http://localhost:8080}"
if [ "${DEMO_CONTENT:-}" = public ]; then
  public=1 active_routes=14 active_mission='v36a desprendimiento de roca golpea en cabeza' rescuer_routes=4 unavailable_routes=0
else
  public=0 active_routes=5 active_mission='Simulacro ficticio · Valle de Ordesa' rescuer_routes=3 unavailable_routes=1
fi
seed="$(dirname "$0")/../../data/seed/demo.json"
password="$(sed -n 's/.*"demoPassword": *"\([^"]*\)".*/\1/p' "$seed")"
[ -n "$password" ] || { echo "demoPassword not found in $seed" >&2; exit 1; }
jars="$(mktemp -d)"
jar="$jars/anonymous"
trap 'rm -rf "$jars"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
status() { curl -s -o /dev/null -w '%{http_code}' "$@"; }

# Una sola sesión por cuenta para todo el script (la demo pública admite 20 inicios de sesión por IP cada 10 minutos; aquí se gastan 10).
# Deja en `jar` la cookie y en `csrf` el testigo de esa cuenta.
login_as() {
  jar="$jars/$1"
  if [ ! -s "$jar.body" ]; then
    curl -s -c "$jar" -H 'Content-Type: application/json' -d "{\"email\":\"$1\",\"password\":\"$password\"}" "$base/api/v1/auth/login" >"$jar.body"
  fi
  csrf="$(sed -n 's/.*"csrfToken":"\([^"]*\)".*/\1/p' "$jar.body")"
  [ -n "$csrf" ] || fail "login $1: no csrfToken: $(cat "$jar.body")"
}

[ "$(status "$base/api/v1/health")" = 200 ] || fail "GET /api/v1/health is not 200"
# Con el modo demostración (D-36) algunas operaciones están cerradas: se comprueba que lo estén en vez de su resultado normal.
demo=0
if curl -s "$base/api/v1/health" | grep -q '"demoMode":true'; then demo=1; fi
curl -fs "$base/" | grep -q '<div id="root">' || fail "the web shell is not served at /"
[ "$(status "$base/missions")" = 200 ] || fail "deep links do not fall back to index.html"
echo "ok  health and web shell"

# curl guarda la cookie Secure y la devuelve a http://localhost (contexto seguro), como hacen los navegadores.
check_account() {
  email="$1" role="$2" step="$3"
  jar="$jars/check"
  : >"$jar"
  body="$(curl -s -c "$jar" -b "$jar" -H 'Content-Type: application/json' \
    -d "{\"email\":\"$email\",\"password\":\"$password\"}" "$base/api/v1/auth/login")"
  echo "$body" | grep -q "\"nextStep\":\"$step\"" || fail "login $email: unexpected nextStep: $body"
  [ -z "$role" ] || echo "$body" | grep -q "\"role\":\"$role\"" || fail "login $email: role is not $role"
  csrf="$(echo "$body" | sed -n 's/.*"csrfToken":"\([^"]*\)".*/\1/p')"
  [ -n "$csrf" ] || fail "login $email: no csrfToken"
  [ "$(status -b "$jar" "$base/api/v1/auth/me")" = 200 ] || fail "getMe with the session cookie is not 200 ($email)"
  [ "$(status -b "$jar" -X POST "$base/api/v1/auth/logout")" = 403 ] || fail "logout without CSRF must be 403 ($email)"
  [ "$(status -b "$jar" -X POST -H "X-CSRF-Token: $csrf" "$base/api/v1/auth/logout")" = 204 ] || fail "logout with CSRF is not 204 ($email)"
  [ "$(status -b "$jar" "$base/api/v1/auth/me")" = 401 ] || fail "the session still works after logout ($email)"
  echo "ok  $email ${role:-pending} -> $step"
}

check_account admin@example.org admin home
check_account coordinador@example.org coordinator home
check_account rescatista1@example.org rescuer home
check_account rescatista6@example.org rescuer complete-profile
check_account pendiente@example.org "" awaiting-approval

# Altitud del servidor (H1-T4): un punto de los Pirineos lo resuelve el DEM local (Copernicus o el sintético del E2E); es solo para el personal.
check_elevation() {
  login_as "$1"
  code="$(status -b "$jar" "$base/api/v1/geo/elevation?lat=42.63&lon=-0.1")"
  [ "$code" = "$2" ] || fail "getElevation as $1 must be $2, got $code"
}
check_elevation coordinador@example.org 200
body="$(curl -s -b "$jar" "$base/api/v1/geo/elevation?lat=42.63&lon=-0.1")"
echo "$body" | grep -Eq '"elevationM":-?[0-9]+(\.[0-9]+)?' || fail "getElevation returned no altitude: $body"
check_elevation rescatista1@example.org 403
echo "ok  getElevation: coordinator 200 with an altitude, rescuer 403"

# Entorno (H1-T5): el tiempo puede venir del proveedor real, de la caché o no estar disponible, pero la respuesta es siempre 200 y trae
# luz y luna calculadas en local. Lo piden también el rescatista y la posición se redondea (la respuesta devuelve la celda de ~1 km).
check_environment() {
  login_as "$1"
  code="$(status -b "$jar" "$base/api/v1/environment?lat=42.634567&lon=-0.104321")"
  [ "$code" = 200 ] || fail "getEnvironment as $1 must be 200, got $code"
  body="$(curl -s -b "$jar" "$base/api/v1/environment?lat=42.634567&lon=-0.104321")"
  echo "$body" | grep -Eq '"weather":\{"status":"(ok|stale|unavailable)"' || fail "getEnvironment returned no weather block: $body"
  echo "$body" | grep -q '"sun":{' || fail "getEnvironment returned no sun: $body"
  echo "$body" | grep -q '"moon":{' || fail "getEnvironment returned no moon: $body"
  echo "$body" | grep -q '"lat":42.63,' || fail "getEnvironment did not round the position to its cell: $body"
  echo "$body" | grep -q '42.634567' && fail "getEnvironment echoed the exact position"
  return 0
}
check_environment coordinador@example.org
check_environment rescatista1@example.org
echo "ok  getEnvironment: coordinator and rescuer 200 with weather, sun and moon, position rounded"

# Perfil (H5-perfil): el de rescatista1 viene completo de la semilla, con el documento y la dirección enmascarados (sus datos en claro no
# salen en la lectura del perfil) y en claro solo a petición suya; el coordinador no tiene vía a los datos sensibles (INV-18).
login_as rescatista1@example.org
body="$(curl -s -b "$jar" "$base/api/v1/my/profile")"
echo "$body" | grep -q '"status":"complete"' || fail "rescatista1's profile is not complete: $body"
echo "$body" | grep -q '"masked":"•••••••1R"' || fail "getMyProfile does not mask the document: $body"
echo "$body" | grep -q '00000001R' && fail "getMyProfile showed the document in clear"
echo "$body" | grep -q 'Inventado' && fail "getMyProfile showed the street"
[ "$(curl -s -b "$jar" -o /dev/null -w '%{http_code}' "$base/api/v1/my/profile/sensitive")" = 200 ] || fail "getMySensitive for the rescuer is not 200"
curl -s -b "$jar" "$base/api/v1/my/profile/sensitive" | grep -q '"number":"00000001R"' || fail "getMySensitive does not decrypt the document"
login_as coordinador@example.org
[ "$(status -b "$jar" "$base/api/v1/my/profile/sensitive")" = 403 ] || fail "a coordinator must get 403 on /my/profile/sensitive"
echo "ok  profile: rescatista1 complete and masked, sensitive data in clear only for them, coordinator 403"

# Cursos y habilidades (H5-habilidades): rescatista1 trae de la semilla 3 entradas y el certificado PDF inventado del primer curso. Lo abre con el
# enlace firmado (200 `application/pdf`, `inline`, con la CSP propia de esa ruta); el coordinador, sin participación suya, recibe 404 (INV-28).
login_as rescatista1@example.org
skills="$(curl -s -b "$jar" "$base/api/v1/my/skills")"
[ "$(echo "$skills" | grep -o '"hasCertificate"' | wc -l)" = 3 ] || fail "rescatista1 must list 3 courses and skills: $skills"
echo "$skills" | grep -q '"name":"Primeros auxilios en montaña"' || fail "the first course of rescatista1 is missing: $skills"
skill_id="$(echo "$skills" | sed -n 's/.*"id":"\([^"]*\)","name":"Primeros auxilios en montaña".*/\1/p')"
[ -n "$skill_id" ] || fail "cannot find the id of the course with certificate: $skills"
link="$(curl -s -b "$jar" -X POST -H "X-CSRF-Token: $csrf" "$base/api/v1/skills/$skill_id/certificate-link")"
url="$(echo "$link" | sed -n 's/.*"url":"\([^"]*\)".*/\1/p')"
case "$url" in /api/v1/certificates/*) ;; *) fail "getCertificateLink did not return a same-origin path: $link" ;; esac
headers="$(curl -s -D - -o /dev/null -b "$jar" "$base$url")"
echo "$headers" | head -1 | grep -q ' 200' || fail "openCertificate is not 200: $headers"
echo "$headers" | grep -qi '^content-type: application/pdf' || fail "the certificate is not application/pdf: $headers"
echo "$headers" | grep -qi '^content-disposition: inline' || fail "the certificate is not inline: $headers"
echo "$headers" | grep -qi "^content-security-policy:.*object-src 'self'" || fail "the certificate route lacks its own CSP: $headers"
curl -s -b "$jar" "$base$url" | head -c 5 | grep -q '%PDF-' || fail "the certificate is not a PDF"
login_as coordinador@example.org
[ "$(status -b "$jar" -X POST -H "X-CSRF-Token: $csrf" "$base/api/v1/skills/$skill_id/certificate-link")" = 404 ] || fail "a coordinator without a participation of rescatista1 must get 404 on the certificate link"
echo "ok  skills: rescatista1 lists 3, opens the demo PDF with a signed link (inline, own CSP), a coordinator without participation gets 404"

# Biblioteca de rutas (H2-T6): la semilla deja 6 rutas ficticias (5 activas y 1 archivada); el coordinador las lista, el administrador las lee y el rescatista no.
# Se exporta una a GPX y se comprueba que no lleva autor.
check_routes() {
  login_as "$1"
  code="$(status -b "$jar" "$base/api/v1/routes?pageSize=50")"
  [ "$code" = "$2" ] || fail "listRoutes as $1 must be $2, got $code"
}
check_routes coordinador@example.org 200
routes="$(curl -s -b "$jar" "$base/api/v1/routes?pageSize=50")"
echo "$routes" | grep -Eq '"total":[0-9]+' || fail "listRoutes returned no total: $routes"
[ "$(echo "$routes" | grep -o '"previewGeometry"' | wc -l)" -ge "$active_routes" ] || fail "listRoutes must list the $active_routes active demo routes: $routes"
if [ "$public" = 0 ]; then
  curl -s -b "$jar" "$base/api/v1/routes?status=archived&q=Camino%20antiguo" | grep -q 'Camino antiguo' || fail "the archived demo route is not in the archived list"
fi
first="$(echo "$routes" | sed -n 's/.*"items":\[{"id":"\([^"]*\)".*/\1/p')"
[ -n "$first" ] || fail "listRoutes returned no id: $routes"
export_file="$(curl -s -b "$jar" "$base/api/v1/routes/$first/export")"
echo "$export_file" | grep -q '<trk>' || fail "exportRoute returned no track"
echo "$export_file" | grep -Eq '<author|@' && fail "exportRoute carries an author or an e-mail"
check_routes admin@example.org 200
check_routes rescatista1@example.org 403
echo "ok  routes: coordinator lists the $active_routes active demo routes and exports one without author, administrator reads, rescuer 403"

# Rutas en la misión (H4-T7): la semilla pone 4 rutas en la misión activa. En la sintética, «Valle de Ordesa», el coordinador las ve todas (incluida la de versión
# fijada en borrador); el rescatista solo las de versión validada fijada: 3 de las 4, y una de ellas marcada como no disponible (INV-05, RF-508).
# En la publicada las 4 están validadas, y lo que el rescatista no ve son las misiones en planificación.
login_as coordinador@example.org
missions="$(curl -s -b "$jar" "$base/api/v1/missions?status=active&pageSize=50")"
mission="$(echo "$missions" | sed -n 's/.*"id":"\([^"]*\)","name":"'"$active_mission"'".*/\1/p')"
[ -n "$mission" ] || fail "the active demo mission is not listed: $missions"
staff_routes="$(curl -s -b "$jar" "$base/api/v1/missions/$mission/routes")"
[ "$(echo "$staff_routes" | grep -o '"previewGeometry"' | wc -l)" = 4 ] || fail "the coordinator must see the 4 routes of the demo mission: $staff_routes"
if [ "$public" = 0 ]; then
  echo "$staff_routes" | grep -q 'Variante de la Pradera' || fail "the coordinator does not see the route pinned to a Draft"
  echo "$staff_routes" | grep -q '"newerValidatedVersion":{' || fail "the demo mission shows no newer validated version notice"
fi
login_as rescatista1@example.org
my_routes="$(curl -s -b "$jar" "$base/api/v1/my/missions/$mission/routes")"
[ "$(echo "$my_routes" | grep -o '"previewGeometry"' | wc -l)" = "$rescuer_routes" ] || fail "the rescuer must see $rescuer_routes of the 4 routes of the demo mission: $my_routes"
echo "$my_routes" | grep -q 'Variante de la Pradera' && fail "the rescuer sees a route whose pinned version is a Draft"
if [ "$public" = 1 ]; then
  curl -s -b "$jar" "$base/api/v1/my/missions?pageSize=50" | grep -q 'v46a precipitado' && fail "the rescuer sees a mission in planning"
fi
[ "$(echo "$my_routes" | grep -o '"status":"unavailable"' | wc -l)" = "$unavailable_routes" ] || fail "the rescuer must see $unavailable_routes routes marked unavailable: $my_routes"
echo "$my_routes" | grep -Eq '"note"|validatedBy' && fail "the rescuer's routes carry a note or who validated"
echo "ok  demo mission: coordinator sees its 4 routes, rescuer sees $rescuer_routes ($unavailable_routes marked unavailable) and no Draft"

# Voluntarios (H6-voluntariado): la semilla asigna un equipo a la misión activa (sus miembros, aceptados) y deja a rescatista2 ofrecido.
# Las listas llevan solo el alias (D-35, RN-21): ni nombre ni contacto. El rescatista no lee la bandeja (403).
login_as coordinador@example.org
[ "$(status -b "$jar" "$base/api/v1/missions/$mission/participations?status=accepted")" = 200 ] || fail "the coordinator cannot list the participants of the demo mission"
accepted="$(curl -s -b "$jar" "$base/api/v1/missions/$mission/participations?status=accepted")"
echo "$accepted" | grep -q '"alias":"' || fail "the demo mission has no accepted participant with an alias: $accepted"
echo "$accepted" | grep -q '"origin":"team"' || fail "the demo mission has no participant accepted through a team: $accepted"
echo "$accepted" | grep -Eq '"displayName"|"fullName"|"phone"|"email"|@example\.org' && fail "the list of participants carries personal data: $accepted"
pending="$(curl -s -b "$jar" "$base/api/v1/missions/$mission/participations?status=pending")"
echo "$pending" | grep -q '"origin":"volunteer"' || fail "the demo mission has no pending volunteer: $pending"
login_as rescatista1@example.org
[ "$(status -b "$jar" "$base/api/v1/missions/$mission/participations?status=pending")" = 403 ] || fail "a rescuer can read the volunteers of a mission"
echo "ok  volunteers: coordinator lists the participants of the demo mission by alias only (one through a team, one volunteer pending), rescuer 403"

# Acceso (H5-acceso): código de invitación, registro con un código inválido, recuperación de contraseña y bandeja de solicitudes.
# Los límites de peticiones de los endpoints públicos son por IP (forgotPassword: 5 por hora): repetir esta comprobación más veces en
# una hora, desde la misma pila arrancada, da 429 RATE_LIMITED; `docker compose restart api` vacía la cuenta.
login_as admin@example.org
invite="$(curl -s -b "$jar" "$base/api/v1/admin/invite-code")"
if [ "$demo" = 1 ]; then
  invite_code="no code in demo mode"
  invite_note="getInviteCode closed by the demo mode"
  echo "$invite" | grep -q '"code":"DEMO_RESTRICTED"' || fail "getInviteCode must answer DEMO_RESTRICTED in demo mode (the answer is not printed)"
else
  invite_code="$(echo "$invite" | sed -n 's/.*"code":"\([^"]*\)".*/\1/p')"
  invite_note="getInviteCode 200 with a code"
  [ "${#invite_code}" -ge 10 ] || fail "getInviteCode as the administrator returned no code of 10 or more characters (the code is not printed)"
  echo "$invite" | grep -q '"rotatedAt"' || fail "getInviteCode returned no rotatedAt"
fi
for who in coordinador@example.org rescatista1@example.org; do
  login_as "$who"
  [ "$(status -b "$jar" "$base/api/v1/admin/invite-code")" = 403 ] || fail "getInviteCode as $who must be 403"
done
login_as admin@example.org
signups="$(curl -s -b "$jar" "$base/api/v1/admin/signup-requests?status=pending&pageSize=50")"
echo "$signups" | grep -q '"email":"pendiente@example.org"' || fail "listSignupRequests does not list the pending request of pendiente@example.org: $signups"
echo "$signups" | grep -q "$invite_code" && fail "listSignupRequests carries the invite code"
echo "ok  admin: $invite_note (coordinator and rescuer 403); the inbox lists the pending request of pendiente@example.org"

# Usuarios (H5-usuarios): el administrador lista a los miembros (la semilla trae 9: 1 administrador, 2 coordinadores y 6 rescatistas, y la
# solicitud pendiente no cuenta), un coordinador recibe 403, y la ficha de rescatista1 trae sus habilidades y ni documento ni dirección.
login_as admin@example.org
users="$(curl -s -b "$jar" "$base/api/v1/admin/users?pageSize=50")"
[ "$(echo "$users" | grep -o '"userId"' | wc -l)" -ge 9 ] || fail "listUsers must list at least 9 users: $users"
echo "$users" | grep -q '"email":"pendiente@example.org"' && fail "listUsers lists the pending request of pendiente@example.org"
found="$(curl -s -b "$jar" "$base/api/v1/admin/users?q=rescatista1&pageSize=50")"
user_id="$(echo "$found" | sed -n 's/.*"userId":"\([^"]*\)","displayName":"[^"]*","email":"rescatista1@example.org".*/\1/p')"
[ -n "$user_id" ] || fail "cannot find rescatista1 in listUsers: $found"
detail="$(curl -s -b "$jar" "$base/api/v1/admin/users/$user_id")"
echo "$detail" | grep -q '"skills":\[{' || fail "getUser for rescatista1 carries no skills: $detail"
echo "$detail" | grep -Eq '"(document|address)"' && fail "getUser carries a document or an address: $detail"
echo "$detail" | grep -q '00000001R' && fail "getUser carries the document number"
login_as coordinador@example.org
[ "$(status -b "$jar" "$base/api/v1/admin/users?pageSize=50")" = 403 ] || fail "listUsers as the coordinator must be 403"
echo "ok  users: the administrator lists 9 or more members (not the pending one), getUser of rescatista1 has skills and no document or address, the coordinator gets 403"

# Equipos (H5-equipos): el coordinador lista los equipos activos, entre ellos los 4 de la semilla con su código (una pila con datos del E2E
# o de una revisión puede tener más); rescatista1 recibe 403; el selector de
# rescatistas no trae contacto; y Mis misiones de rescatista1 trae el alias del responsable (nunca su nombre).
login_as coordinador@example.org
teams="$(curl -s -b "$jar" "$base/api/v1/teams?status=active&pageSize=100")"
[ "$(echo "$teams" | grep -o '"memberCount"' | wc -l)" -ge 4 ] || fail "listTeams must list at least the 4 demo teams: $teams"
for team_code in BSC BNS TRL SBN; do echo "$teams" | grep -q "\"code\":\"$team_code\"" || fail "listTeams has no team with the code $team_code: $teams"; done
rescuers="$(curl -s -b "$jar" "$base/api/v1/rescuers?pageSize=50")"
[ "$(echo "$rescuers" | grep -o '"userId"' | wc -l)" = 5 ] || fail "listRescuers must offer the 5 rescuers with a complete profile: $rescuers"
echo "$rescuers" | grep -Eq '@|phone|document|address' && fail "listRescuers carries contact or personal data: $rescuers"
echo "$rescuers" | grep -q '"alias":"' || fail "listRescuers carries no alias (D-35): $rescuers"
echo "$rescuers" | grep -q '"displayName"' && fail "listRescuers carries the name (D-35): $rescuers"
# B-07 (D-35): los miembros de un equipo y el responsable de las misiones salen por su alias, nunca por su nombre.
team_id="$(echo "$teams" | sed -n 's/.*"id":"\([^"]*\)","name":"[^"]*","locality":"[^"]*","code":"BSC".*/\1/p')"
[ -n "$team_id" ] || fail "no id for the demo team BSC: $teams"
team="$(curl -s -b "$jar" "$base/api/v1/teams/$team_id")"
echo "$team" | grep -Eq '"members":\[\{"id":"[^"]*","alias":"[a-z]' || fail "getTeam of BSC carries no member alias (D-35): $team"
echo "$team" | grep -Eq '"displayName"|@|phone' && fail "getTeam of BSC carries names or contact data: $team"
missions="$(curl -s -b "$jar" "$base/api/v1/missions?status=planning&pageSize=50")"
echo "$missions" | grep -Eq '"coordinator":\{"id":"[^"]*","alias":"[a-z]' || fail "listMissions carries no coordinator alias (D-35): $missions"
echo "$missions" | grep -q '"displayName"' && fail "listMissions carries the name of the coordinator: $missions"
login_as rescatista1@example.org
[ "$(status -b "$jar" "$base/api/v1/teams")" = 403 ] || fail "listTeams as rescatista1 must be 403"
[ "$(status -b "$jar" "$base/api/v1/rescuers")" = 403 ] || fail "listRescuers as rescatista1 must be 403"
my_missions="$(curl -s -b "$jar" "$base/api/v1/my/missions?pageSize=50")"
echo "$my_missions" | grep -Eq '"coordinatorAlias":"[a-z]' || fail "listMyMissions of rescatista1 carries no coordinatorAlias: $my_missions"
echo "$my_missions" | grep -q '"coordinatorName":"' && fail "listMyMissions of rescatista1 carries the name of the coordinator: $my_missions"
echo "ok  teams: the coordinator lists the active teams, the 4 demo ones with their code, the rescuer picker has 5 people and no contact, team members and mission responsibles by alias (B-07), rescatista1 gets 403 and sees the alias of the responsible, not the name"

# Privacidad (H6-privacidad): el historial de rescatista4 (la semilla cierra «Maladeta» con él confirmado; solo en una base creada desde H6:
# en una pila más antigua la misión ya estaba cerrada y no se toca, INV-11), el registro de accesos de rescatista1 y la lectura auditada del administrador,
# que deja su línea en el registro (INV-19). El coordinador recibe 403 en ambas. No borra nada: eliminar los datos lo prueba el E2E.
login_as coordinador@example.org
closed="$(curl -s -b "$jar" "$base/api/v1/missions?status=closed&pageSize=50")"
closed_id="$(echo "$closed" | sed -n 's/.*"id":"\([^"]*\)","name":"Simulacro ficticio · Maladeta".*/\1/p')"
# La demo publicada no tiene ninguna misión cerrada: el historial responde, vacío.
[ -n "$closed_id" ] || [ "$public" = 1 ] || fail "the closed demo mission is not listed: $closed"
attendees=0
[ -z "$closed_id" ] || attendees="$(curl -s -b "$jar" "$base/api/v1/missions/$closed_id/participations?status=accepted" | sed -n 's/.*"total":\([0-9]*\).*/\1/p')"
login_as rescatista4@example.org
history="$(curl -s -b "$jar" "$base/api/v1/my/history?pageSize=50")"
echo "$history" | grep -Eq '"total":[0-9]+' || fail "listMyHistory of rescatista4 returned no page: $history"
if [ "${attendees:-0}" -gt 0 ]; then
  echo "$history" | grep -q 'Simulacro ficticio · Maladeta' || fail "listMyHistory of rescatista4 does not show «Maladeta»: $history"
  history_note="with «Maladeta»"
elif [ "$public" = 1 ]; then
  history_note="(the published demo has no closed mission)"
else
  history_note="(this database predates H6: «Maladeta» has no participants)"
fi
login_as rescatista1@example.org
[ "$(status -b "$jar" "$base/api/v1/my/access-log")" = 200 ] || fail "listMyAccessLog of rescatista1 is not 200"
login_as admin@example.org
rescuer_id="$(curl -s -b "$jar" "$base/api/v1/admin/users?q=rescatista1@example.org" | sed -n 's/.*"userId":"\([^"]*\)".*/\1/p' | head -1)"
[ -n "$rescuer_id" ] || fail "the administrator does not find rescatista1"
before="$(curl -s -b "$jar" "$base/api/v1/admin/audit-log?onlyAccessToPersonalData=true&userId=$rescuer_id&pageSize=1" | sed -n 's/.*"total":\([0-9]*\).*/\1/p')"
sensitive_out="$(curl -s -w ' %{http_code}' -b "$jar" -X POST -H "X-CSRF-Token: $csrf" "$base/api/v1/admin/users/$rescuer_id/sensitive")"
[ "${sensitive_out##* }" = 200 ] || fail "readUserSensitive of rescatista1 is not 200: $sensitive_out"
echo "$sensitive_out" | grep -q '"number":"00000001R"' || fail "readUserSensitive does not decrypt the document"
after="$(curl -s -b "$jar" "$base/api/v1/admin/audit-log?onlyAccessToPersonalData=true&userId=$rescuer_id&pageSize=1")"
echo "$after" | grep -q '"action":"sensitive_data_read"' || fail "the read left no line in listAuditLog: $after"
[ "$(echo "$after" | sed -n 's/.*"total":\([0-9]*\).*/\1/p')" = "$((before + 1))" ] || fail "the read must add exactly one line to the register ($before before): $after"
login_as coordinador@example.org
[ "$(status -b "$jar" "$base/api/v1/admin/audit-log")" = 403 ] || fail "listAuditLog as coordinator must be 403"
[ "$(status -b "$jar" -X POST "$base/api/v1/admin/users/$rescuer_id/sensitive")" = 403 ] || fail "readUserSensitive as coordinator must be 403"
echo "ok  privacy: rescatista4's history $history_note, rescatista1's access log, the administrator's read is audited (one more line), coordinator 403 on both"

register_body="{\"email\":\"smoke-register@example.org\",\"password\":\"$password\",\"passwordConfirm\":\"$password\",\"displayName\":\"Smoke ficticio\",\"inviteCode\":\"INVALID-CODE-0000\",\"locale\":\"es\"}"
register_out="$(curl -s -w ' %{http_code}' -H 'Content-Type: application/json' -d "$register_body" "$base/api/v1/auth/register")"
register_code=REGISTRATION_FAILED register_status=422
if [ "$demo" = 1 ]; then register_code=DEMO_RESTRICTED register_status=403; fi
echo "$register_out" | grep -q "\"code\":\"$register_code\"" || fail "register with an invalid code must answer $register_code: $register_out"
[ "${register_out##* }" = "$register_status" ] || fail "register with an invalid code must be $register_status: $register_out"
login_as admin@example.org
curl -s -b "$jar" "$base/api/v1/admin/signup-requests?status=pending&pageSize=50" | grep -q 'smoke-register@example.org' && fail "register with an invalid code left a request behind"
echo "ok  register with an invalid code -> $register_status $register_code, nothing registered"

forgot_out="$(curl -s -w ' %{http_code}' -H 'Content-Type: application/json' -d '{"email":"nadie-smoke@example.org"}' "$base/api/v1/auth/password/forgot")"
if [ "$demo" = 1 ]; then
  [ "${forgot_out##* }" = 403 ] && echo "$forgot_out" | grep -q '"code":"DEMO_RESTRICTED"' || fail "forgotPassword must be 403 DEMO_RESTRICTED in demo mode: $forgot_out"
  echo "ok  forgotPassword -> 403 DEMO_RESTRICTED"
else
  [ "${forgot_out##* }" = 202 ] || fail "forgotPassword for an unknown address must be 202 (429 means more than 5 calls in the last hour): $forgot_out"
  echo "$forgot_out" | grep -q '"ok":true' || fail "forgotPassword must answer {ok:true}: $forgot_out"
  echo "ok  forgotPassword for an unknown address -> 202 {ok:true}"
fi

wrong="$(status -H 'Content-Type: application/json' -d '{"email":"admin@example.org","password":"incorrecta-incorrecta"}' "$base/api/v1/auth/login")"
[ "$wrong" = 401 ] || fail "wrong credentials must be 401, got $wrong"
echo "ok  wrong credentials -> 401"

# Los roles de ejecución no saltan la seguridad por filas (regla inviolable 1, doc 05): ni superusuario, ni BYPASSRLS, ni dueños
# de objetos, y onway_app no es miembro de ningún otro rol (no puede heredar el poder del propietario).
# El superusuario entra por el socket del contenedor: la base no publica ningún puerto.
if [ "${SMOKE_SKIP_DB_ROLES:-0}" = 1 ]; then
  echo "skip database role check (SMOKE_SKIP_DB_ROLES=1)"
else
  root="$(cd "$(dirname "$0")/../.." && pwd)"
  sql="SELECT
    (SELECT count(*) FROM pg_roles WHERE rolname IN ('onway_app', 'onway_owner', 'onway_platform')),
    (SELECT count(*) FROM pg_roles WHERE rolname IN ('onway_app', 'onway_owner', 'onway_platform')
       AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication)),
    (SELECT count(*) FROM pg_class c JOIN pg_roles r ON r.oid = c.relowner WHERE r.rolname IN ('onway_app', 'onway_platform')),
    (SELECT count(*) FROM pg_auth_members m JOIN pg_roles r ON r.oid = m.member WHERE r.rolname IN ('onway_app', 'onway_platform')),
    (SELECT count(*) FROM pg_tables WHERE schemaname = 'public' AND tableowner = 'onway_owner')"
  roles="$(cd "$root" && docker compose exec -T db psql -U postgres -d onway -At -F ' ' -c "$sql")" || fail "cannot query pg_roles in the db container"
  # found | privileged | owned by app/platform | memberships of app/platform | tables owned by onway_owner
  set -- $roles
  [ "$1" = 3 ] || fail "expected the 3 onway roles, found $1"
  [ "$2" = 0 ] || fail "an onway role is superuser, BYPASSRLS, CREATEROLE, CREATEDB or REPLICATION"
  [ "$3" = 0 ] || fail "onway_app or onway_platform own database objects"
  [ "$4" = 0 ] || fail "onway_app or onway_platform are members of another role"
  [ "$5" -gt 0 ] || fail "onway_owner owns no tables"
  echo "ok  onway_app, onway_platform and onway_owner: no superuser, no BYPASSRLS; the app roles own nothing and inherit nothing"
fi

# H3: el worker de cálculos está sano (toma los trabajos de la cola).
if [ "${SMOKE_SKIP_ROUTING:-0}" = 1 ]; then
  echo "skip worker check (SMOKE_SKIP_ROUTING=1)"
else
  root="$(cd "$(dirname "$0")/../.." && pwd)"
  (cd "$root" && docker compose exec -T worker node -e "fetch('http://127.0.0.1:3001/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))") \
    || fail "the worker does not answer /health: see docker compose logs worker"
  echo "ok  the calculation worker answers /health"
fi

# H3: el motor de rutas responde y no está en reposo (si la descarga de la red de caminos falló, el motor espera y la API
# responde ROUTING_UNAVAILABLE: una instalación sana no debería estar así).
if [ "${SMOKE_SKIP_ROUTING:-0}" = 1 ]; then
  echo "skip routing engine check (SMOKE_SKIP_ROUTING=1)"
else
  root="$(cd "$(dirname "$0")/../.." && pwd)"
  (cd "$root" && docker compose exec -T routing sh -c 'test ! -e /tmp/degraded && curl -fsS http://127.0.0.1:8989/health >/dev/null') \
    || fail "the routing engine is not serving (no road network, or not healthy): see docker compose logs routing-data routing"
  echo "ok  the routing engine answers /health"
fi

echo "smoke test passed"
