# Infraestructura local de OnWay

Detalle de los servicios de `compose.yml`. Para publicar y operar la demo: [DESPLIEGUE.md](DESPLIEGUE.md). Los comandos están en `CLAUDE.md` («Comandos»).

## Correo (`Mailer`)

**Correo** (H5-acceso): el puerto `Mailer` tiene un solo adaptador, `ConsoleMailer`, que escribe en el registro del `api` una línea JSON `{"event":"mail","kind","to","locale","link"}` (con el enlace `PUBLIC_BASE_URL/reset-password#token=…`; `docker compose logs api`).

Variables `MAILER` (`console`, o `disabled` solo con `DEMO_MODE=true`), `MAILER_ALLOW_CONSOLE` (con `NODE_ENV=production` hay que ponerla a `true`) y `PUBLIC_BASE_URL` (origen de los enlaces, sin barra final). **Con `NODE_ENV=production` las tres son obligatorias** (sin ellas el `api` y el `worker` no arrancan, con un mensaje claro); fuera de producción tienen valores de desarrollo. `infra/compose.yml` las fija para `api` y `worker`: `MAILER=console`, `MAILER_ALLOW_CONSOLE=true` y `PUBLIC_BASE_URL=http://localhost:${ONWAY_HTTP_PORT:-8080}` (`ONWAY_PUBLIC_URL` del `.env` la sustituye); la superposición E2E las hereda (18080 en el E2E). `MAILER_ALLOW_CONSOLE` es un interruptor de la pila local, E2E y CI: la demo pública usa `MAILER=disabled` (`compose.prod.yml`).

El apoyo del E2E (`apps/web/e2e/support/stack.ts`, analizador puro en `mail-log.ts`) lee el último enlace enviado a un correo (`lastPasswordResetMail`, con `since` opcional) y el código de invitación vigente (`currentInviteCode`).

Los endpoints públicos de acceso tienen límite por IP y operación, en memoria del `api`: `login` 20 por 10 min (`LOGIN_MAX_ATTEMPTS`; la pila local y la del E2E usan 1000, porque todo llega de la misma dirección), `register` 10 por 10 min, `forgotPassword` 5 por hora y `resetPassword` 10 por hora, con `RATE_LIMITED` y `retryAfterSeconds` (el humo gasta una de `forgotPassword`; `docker compose restart api` vacía la cuenta).

`TRUSTED_PROXIES` decide de quién se cree `X-Forwarded-For` (por defecto los rangos privados, porque a la API solo llega Caddy).

Lo que ocurre con la solicitud de alta: la cuenta queda *pendiente* (puede iniciar sesión y ve la espera) hasta que el administrador la decide en `/admin`; el código de invitación (16 caracteres en grupos de 4) lo ve y regenera solo el administrador, y regenerarlo invalida el anterior en el acto. `forgotPassword` responde 202 igual exista o no el correo y no espera al `Mailer`.

## Certificados (H5-habilidades)

Los certificados de los cursos son archivos privados del volumen `files` (`FILES_DIR`), que montan `api`, `worker` y también `seed`: la semilla crea las entradas de `rescatista1` a `5` y un PDF inventado de `rescatista1` («Certificado de demostración · datos ficticios»), de forma idempotente (sin `FILES_DIR` falla, no en silencio). Se abren con un enlace firmado de 5 minutos (`/api/v1/certificates/<token>`), que Caddy sirve con su propia CSP, distinta de la general (`handle /api/v1/certificates/*`). `smoke.sh` lista las habilidades de `rescatista1` y abre su certificado (200 `application/pdf`).

## Claves de los datos sensibles (H5-perfil)

Documento y dirección del rescatista se guardan cifrados con AES-256-GCM, y el documento lleva una huella HMAC-SHA256 para detectar duplicados (doc 04 §6.3, doc 05 §7). Las dos claves son archivos del volumen `secrets`, que el servicio `secrets` genera la primera vez (`sensitive/key` y `fingerprint/key`, 48 bytes al azar en hexadecimal) y que montan **solo** `api` y `seed` (`SENSITIVE_KEY_FILE`, `DOCUMENT_HASH_KEY_FILE`). La API deriva de cada una, con HKDF-SHA256, la clave de 32 bytes que usa; sin los archivos no arranca. No están en la base ni en sus copias.

**Si se pierden, se pierden el documento y la dirección de todos los perfiles** (riesgo aceptado, doc 05 §7). Por eso `secrets` y `db-data` van juntos: borrar uno sin el otro deja la base con datos que no se pueden leer; `docker compose down -v` borra los dos. Una pila sembrada antes de H5 recibe las claves en el siguiente `up` y la semilla completa entonces los perfiles de demostración. Rotar la clave (`key_id`) no está construido: hoy todo usa `key_id = 1`.

## Datos geográficos (`geodata`)

**`geodata`** (H1) es un servicio de un solo uso con su volumen (`onway_geodata`): la primera vez descarga el DEM Copernicus GLO-30 de los Pirineos (12 teselas, 466 MB), un extracto PMTiles del mapa base (403 MB) y las fuentes y sprites de su estilo (14 MB); ~90 s con buena conexión, nada la segunda vez. Si una descarga falla, la pila arranca igual y se degrada. Fuentes, licencias y atribuciones: `docs/04` §9.0.

Nada de esto se descarga en CI ni en el E2E (superposición `infra/compose.e2e.yml`: DEM sintético de `data/seed/dem` y `providers-stub` con respuestas fijas de Nominatim y Open-Meteo).

La búsqueda de direcciones usa el Nominatim público, al que la aplicación se identifica con la página del proyecto (`NOMINATIM_CONTACT` en `.env` la sustituye).

El mapa (H1-T6): el extracto y sus fuentes los sirve Caddy en `/tiles/`; satélite y topográfico los piden directamente al navegador los WMTS de IGN España y Francia (únicos anfitriones de terceros, en `apps/web/src/map/ign.ts` y en la CSP de `infra/Caddyfile`; el resto del navegador solo habla con el propio origen).

## Motor de rutas y trabajos (`routing-data`, `routing`, `worker`)

**Motor de rutas y trabajos** (H3): `routing-data` (un solo uso, imagen Debian con osmium) baja de Geofabrik las siete regiones de los Pirineos (~1,3 GB, MD5 comprobado; si la instantánea fijada ya no está publicada, la última disponible), las recorta a lon −1,9…3,3 / lat 42,0…43,2 (`--strategy simple`: sin nodos fuera del DEM) y convierte el DEM de OnWay al formato del motor (`build-hgt`, 12 teselas × ~43 s); `routing` es GraphHopper 11.1 con el perfil de `infra/routing/mountain.json`, grafo en el volumen `routing-graph`, sin salida a Internet, y `worker` es la misma imagen de la API con `src/worker.ts` (cola pg-boss, salud en :3001).

Sin red de caminos el motor queda en reposo sano y la API responde `ROUTING_UNAVAILABLE`; tras bajarla hay que reiniciar `routing` (`docker compose restart routing`).

La superposición E2E usa la red inventada `data/seed/network.osm`, sin descargas (el motor arranca en ~3 s).

Cambiar `mountain.json` pide revisar los pesos con `specs/H3-generacion-rutas/revision-pesos.md` y repetir la regresión real.
