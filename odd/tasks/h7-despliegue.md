# H7 · Despliegue y endurecimiento

Objetivo: publicar OnWay como demo de portfolio, con HTTPS y cuentas compartidas que nadie pueda estropear ni usar para meter datos reales.
Rama: `hito/H7-despliegue`. Entrega: `ask-on-risk`. Pruebas: Vitest (`pnpm check`, `test:api`) y Playwright (`onway-e2e`, puerto 18080).
Alcance de origen: doc 07 §3 (H7) y §4 (12 criterios). **Estado: en curso.**

## Specs

**S1 · Modo demostración.** Con `DEMO_MODE=true`, el servidor rechaza `register`, `forgotPassword`, `resetPassword`, `changePassword`, `updateMe`, `updateMyProfile`, `deleteMyData`, `getInviteCode`, `rotateInviteCode`, `decideSignupRequests` y `updateUser`, y `uploadFile` con `purpose=certificate` (importar GPX/KML sigue disponible).
- Código nuevo `DEMO_RESTRICTED` (403) en `packages/contracts`, traducido en es y fr. Con la variable ausente o en `false`, nada cambia.
- `getHealth` expone `demoMode` para que la web oculte o explique lo restringido; quien decide es el servidor.
- En modo demo una cuenta no se bloquea por fallos de login (si no, cualquiera deja fuera a los demás); lo compensa S3.
- `MAILER=disabled` permite arrancar en producción sin correo y solo se admite con `DEMO_MODE=true`.
- *Supuesto:* el administrador de la demo ve la gestión de usuarios, pero no la cambia.

**S2 · Reinicio nocturno.** Un script recrea los volúmenes `db-data` y `files` y vuelve a migrar y sembrar, conservando `secrets`, `geodata` y los datos del motor.
- Se niega a ejecutarse sin `DEMO_MODE=true`. Se siembra de nuevo, sin restaurar una foto fija, porque las fechas de la semilla son relativas (`daysAgo`) y envejecerían.
- Temporizador en el servidor; un fallo deja rastro y código de salida distinto de 0.

**S3 · Login con límite por IP.** `login` entra en `PublicRateLimiter` antes de calcular Argon2 y responde `RATE_LIMITED` con `retryAfterSeconds`. Valor inicial: 20 intentos cada 10 minutos por IP.

**S4 · HTTPS.** Caddy sirve el dominio en 80 y 443 con certificado automático y HSTS. El almacén de certificados va en un volumen persistente. La pila local sigue en `http://localhost:8080` y ambas comparten cabeceras y rutas, sin duplicarlas.

**S5 · Despliegue repetible.** `infra/compose.prod.yml` usa imágenes de GHCR etiquetadas por commit, sin construir en el servidor. Solo Caddy publica puertos. Rotación de logs en todos los servicios. Un comando despliega una versión y el mismo comando vuelve a la anterior. El CI publica imágenes solo desde `main` y con los trabajos en verde.

**S6 · Copia y restauración ensayada.** Un script hace un volcado cifrado de la base y los archivos, y otro lo restaura en una base vacía. Se ensaya una vez y se documenta con su resultado. Las claves de `secrets` se guardan aparte: sin ellas no se leen documento ni dirección. No hay copia externa diaria (recorte aceptado).

**S7 · Acceso de un clic.** Solo con `demoMode`, el login ofrece «Entrar como coordinador», «Entrar como rescatista» y «Entrar como administrador», en es y fr.

**S8 · Aviso de uso.** La aplicación indica de forma visible, también con la sesión iniciada, que no sirve para rescates reales y que no se escriban datos reales (R-03, R-10).

**S9 · PWA instalable.** Manifest e iconos (192, 512 y *maskable*); Chrome ofrece instalarla en Android y escritorio. Sin modo sin conexión (v2.1).

**S10 · Escaparate.** README con capturas, enlace a la demo, diagrama, 3 o 4 decisiones técnicas y aviso de datos ficticios. Archivo `LICENSE`: aplazado por el usuario (L4). En GitHub, enlace a la demo y *topics*.

**S11 · Resto de H7.** Lector de pantalla, botones de zoom de 29 px, `forced-colors` y francés completo (doc 07); B-04 (tope de `ResetPasswordRequest.token`) y B-05 (aviso de motor caído lento). B-03 sigue en el backlog: con la recuperación desactivada no aplica.

**S12 · Publicación.** Servidor y dominio contratados por el usuario, coste total de 20 €/mes como máximo, comprobador externo sobre `/api/v1/health` y la demo recorrida en la dirección pública.

## Tasks

Todas pendientes, inline salvo que surja un motivo para delegar.

- [x] **T1** (S1) `DEMO_MODE` en el servidor: contrato, regla única por operación, bloqueo por fallos y `MAILER=disabled`; regenerar OpenAPI y doc 06. Hecho cuando: `test:api` prueba cada operación restringida con el modo activo y su comportamiento anterior sin él. Riesgo: 2 y 3.
- [x] **T2** (S3) Límite por IP en `login`. Hecho cuando: la petición 21 responde 429 sin comprobar la contraseña y los límites actuales siguen igual. Riesgo: 2.
- [x] **T3** (S7, S8) Web en modo demo: acceso por rol, aviso visible y acciones restringidas ocultas o explicadas. Hecho cuando: un E2E entra con cada botón y la web normal no los muestra. Riesgo: ninguno.
- [x] **T4** (S11) Accesibilidad pendiente, B-04 y B-05. Hecho cuando: cada punto tiene prueba o medida anotada en el Log. Riesgo: 3 (límite nuevo en el contrato).
- [x] **T5** (S4) Caddy de producción con HTTPS y certificados persistentes. Hecho cuando: con la CA interna de Caddy responde por HTTPS y recrear el contenedor conserva el certificado. Riesgo: 5.
- [x] **T6** (S5) `compose.prod.yml`, publicación en GHCR, despliegue y vuelta atrás. Hecho cuando: se ensayan en local una subida de versión y su vuelta atrás con `smoke.sh` en verde. Riesgo: 5.
- [x] **T7** (S2) Reinicio nocturno. Hecho cuando: tras modificar datos, el script deja la semilla original y las sesiones viejas no valen; sin `DEMO_MODE` no borra nada. Riesgo: 1.
- [x] **T8** (S6) Copia y restauración. Hecho cuando: se restaura en una pila vacía, `smoke.sh` pasa y se descifra un dato sensible de la semilla. Riesgo: 1 y 2.
- [ ] **T9** (S9, S10) PWA, README, capturas y licencia. Hecho cuando: Chrome la da por instalable y el README se entiende sin abrir `docs/`. Riesgo: ninguno.
- [ ] **T10** (S12) Publicar. Hecho cuando: la demostración de H7 se recorre en la dirección pública y pasan los 12 criterios del doc 07. Riesgo: 5.

Orden: T1 y T2 antes que nada público; T5 a T8 se ensayan en local; el servidor se contrata al llegar a T10.

**Decisiones del usuario, solo cuando toque:** contratación de servidor y dominio (T10).

## Log

- **L1 (2026-12-27), petición original:** «que gentl-ai eche un ojo a esta app, y me proponga mejoras para que quede lista paar despliegue. teniendo en cuenta que es un app de aprendizage para el portfolio»
- **L2 (2026-12-27), tras la propuesta (modo demo, HTTPS, límite de login, despliegue repetible, escaparate y los dos recortes):** «ahora que uso gentle-ai creo que es innecesario tener .claude y toda esta infraestructura de skills y demás. es así? que te parece si me eliminas lo innecesario y me haces un plan o editas/sustituyes lo necesario en el supuesto plan.md que haya, que la verda que no lo encuentro, para implementar esas mejoras»
- Evidencia de partida: `infra/Caddyfile` solo escucha en `:8080` con `auto_https off`; `infra/docker/web.Dockerfile` pone `XDG_DATA_HOME` en `/tmp`; `PublicOperation` cubre `register`, `forgotPassword` y `resetPassword`, no `login`; no hay `LICENSE`, manifest ni `logging:` en compose.
- Recortes respecto al H7 original: sin Resend (las cuentas son `@example.org`) y sin copia externa diaria (los datos se reinician cada noche). Anotados en los docs 01 (D-36), 04 y 07.
- **L3 (2026-12-27):** «haz el commit y empieza con el modo demo. además intenta implementar en automatico todo lo que puedas sin mi interacción. confio en que lo harás muy bien. tienes permiso para hacer los commits y lo que haga falta para que hagas las tareas»
- **T1.** RED: 19 de 25 pruebas de `demo-mode.test.ts` en rojo antes de implementar. GREEN: suite `test:api` completa, unitarias y contrato. La lista vive en `packages/contracts/src/demo.ts` y la aplica el interceptor, después de sesión, CSRF y rol.
- **T2.** RED y GREEN en `auth.test.ts` (petición 21) e `identity-config.test.ts`. Añadido `LOGIN_MAX_ATTEMPTS`: el E2E y el humo entran decenas de veces desde una sola IP. Intermitente visto una vez y no reproducido en 4 repeticiones: `privacy.test.ts`, «shows who read my sensitive data».
- **T3.** RED y GREEN en `apps/web/test/demo-mode.test.tsx`; E2E `h7-demo-mode.spec.ts` (proyecto `demo-mode`). E2E completo: 227 de 227. La captura del Inicio a 1905 px enseñó la franja del aviso cortada a 600 px (ancho máximo de los párrafos): corregida y fijada en el E2E.
- **T4.** RED y GREEN para el tope del token (1024), el tope de `isAvailable()` (1,5 s) y los botones del mapa (`--tap`). Accesibilidad de Lighthouse (árbol de accesibilidad, nombres, contraste): 100 en acceso (móvil), Inicio, misión, ruta, crear misión y equipos. Francés: las cadenas iguales a las españolas son cognados o nombres propios. **Sin comprobar:** un lector de pantalla real y `forced-colors` en Windows real (usuario).
- **T5 a T8.** Ensayo y resultados en `infra/DESPLIEGUE.md` («Ensayo»). La configuración local de Caddy adaptada a JSON es idéntica a la anterior. Los pasos nuevos del CI (reinicio, copia y restauración) se ejecutaron en local leyendo `ci.yml`.
- **T7, fallo encontrado al ensayar:** la guarda leía `docker compose config`, donde `x-demo-env` dice `DEMO_MODE: "true"` aunque la API reciba otra cosa, y borró datos de la pila de ensayo. Ahora lee el valor en un contenedor de la API; el CI lo prueba con un bloque señuelo.
- **T6.** `smoke.sh` gasta 10 inicios de sesión (una sesión por cuenta) para caber en el límite de 20 de la demo. Resuelto B-06.
- **T9.** RED y GREEN en `apps/web/test/pwa.test.ts`; en Chromium, `Page.getInstallabilityErrors` sin errores salvo el modo incógnito de Playwright (E2E). README y capturas (`docs/capturas/`) hechos. **Falta** el archivo `LICENSE` (decisión del usuario, propuesta: MIT) y, tras publicar, el enlace a la demo y los *topics* de GitHub.
- **Verificador independiente (Sonnet, sobre `f470256..HEAD`): sin bloqueantes.** Corregido de sus avisos: `updateMe` entra en la lista de S1 (un visitante podía poner un nombre real y dejar la cuenta en francés); `backup.sh --secrets` se niega si no hay claves; la copia anota con qué claves va (`keys-id`) y `restore.sh` lo comprueba; `demo-reset.sh` no borra nada si otro contenedor retiene un volumen; `prod-env.sh` no arrastra una versión anterior; `deploy.sh` rechaza ramas locales. **Se queda así:** un visitante puede escribir texto libre en misiones, rutas, equipos y habilidades hasta el reinicio nocturno, porque es lo que enseña la demo.
- **Revisión nativa (consentida por el usuario el 2026-12-27), solo sobre las correcciones finales:** cuatro ángulos, aprobada tras una corrección. Encontró dos fallos en `restore.sh`: rechazaba copias anteriores a `keys-id` e ignoraba sin avisar un archivo de claves con el volumen ya creado. Queda abierto, menor: `onway_keys_id` calla los errores de Docker y puede culpar a las claves de un fallo que no es suyo. Los commits de T1 a T8 dan riesgo alto en `review assess` y no han pasado por la revisión nativa; sí por el verificador independiente.
- **Verificación final.** Tras las correcciones: `pnpm check`, formato, contrato, `test:api` (728) y los pasos nuevos del CI en verde. E2E: 228 de 228 en una pila nueva. En las pasadas anteriores salieron dos fallos ajenos a H7: una carrera en `h1-demo.spec.ts` (pulsaba antes de que el diálogo tomara el foco; corregida, 24 de 24 repeticiones) y el choque de códigos de equipo en una pila de pruebas muy usada (ya conocido).
- **L4 (2026-12-28), sobre la licencia MIT:** «todavía no, es posible que mas adelante. de momento yo le daré uso». Sin `LICENSE`: todos los derechos reservados. No bloquea H7.
- **CI de la PR #41 (2026-12-28), fallo corregido.** `h5-usuarios-demo.spec.ts` perdía la búsqueda o los filtros: `setSearchParams` parte del último render y dos cambios seguidos se pisaban. Nuevo `useUrlParams` (`apps/web/src/hooks/`), que usan usuarios, registro de accesos, listas y biblioteca. RED y GREEN en `use-url-params.test.tsx`; `pnpm check` en verde y 48 de 48 en los E2E relacionados, en una pila nueva. E2E completo: pendiente del CI.
- **L5 (2026-12-28), servidor:** «ya tengo un dominio y vps contratado, pero el vps no tiene mucha capacidad y lo estoy usando para otros 2 proyectos. he pensado en desplegar OnWay en un pc q ue no uso en casa.» El VPS usa Caddy. Aprobado: modo detrás de otro proxy, con el VPS de entrada y un túnel WireGuard.
- **T10, modo detrás de otro proxy.** `compose.proxy.yml`, `Caddyfile.proxy` y guía en `infra/DESPLIEGUE.md`; el despliegue directo no cambia. RED (con `Caddyfile.prod`) y GREEN en `infra/tests/edge-proxy.sh`, que también corre en el CI. Ensayo con la API real y dos visitantes: el primero recibe 429 en la petición 21 aunque falsee `X-Forwarded-For`; el segundo sigue recibiendo 401. **Sin comprobar:** el túnel WireGuard y el arranque tras reiniciar el equipo. Verificador independiente (Sonnet): sin bloqueantes; sus avisos sobre la guía, corregidos.
- **T10, primer despliegue (2026-12-28).** Servidor en casa detrás del VPS: túnel, certificado y web pública funcionan. El humo falla en el motor de rutas (`bad MD5 for navarra`): Geofabrik redirige ahora los archivos de cada región y retiró la instantánea `261031`; `prepare.sh` guardaba la página de la redirección. Arreglo: `curl -L` en las tres peticiones, con la última edición como respaldo (ya previsto). RED (`bad MD5 for andorra`) y GREEN (`network ready`) con una región real. `routing-regression.sh` desde cero, con las siete regiones: todos los criterios pasan; pico de memoria 2028 MiB (antes 1770). **Sin comprobar:** el motor en el servidor, el reinicio nocturno y el arranque tras reiniciar el equipo. Riesgo: 5.
- **L6 (2026-12-28), contenido de la demo:** «todas las rutas y las misiones de local las quiero en produccion. todas las hice yo y son ficticias. […] quiero eliminar todo lo ficticio de la demo e introducir lo que tengo en local». Nombres: las dos primeras misiones, tal cual (formato de aviso del 112); la tercera, «v36a desprendimiento de roca golpea en cabeza»; rutas repetidas, renombradas por su origen.
- **T10, contenido de la demo publicada.** `DEMO_CONTENT=public` (lo exporta `prod-env.sh`) siembra `data/seed/public-demo`: 3 misiones y 14 rutas (15 versiones) exportadas de la pila local, con sus tipos de vía. Las sintéticas siguen siendo las de las pruebas. RED y GREEN en `demo-data.test.ts`; `seed.test.ts` 36 de 36 sobre PostGIS. Ensayo con el DEM y el motor reales en una pila aparte: humo en verde, y distancia, desnivel, pendiente y tramos de las 15 versiones iguales a los de local. Riesgo: ninguno de datos existentes (la semilla solo añade).
