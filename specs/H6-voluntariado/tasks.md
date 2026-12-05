# H6-voluntariado · Tareas

Plan: `specs/H6-voluntariado/plan.md`. Las tareas van en orden de dependencia, con un commit por tarea: `<tipo>(H6-voluntariado): Tn <resumen>`.

- [x] **T1. Contrato, decisiones y documentos de entrada.** Cubre D-V1 a D-V9, RN-21 y D-22 con alias, y las notas de las 9 operaciones.
  - **Qué se hace:**
    - **Contrato:** los cambios de `participations.ts` (`alias` en lugar de `displayName` en la fila y en el candidato, `fullName` en la ficha) y de `teams.ts` (`alias` en `RescuerPickerItem`). También las notas de `endpoints.ts`, tal como las describe el plan §3.
    - **Pruebas del contrato:** en `behavior.test.ts`, los ejemplos con alias y el rechazo de `displayName`, `fullName`, `phone` y `email` en la fila y en el candidato.
    - **Regenerar** el OpenAPI y el doc 06, con su registro de cambios.
    - **Doc 01:** D-22, RF-803 y RN-21 con alias, y D-V2 con su registro.
    - **Doc 02:** §3.7 con D-V3, D-V4 y D-V9.
    - **Doc 03:** §8.6 con D-V5 y D-V6.
    - **Doc 07:** el aviso de partición de H6.
    - **Backlog:** B-02 y la issue nueva.
    - **Compilación:** si la API o la web dejan de compilar por los campos renombrados, se rellenan con un valor provisional (`alias: ''`) y se anota. La lógica llega en T3 y T4.
  - **Archivos:** `packages/contracts/src/participations.ts`, `packages/contracts/src/teams.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/test/behavior.test.ts`, `apps/api/src/teams/rescuers.service.ts` (provisional), `docs/01-vision-y-requisitos.md`, `docs/02-flujo-coordinador-y-vistas.md`, `docs/03-modelo-de-dominio.md`, `docs/06-contratos-de-api.md`, `docs/07-plan-de-implementacion.md` y `docs/backlog-post-mvp.md`.
  - **Comprobación:** `pnpm --filter @onway/contracts gen:openapi && pnpm --filter @onway/contracts gen:doc gen/ && pnpm check @onway/contracts && pnpm typecheck`.
  - **Hecho cuando:** las pruebas del contrato pasan (incluida la de RN-21 con alias), `pnpm typecheck` está en verde en todo el monorepo y el doc 06 está regenerado.

- [x] **T2. Las invariantes de participación en la base.** Cubre INV-09, INV-10, INV-12, INV-20, INV-27 e INV-11. Sin migración: prueba lo que ya hacen 0004, 0007 y 0008.
  - **Qué se hace:** con SQL directo como `onway_app` y el contexto de `fixture.ts`:
    - **INV-09:** el rescatista no puede insertar la fila de otro, ni con `origin` `team` o `coordinator`, ni en una misión en planificación o cerrada.
    - **INV-10:** el rescatista no puede pasar su fila a `accepted`.
    - **INV-12:** la fila de la misma persona no se puede duplicar.
    - **INV-20:** con el perfil incompleto, nadie crea una fila Pendiente.
    - **INV-27:** `participated` en una fila no aceptada falla, y pasar de Aceptado a Quitado limpia la asistencia.
    - **Transiciones:** las válidas de la tabla del plan §2, más dos no válidas: Retirado → Aceptado y No seleccionado → Quitado.
    - **INV-11:** con la misión cerrada, cualquier escritura falla.
    - **INV-28:** `contact_select`, como coordinador, con y sin participación.
  - **Archivos:** nuevo `apps/api/test/db/participations-policy.test.ts`; si hace falta un ayudante, se toca `apps/api/test/db/fixture.ts`.
  - **Comprobación:** `pnpm --filter @onway/api test:db participations-policy`.
  - **Hecho cuando:** cada invariante de la lista tiene al menos un caso que pasa y otro que falla, contra PostGIS real.

- [x] **T3. Ofrecerse y retirar la oferta.** Cubre RF-605, INV-09, INV-12, INV-20, RN-15 y S-01. Operaciones `offerToMission` y `withdrawOffer`, y `CURRENT_MILESTONE = 'H6'`.
  - **Qué se hace:** `MyMissionsService.offer` y `withdraw`, con el orden y los errores del plan §3, la línea de historial de cada paso y los dos métodos del controlador.
  - **Pruebas:**
    - ofrecerse y retirar, y volver a ofrecerse tras retirar;
    - `ALREADY_OFFERED` estando Pendiente, Aceptado, No seleccionado o Quitado;
    - `PROFILE_INCOMPLETE`;
    - `MISSION_NOT_ACTIVE` con la misión cerrada, y 404 en planificación o en otra organización;
    - retirar sin oferta da 404, y estando Aceptado da `INVALID_STATE_TRANSITION`;
    - el personal recibe 403;
    - `getMyMission` refleja el estado.
  - **Archivos:** `apps/api/src/common/operation.ts`, `apps/api/src/missions/my-missions.service.ts`, `apps/api/src/missions/missions.controller.ts`, `apps/api/src/missions/errors.ts` y el nuevo `apps/api/test/api/offer.test.ts`.
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api offer app`.
  - **Hecho cuando:** pasan `offer.test.ts` y `app.test.ts`, este último con el recuento de montadas en 83 (81 + 2).

- [x] **T4. Las lecturas del personal: bandeja, ficha y candidatos al cierre.** Cubre RF-803, RN-21, D-V2 e INV-28. Operaciones `listParticipations`, `getParticipationCard` y `listAttendanceCandidates`, más `alias` en `listRescuers`.
  - **Qué se hace:**
    - El módulo `src/participations/`, con su controlador, `participation-reads.service.ts` y `participation-filter.ts`, registrado en `app.module.ts`.
    - `RescuersService` devuelve el alias.
    - **La bandeja:** pestañas, contadores de toda la misión, filtros de equipo, localidad y alias, orden por fecha de la oferta (las más recientes primero) y paginación.
    - **La ficha:** nombre real, habilidades y contacto solo con Pendiente o Aceptado; Retirado y Quitado dan 404.
    - **Los candidatos:** los Aceptados, con alias y equipos.
  - **Pruebas:**
    - ninguna fila trae `displayName` ni contacto (RN-21);
    - INV-28 en la ficha, también con otra participación aceptada en otra misión;
    - el rescatista recibe 403 y el administrador lee;
    - lo de otra organización da 404.
  - **Archivos:** nuevos `apps/api/src/participations/participations.module.ts`, `apps/api/src/participations/participations.controller.ts`, `apps/api/src/participations/participation-reads.service.ts`, `apps/api/src/participations/participation-filter.ts` y `apps/api/test/api/participations.test.ts`; se tocan `apps/api/src/app.module.ts`, `apps/api/src/teams/rescuers.service.ts`, `apps/api/test/api/rescuers.test.ts` y `apps/api/test/support/fixtures.ts` (ayudante para crear participaciones).
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api participations rescuers app`.
  - **Hecho cuando:** pasan las pruebas, `app.test.ts` cuenta 86 montadas y ningún listado trae datos personales.

- [x] **T5. Las escrituras del personal: bloque, añadir rescatistas y equipos.** Cubre RF-802, RF-803 (acciones), RF-804, INV-10, INV-11, INV-16 y D-V3 a D-V8. Operaciones `bulkParticipations`, `addParticipants`, `addMissionTeams` y `removeMissionTeam`.
  - **Qué se hace:** `participation-writes.service.ts`, con `lockMission`, `MISSION_CLOSED`, las transiciones de D-V5, `expectedCount` y `STALE_RESOURCE`, D-V6, D-V7 y una línea de historial por llamada (D-V8).
  - **Pruebas:**
    - cada acción desde cada estado, aplicada u omitida;
    - el modo `filter` con `exceptIds` da el mismo conjunto que la bandeja;
    - quitar con un `expectedCount` que no coincide da `STALE_RESOURCE` y no cambia nada;
    - deshacer (`accept` sobre Quitado) devuelve a Aceptado;
    - una retirada entre medias va a `skipped`;
    - un equipo da `added` y `alreadyPresent`, sin Retirados, y quitarlo no quita a sus miembros;
    - un `userId` con el perfil incompleto, ajeno o desactivado da `VALIDATION_FAILED`;
    - con la misión cerrada, `MISSION_CLOSED`;
    - el administrador y el rescatista reciben 403.
    - En `missions-lifecycle.test.ts`: cierre con aceptados reales, `ATTENDANCE_INCOMPLETE` y, al reabrir y volver a cerrar, una nueva confirmación (INV-27).
  - **Archivos:** nuevo `apps/api/src/participations/participation-writes.service.ts`; se tocan `apps/api/src/participations/participations.controller.ts`, `apps/api/src/participations/participations.module.ts`, `apps/api/test/api/participations.test.ts` y `apps/api/test/api/missions-lifecycle.test.ts`.
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api participations missions-lifecycle app`.
  - **Hecho cuando:** pasan las pruebas y `app.test.ts` cuenta **90 montadas**.

- [x] **T6. Semilla y smoke.** Las participaciones de la misión activa de la semilla (plan §3, `data/seed`).
  - **Qué se hace:**
    - Sembrar las participaciones sin repetirlas al volver a sembrar: `rescatista2` Pendiente, `rescatista3` Aceptado y el equipo `BSC` asignado. Lo hace `seed.ts` con SQL como el resto de la semilla.
    - `smoke.sh`: el coordinador lee la bandeja sin datos personales y el rescatista recibe 403.
  - **Archivos:** `data/seed/demo.json`, `data/seed/README.md`, `apps/api/src/seed/seed.ts`, `apps/api/src/seed/demo.ts`, `apps/api/test/api/seed.test.ts`, `apps/api/test/unit/demo-data.test.ts` e `infra/scripts/smoke.sh`.
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api seed`, y después `docker compose up --build --wait && infra/scripts/smoke.sh`. En la pila `onway` el smoke ya falla en la misión «Valle de Ordesa», cerrada a mano: se comprueba que la parte nueva pasa.
  - **Hecho cuando:** sembrar dos veces deja las mismas filas y las líneas nuevas del smoke salen en `ok`.

- [x] **T7. Web: ofrecerse y retirar (rescatista).** Cubre RF-605.
  - **Qué se hace:**
    - En el detalle de Mis misiones, «Me ofrezco como voluntario» (sin participación, o tras retirar) y «Retirar mi oferta» (Pendiente), solo con la misión activa.
    - Cada botón tiene su estado de carga y su error.
    - Con el perfil incompleto, un aviso con enlace a Mi perfil.
    - El estado se muestra con los textos que ya existen.
    - Textos en es y fr.
  - **Archivos:** `apps/web/src/pages/my-mission-detail-page.tsx`, el nuevo `apps/web/src/participations/queries.ts`, `packages/i18n/src/es.ts`, `packages/i18n/src/fr.ts`, `packages/i18n/src/types.ts` y el nuevo `apps/web/test/my-mission-offer.test.tsx`.
  - **Comprobación:** `pnpm check @onway/web @onway/i18n`, y una comprobación a 375 px en la pila `onway`.
  - **Hecho cuando:** las pruebas cubren ofrecerse, retirar, `PROFILE_INCOMPLETE` y la misión cerrada, sin botones.

- [x] **T8. Web: la bandeja de voluntarios y la ficha.** Cubre RF-803, RN-21, D-V2, D-V3, D-V4, D-V9 e INV-28 (lo que se ve). Doc 02 §3.7, boceto 7.
  - **Qué se hace:**
    - La ruta `/missions/:missionId/volunteers` y `volunteers-page.tsx`: pestañas con contadores, filtros y búsqueda en la dirección, paginación y «Actualizar».
    - La selección: página, «Seleccionar los N resultados» y «Ninguno».
    - La barra de acciones según la pestaña, con el resultado de aplicadas y omitidas.
    - `remove-dialog.tsx`, con el número de afectados y el aviso «Deshacer».
    - `volunteer-card.tsx`: nombre real, alias, equipos, habilidades con «Abrir certificado», contacto, pie y Aceptar o Rechazar.
    - Los estados vacíos del doc 02 («Nadie se ha ofrecido todavía», el aviso de planificación y «Ningún rescatista coincide» con «Limpiar filtros»), la carga y el error.
    - Manejable con teclado: el foco vuelve tras los diálogos.
  - **Archivos:** `apps/web/src/nav/navigation.ts`, `apps/web/src/app/routes.tsx`, los nuevos `apps/web/src/participations/volunteers-page.tsx`, `apps/web/src/participations/volunteer-card.tsx` y `apps/web/src/participations/remove-dialog.tsx`, `apps/web/src/participations/queries.ts`, `apps/web/src/styles.css`, los tres archivos de `packages/i18n/src/` y el nuevo `apps/web/test/volunteers.test.tsx`.
  - **Comprobación:** `pnpm check @onway/web @onway/i18n`, y una comprobación a 375 px en la pila `onway`.
  - **Hecho cuando:**
    - las pruebas cubren la fila solo con alias, la selección de los N resultados (el cuerpo lleva `mode: 'filter'` con `exceptIds`), quitar con `expectedCount` y deshacer, las omitidas, el contacto `null` y los estados vacíos;
    - `no-fixed-text` y `no-literal-colors` siguen en verde.

- [x] **T9. Web: equipos y rescatistas en la misión, y el diálogo «¿Quién participó?».** Cubre RF-802, RF-804, RF-208 e INV-27. Doc 02 §4.5, boceto 8.
  - **Qué se hace:**
    - **En el detalle de la misión**, la sección «Voluntarios y participantes»: recuentos, enlace a la bandeja y equipos asignados con «Quitar equipo», que pide confirmación.
    - **Los diálogos:**
      - `add-teams-dialog.tsx`, con los equipos activos;
      - `add-participants-dialog.tsx`, con `listRescuers` mostrando el alias;
      - los dos acaban con un aviso de cuántos entraron y cuántos ya estaban.
    - **«¿Quién participó?»** (`attendance-dialog.tsx`):
      - aceptados con alias y equipo, todos marcados;
      - «Marcar todos», «Desmarcar todos» y el resumen en vivo;
      - el aviso «Solo los marcados quedarán en su historial de misiones»;
      - sin aceptados, la confirmación simple;
      - `ATTENDANCE_INCOMPLETE` (alguien aceptado entretanto) relee la lista y lo avisa.
  - **Archivos:** `apps/web/src/pages/mission-detail-page.tsx`, `apps/web/src/missions/lifecycle-actions.tsx`, los nuevos `apps/web/src/participations/add-teams-dialog.tsx`, `apps/web/src/participations/add-participants-dialog.tsx` y `apps/web/src/participations/attendance-dialog.tsx`, `apps/web/src/participations/queries.ts`, `apps/web/src/styles.css`, los tres archivos de `packages/i18n/src/`, el nuevo `apps/web/test/attendance-dialog.test.tsx` y `apps/web/test/missions.test.tsx`.
  - **Comprobación:** `pnpm check @onway/web @onway/i18n`, y una comprobación a 375 px en la pila `onway`.
  - **Hecho cuando:** las pruebas cubren que el cierre envía la asistencia de todos con el desmarcado en `false`, el cierre sin aceptados, el resumen en vivo, añadir un equipo o un rescatista con su resultado, y quitar un equipo.

- [x] **T10. Demostración de extremo a extremo, documentos y verificación completa.**
  - **Qué se hace:**
    - `h6-voluntariado-demo.spec.ts` con la historia del plan §1, en escritorio y a 375 px, una pasada con teclado y en francés. Tras cerrar, `participated` se lee en la base con `support/stack.ts`.
    - Los datos «E2E …» quedan cerrados, como en las demás demostraciones.
    - La entrada en `e2e/README.md`.
    - Los documentos del plan §9 que faltan: «Tal como se construyó» en los docs 02 y 07, los registros de cambios, `docs/estado.md` y `docs/historial.md`.
    - La verificación completa.
  - **Archivos:** el nuevo `apps/web/e2e/h6-voluntariado-demo.spec.ts`, `apps/web/e2e/support/demo.ts`, `apps/web/e2e/support/stack.ts`, `apps/web/e2e/README.md`, `docs/02-flujo-coordinador-y-vistas.md`, `docs/07-plan-de-implementacion.md`, `docs/estado.md` y `docs/historial.md`.
  - **Comprobación:**
    - `pnpm lint && pnpm format:check && pnpm typecheck && pnpm build && pnpm test && pnpm --filter @onway/api test:db && pnpm --filter @onway/api test:api && db/tests/run-postgis.sh`;
    - después, la pila de pruebas aparte: `COMPOSE_FILE=compose.yml:infra/compose.e2e.yml COMPOSE_PROJECT_NAME=onway-e2e ONWAY_HTTP_PORT=18080 docker compose up --build --wait -d`;
    - y el E2E con las mismas variables: `CI=1 E2E_BASE_URL=http://localhost:18080 pnpm --filter @onway/web e2e`.
  - **Hecho cuando:** todo está en verde, incluida la demostración en los dos formatos, y los documentos están al día.

## Desviaciones y notas de la implementación

- **T1.** D-V2 queda en el doc 01 como **D-35**, y la issue de las listas ya construidas, como **B-07** en el backlog. `RescuerPickerItem.alias` es `string | null`, no `string`: con `profileComplete=false` salen perfiles incompletos, que aún no tienen alias. `q` de `listRescuers` busca también en el alias. Los fixtures de la API ganan la opción `alias` (`member(..., { alias: true })` da uno aleatorio). No hizo falta ningún valor provisional: la web no usaba los campos renombrados.
- **T5.** `STALE_RESOURCE` del bloque va sin `details`: el detalle del contrato (`currentUpdatedAt`) no encaja con un recuento, y `details` es opcional. El historial de la misión deja `participation_added` por `addParticipants`, `team_added` con `{teamIds, added}` y `team_removed` con `{teamId}`; un bloque que no cambia nada no deja línea. En el modo `ids`, los ids que no son de la misión van a `skipped` con `reason: 'not_found'`, como dicen las notas de T1.
- **T6.** La semilla asigna el equipo **BNS** (Ribagorza) y no BSC como decía el plan: BSC contiene a `rescatista2`, que debe quedar pendiente. Así `rescatista3` y `rescatista5` quedan aceptados por el equipo (no por el coordinador). El smoke no cuenta filas (el E2E puede añadir participaciones a la misión): comprueba un aceptado por equipo, un voluntario pendiente, que no salgan nombre ni contacto y el 403 del rescatista. La comprobación de H5 que prohibía `alias` en `listRescuers` pasa a exigirlo (T1 lo añadió). El smoke se pasó entero en la pila `onway-e2e` (puerto 18080), recién sembrada, y no en la `onway`, donde «Valle de Ordesa» está cerrada a mano.
- **T7.** El panel va en un componente propio, `apps/web/src/participations/offer-actions.tsx`, y no dentro de la página. Lleva un aviso de privacidad (lo que verá el coordinador: alias en las listas; nombre y habilidades en la ficha; teléfono y correo solo con la oferta pendiente o aceptada). Retirar no pide confirmación: se puede volver a ofrecer. Tres pruebas anteriores que exigían «ningún botón de oferta» (`home.test.tsx`, `my-mission-routes.test.tsx` y `e2e/h1-demo.spec.ts`) ahora excluyen solo las escrituras del personal; la demostración E2E de H1 espera el botón «Me ofrezco». La comprobación a 375 px se hizo en la pila `onway-e2e` (la `onway` tiene la misión cerrada a mano).
- **T8.** La ruta es una entrada nueva de la navegación, `missionVolunteers` (personal; sin enlace en la barra), y la consulta de la misión comparte la del detalle. La ficha es el parámetro `p` de la dirección, así que se puede enlazar y «atrás» la cierra; en pantallas anchas va al lado de la lista y en el móvil debajo, y al abrirse recibe el foco. La selección empieza de cero al cambiar de pestaña, filtro o página. **Deshacer un «Quitar» hecho sobre los N resultados:** el contrato solo devuelve recuentos, así que antes de quitar la web lee los ids de ese filtro (páginas de 200) y deshace con ellos; con más de 500 (el tope de la selección por ids) el diálogo avisa de que no se podrá deshacer. La bandeja se vuelve a leer cada minuto, además de con «Actualizar». La fila enseña también cómo entró la persona (se ofreció, por su equipo o añadida por el coordinador). Comprobación a 375 px en la pila `onway-e2e`.
- **T9.** La sección del detalle es un componente propio, `participants-section.tsx`, y ocupa una zona nueva de la rejilla, entre «Rutas» y «Puntos». El punto «Equipos o voluntarios aceptados» de la lista de preparación pierde el aviso «Se podrá hacer en un hito posterior». El diálogo de cierre guarda los **desmarcados**, no los marcados: quien llega al releer la lista tras `ATTENDANCE_INCOMPLETE` entra marcado, como dice el doc 02. Reutiliza el texto del cierre que ya existía (`closeDialog.body` y `noParticipants`). Los diálogos de añadir enseñan el alias (D-35) y, si un perfil completo no lo tuviera, el nombre visible. La comprobación a 375 px se hizo en la pila `onway-e2e`, cancelando el cierre.
- **T10.** La demostración no enseña «Seleccionar los N resultados» (con cuatro voluntarios cabe en una página; lo cubren `volunteers.test.tsx`) ni abre un certificado en la ficha (lo hace ya `h5-usuarios-demo`; las cuentas de la prueba no tienen cursos). Lo omitido al aceptar en bloque sale de una retirada real de oferta entre seleccionar y aceptar. Los alias de los miembros del equipo se leen después de entrar en él, porque ganan su código (Q-36). La base se lee con un apoyo nuevo, `missionAttendance` (`support/stack.ts`), y el proyecto `mobile` de Playwright incluye la demostración.

## Validación (vuelta 1, 2026-12-05)

- **Veredictos.** `reviewer`, `reviewer-db`, `reviewer-security` y `reviewer-ui` aprueban, sin hallazgos altos ni medios. La verificación completa y el E2E entero con `CI=1` (205 de 205) en la pila `onway-review` están en verde. No hubo vuelta de correcciones.

**Corregido antes de fusionar, a petición del usuario (2026-12-05):**
- **`withdraw` sin mirar las filas cambiadas.** Si el coordinador decide entre la lectura y el `UPDATE`, ahora responde `INVALID_STATE_TRANSITION` y no escribe `participation_withdrawn`. Prueba nueva en `test/api/offer.test.ts`: otra transacción retiene la fila con `FOR UPDATE`, la acepta y confirma mientras el rescatista retira.
- **`alias ?? ''`.** El API sigue con esa red (el contrato exige `string`), y la web enseña «Sin alias» / «Sans alias» (`volunteers.list.noAlias`, `aliasText`) en la bandeja, la ficha y «¿Quién participó?», nunca otro dato de la persona.
- **Texto repetido.** La fila de quien se ofreció dice solo «Se ofreció el …»; las demás, cómo entraron y, si la hay, la fecha de la decisión.
- **Ficha lateral.** `max-height: calc(100dvh - 2rem)` y `overflow-y: auto`: a 1280×800, al desplazarse, «Aceptar» y «Rechazar» quedan a la vista.
- **Cosméticos.** El enlace a la bandeja (`.participants-open`) lleva aire arriba y abajo y va centrado (56 px a 375 px); «Quitar» un equipo (`.mission-team-remove`) mide `var(--tap)` (48 px en táctil); el correo de la ficha se parte antes de la arroba (`<wbr>`, con `aria-label` para conservar el nombre accesible). Los demás controles ya miden `var(--tap)`: 40 px con puntero fino y 48 px en táctil (D-S8), que es lo que midió el revisor en escritorio.
- **Pruebas nuevas:** la fila y el alias vacío en `volunteers.test.tsx`; el blanco táctil de «Quitar» y la altura de la ficha en `a11y-styles.test.ts`.

**Resuelto sin cambios:**
- **404 de la ficha retirada o quitada:** ya lo dice la nota de `getParticipationCard` en el contrato (y el OpenAPI); la tabla del doc 06 no copia las notas.
- **La ficha por `GET` sin auditoría:** solo se auditan los datos sensibles (INV-19) y la apertura de certificados ajenos (INV-26); el contacto no, igual que en `getUser`.

**Siguen abiertos:**
- **`listRescuers`** sigue devolviendo `displayName`: issue B-07.
- **Limpieza de equipos del E2E** (`archiveLeftoverE2eTeams`, de `H5-equipos`): el código `Z` + 2 cifras hexadecimales choca con `teams_org_code_uq` en una pila `onway-e2e` muy usada (256 códigos posibles). En una pila nueva no pasa.
- **Sin revisar a mano** (sí en el E2E o en las pruebas): tema claro, 768 y 1920 px, la bandeja en francés, «¿Quién participó?» y «Deshacer».
