# H6-voluntariado · Plan

Primera de las dos partes de H6. La partición es por demostración y la decidió el usuario el 2026-12-05. La segunda parte, `H6-privacidad`, tiene 7 operaciones: `listMyHistory`, `listMyAccessLog`, `exportMyData`, `deleteMyData`, `readUserSensitive`, `listUserHistory` y `listAuditLog`. La rama es `hito/H6-voluntariado` y se crea desde `main` tras fusionar `H5-equipos` (PR #35).

## 1. Alcance

**Operaciones (9, `x-milestone: H6`):** `offerToMission`, `withdrawOffer`, `listParticipations`, `getParticipationCard`, `bulkParticipations`, `addParticipants`, `addMissionTeams`, `removeMissionTeam` y `listAttendanceCandidates`. Al acabar hay **90 montadas** (las 81 anteriores más estas 9). `CURRENT_MILESTONE` pasa a `'H6'`; las 7 de `H6-privacidad` no tienen controlador y responden 404.

**Identificadores:** RF-605, RF-802, RF-803, RF-804 y RF-208 (completo: el diálogo «¿Quién participó?»). También INV-09, INV-10, INV-12, INV-20, INV-27 e INV-28 (la ficha), y RN-15, RN-21 y D-22 (estos tres cambian, ver abajo). Bocetos 7 y 8.

**Decisiones del usuario (2026-12-05):**
- **D-V1, partición.** H6 se parte en dos: esta parte y `H6-privacidad`.
- **D-V2, el alias sustituye al nombre en las listas (B-02).**
  - El alias es único en la organización y fijo. Es el que se ve en cualquier lista, para todo el mundo, para proteger los datos.
  - El nombre real lo ven solo tres: la propia persona, el administrador y el coordinador **en la ficha individual del voluntario**. Esa ficha ya le da teléfono y correo (INV-28).
  - En esta parte, la bandeja, el diálogo de cierre y el selector de «Añadir rescatista» nacen con alias.
  - Las listas ya construidas pasan a alias en una **issue aparte**, justo después. Son los miembros de un equipo, el responsable en la lista de misiones, el autor en el historial de la misión y «validado por».
  - Cambian D-22, RF-803 y RN-21 en el doc 01.
- **D-V3, «Quitar» solo saca a los aceptados.** Es lo que dicen el ciclo de vida del doc 02 §5 y la guardia `participations_guard`. Se corrige el doc 02 §3.7, que decía «aceptados o rechazados». Un rechazado seleccionado sale en `skipped`.
- **D-V4, «Deshacer» tras quitar vuelve a aceptar.** Es un `bulkParticipations` con `action: 'accept'` y `selection.mode: 'ids'` con los mismos ids: la base ya admite Quitado → Aceptado. La asistencia anterior no se recupera, porque la guardia la limpia al quitar. No hace falta contrato nuevo.

**Demostración de `H6-voluntariado`, en escritorio y a 375 px, con una pasada solo con teclado y en francés:**
1. **Ofrecerse.** Un rescatista con el perfil completo, creado por la prueba, abre una misión «E2E …» activa y pulsa «Me ofrezco como voluntario». Ve «Pendiente». Retira la oferta y se vuelve a ofrecer. Otro rescatista con el perfil incompleto no puede ofrecerse (`PROFILE_INCOMPLETE`).
2. **La bandeja.** El coordinador abre «Voluntarios y participantes» de la misión. Cada fila enseña **solo alias, equipos con su localidad, estado y fecha**. Filtra por equipo y busca por alias.
3. **Aceptar en bloque.** Selecciona los de la página, pulsa «Seleccionar los N resultados» y acepta: el resultado dice cuántos se aplicaron y cuántos se omitieron.
4. **La ficha.** Abre la ficha de uno: nombre real, cursos y habilidades con «Abrir certificado», teléfono y correo. Ni documento, ni dirección, ni historial; el pie lo recuerda.
5. **Añadir.** Añade un equipo entero y un rescatista suelto: entran como Aceptados. Quita a uno con la confirmación que da el número de afectados, y lo deshace.
6. **Cerrar.** Pulsa «Cerrar misión». El diálogo «¿Quién participó?» lista a los aceptados, todos marcados, con «Marcar todos», «Desmarcar todos» y «3 de 4 han participado». Desmarca a uno y cierra. En la base, `participated` es `true` para los marcados y `false` para el desmarcado.

**Fuera del alcance:**
- Las 7 operaciones de `H6-privacidad`.
- Pasar a alias las listas ya construidas (issue aparte).
- Filtrar por habilidad (RF-811, H9).
- La actualización periódica automática de la bandeja: hay un botón «Actualizar» (doc 02 §3.7 admite cualquiera de las dos).

## 2. Contexto para el implementador

**Requisitos (doc 01):**
- **RF-605 (Must), ofrecerse como voluntario y retirar la oferta.** Un rescatista se ofrece a una misión activa y queda *Pendiente* hasta que decide el coordinador.
  - Requiere el perfil completo (RN-20).
  - Ve el estado de su oferta: Pendiente, Aceptado o No seleccionado.
  - Puede retirarla mientras la misión esté activa.
  - Es la única escritura del rescatista sobre una misión.
- **RF-802 (Must), asignar equipos a una misión** desde su detalle. Los miembros del equipo quedan como participantes *Aceptados*.
- **RF-803 (Must), gestionar voluntarios y participantes.** Con D-V2, cada fila lleva una casilla a la izquierda y, a la derecha, **el alias, el equipo y la localidad del equipo**, el estado y la fecha de la oferta.
  - Sin equipo, la fila no lleva localidad; con varios equipos, salen todos.
  - Selección: todos, ninguno, los de la página, y «seleccionar los N resultados».
  - Acciones en bloque: aceptar, rechazar y quitar, con un contador y una barra que aparece al seleccionar.
  - Filtros: estado, equipo y localidad, y búsqueda (por alias).
  - Las destructivas piden confirmación y ofrecen deshacer.
  - Un rescatista no puede aceptarse a sí mismo (RN-15). La ficha no lleva documento, dirección ni historial.
- **RF-804 (Should), añadir rescatistas directamente.** Entran como *Aceptados*.
- **RF-208 (Must), cerrar la misión confirmando la participación.**
  - Un diálogo lista a los aceptados con una casilla cada uno, todos marcados por defecto.
  - Lleva «Marcar todos», «Desmarcar todos» y el resumen «3 de 4 han participado».
  - Solo los marcados entran en el historial (D-27). Si se reabre y se vuelve a cerrar, se confirma de nuevo.
  - Si no hay ningún aceptado, el diálogo solo pide confirmar el cierre (doc 02 §4.5).
- **RN-15:** el voluntariado solo se abre en misiones *Activas*. Solo un coordinador acepta o rechaza, y un rescatista no puede aceptarse a sí mismo.
- **RN-20:** hay que tener el perfil completo para ofrecerse.
- **RN-21 (con D-V2):** la lista de voluntarios solo lleva alias, equipo y localidad del equipo.

**Invariantes (doc 03 §7):**
- **INV-09:** un rescatista solo puede crear su propia participación, y solo en misiones activas.
- **INV-10:** solo un coordinador cambia el estado de una participación pendiente.
- **INV-12:** la participación es única por misión y usuario (`UNIQUE (mission_id, user_id)`).
- **INV-20:** una participación *Pendiente* solo se crea si el perfil está *Completo*.
- **INV-27:** «participó» solo se fija al cerrar la misión y solo en participaciones *Aceptado*.
- **INV-28:** teléfono y correo solo los leen el propio rescatista, el administrador y un coordinador con una participación de ese rescatista en una misión de su organización. Nunca salen en listados.
- **INV-11:** una misión cerrada no admite escrituras. Da `MISSION_CLOSED`, y en la base lo frena `assert_mission_open`.

**Ciclo de vida de la participación** (doc 02 §5 y doc 03, y la guardia `participations_guard` de la migración 0007):

| De | A | Quién |
|---|---|---|
| (nada) | Pendiente | el rescatista se ofrece (`origin = 'volunteer'`) |
| (nada) | Aceptado | equipo (`origin = 'team'`, `via_team_id`) o coordinador (`origin = 'coordinator'`) |
| Pendiente | Aceptado / No seleccionado | coordinador |
| Pendiente | Retirado | el propio rescatista |
| Retirado | Pendiente | el propio rescatista, al ofrecerse otra vez (S-01) |
| No seleccionado | Pendiente | coordinador (reconsiderar) |
| Aceptado | Quitado | coordinador (la guardia limpia `participated`) |
| Quitado | Aceptado | coordinador (deshacer, D-V4) |

La guardia también exige: rescatista activo de la organización, que una oferta nazca *Pendiente* y solo en misión activa, e INV-20.

**Firmas (`packages/contracts/src/endpoints.ts`; esquemas en `participations.ts` y `missions.ts`):**
- `offerToMission` `POST /my/missions/{missionId}/offer` → 201 `MyParticipation`. Solo para el rol `rescuer`. Errores: `PROFILE_INCOMPLETE`, `MISSION_NOT_ACTIVE` y `ALREADY_OFFERED`. Tras un rechazo no se puede ofrecer de nuevo; tras retirar, sí.
- `withdrawOffer` `DELETE /my/missions/{missionId}/offer` → 200 `MyParticipation`. Errores: `MISSION_NOT_ACTIVE` e `INVALID_STATE_TRANSITION`.
- `listParticipations` `GET /missions/{missionId}/participations?status&teamId&locality&q&page&pageSize` → `ParticipationsPage`. Para `STAFF`. `counts` cubre toda la misión.
- `getParticipationCard` `GET /missions/{missionId}/participations/{participationId}` → `VolunteerCard`. Para `STAFF`. `contact` es `null` salvo que la participación esté Pendiente o Aceptada. Retirado y Quitado dan 404.
- `bulkParticipations` `POST …/participations/bulk` → `{affected, skipped[{id, reason}]}`. Para `MISSION_WRITERS` (coordinador).
  - El cuerpo es `{action: accept|reject|reconsider|remove, selection: ids|filter(+exceptIds), expectedCount?}`.
  - Errores: `MISSION_CLOSED` y `STALE_RESOURCE`.
- `addParticipants` `POST …/participations` `{userIds ≤200}` → `{added, alreadyPresent}`. `MISSION_CLOSED`.
- `addMissionTeams` `POST /missions/{missionId}/teams` `{teamIds ≤50}` → `{added, alreadyPresent}`. `MISSION_CLOSED`.
- `removeMissionTeam` `DELETE /missions/{missionId}/teams/{teamId}` → 204. No quita a los miembros ya aceptados. `MISSION_CLOSED`.
- `listAttendanceCandidates` `GET /missions/{missionId}/attendance-candidates` → `{items[{participationId, alias, teams}]}`. Para `MISSION_WRITERS`.
- `closeMission` ya existe (H1, `mission-lifecycle.service.ts`). Exige que `attendance` nombre a **todos** los aceptados (si no, `ATTENDANCE_INCOMPLETE`) y es atómica. Hoy la web envía `attendance: []`.

**Lo que ya hay en la base (sin migración en esta parte):**
- `participations` con sus `CHECK`, incluido INV-27.
- Las políticas `part_select`, `part_staff`, `part_offer` y `part_withdraw`.
- `mission_team_assignments` con `assignments_staff`.
- `contact_select`, que aplica INV-28 con una participación `pending`/`accepted`.
- `skills_select`, que deja leer al personal.
- `memberships.alias`, único por organización.
- El historial de la misión ya tiene las acciones `team_added`, `team_removed` y `participation_*` en `MissionHistoryAction`.

## 3. Qué cambia, por carpeta

### `packages/contracts`
- **`participations.ts`:**
  - `ParticipationListItem` cambia `displayName` por `alias: z.string()` (D-V2).
  - `VolunteerCard` añade `fullName: z.string()`: el nombre real, solo en la ficha.
  - `AttendanceCandidate` cambia `displayName` por `alias`.
  - `ParticipationFilter.q` busca por alias.
- **`teams.ts`:** `RescuerPickerItem` añade `alias: z.string()`. `displayName` se queda para el selector de miembros del equipo hasta la issue; el selector de esta parte enseña el alias.
- **`endpoints.ts`, solo notas:**
  - `bulkParticipations`: las transiciones de cada acción (§5, D-V5) y el deshacer (D-V4).
  - `addMissionTeams` y `addParticipants`: qué pasa con quien ya estaba (D-V6) y que solo entran rescatistas activos con el perfil completo (D-V7).
  - `listParticipations`: la `q` es por alias.
- **`test/behavior.test.ts`:** los ejemplos con `alias`, más una prueba de que `ParticipationListItem` y `AttendanceCandidate` rechazan `displayName`, `fullName`, `phone` y `email` (RN-21).
- Se regeneran `gen:openapi` y `gen:doc`.

### `apps/api`
- **`src/common/operation.ts`:** `CURRENT_MILESTONE = 'H6'`.
- **`src/participations/` (nuevo módulo, registrado en `app.module.ts`):**
  - `participations.controller.ts`, con `listParticipations`, `getParticipationCard`, `bulkParticipations`, `addParticipants`, `addMissionTeams`, `removeMissionTeam` y `listAttendanceCandidates`. Usa `@Operation` e `@Input`, como `teams.controller.ts`.
  - `participation-reads.service.ts`, con la bandeja, la ficha y los candidatos.
    - Alias desde `memberships.alias`.
    - Equipos activos de la persona como `TeamRef`, desde `team_members` y `teams`.
    - `fullName` desde `rescuer_profiles.full_name`.
    - `contact` desde `rescuer_contact.phone` y `users.email`, solo si el estado es `pending` o `accepted`.
    - Las habilidades con `listSkillsOf` de `src/profile/skill-rows.ts`.
  - `participation-writes.service.ts`: bloque, añadir rescatistas y añadir o quitar equipos.
    - Cada escritura toma `lockMission` (de `src/missions/mission-support.ts`) y comprueba que la misión no esté cerrada (`MISSION_CLOSED`).
    - Deja **una** línea `recordMission` por llamada. El detalle lleva recuentos e ids de equipo, nunca nombres de personas (§5, D-V8).
  - `participation-filter.ts`, que compone el `WHERE` común de la bandeja y del modo `filter` del bloque (estado, equipo, localidad y alias). Así la bandeja y «los N resultados» son el mismo conjunto.
- **`src/missions/`:**
  - `my-missions.service.ts` gana `offer` y `withdraw`; `missions.controller.ts` (`MyMissionsController`) monta `offerToMission` y `withdrawOffer`.
  - El orden es: misión visible y activa (si no, `MISSION_NOT_ACTIVE`; en planificación o de otra organización, 404); perfil completo (`PROFILE_INCOMPLETE`); y luego `INSERT` o `UPDATE` de la propia fila.
  - Cada paso deja su línea `participation_offered` o `participation_withdrawn`.
- **`src/missions/errors.ts`:** si hace falta, se traduce la excepción de `participations_guard` y `assert_mission_open` a `MISSION_CLOSED` o `INVALID_STATE_TRANSITION`, como segunda defensa.
- **`src/teams/rescuers.service.ts`:** devuelve `alias`.
- **Pruebas:**
  - `test/api/participations.test.ts` (nuevo): bandeja, ficha, bloque, añadir y equipos, con aislamiento y roles.
  - `test/api/offer.test.ts` (nuevo): ofrecerse y retirar.
  - `test/db/participations-policy.test.ts` (nuevo): INV-09, 10, 12, 20, 27 y 28 sobre la base, como `onway_app`.
  - Se tocan `test/api/rescuers.test.ts` (el alias) y `test/api/missions-lifecycle.test.ts` (cierre con aceptados reales creados por `addParticipants`).

### `apps/web`
- **`src/nav/navigation.ts` y `src/app/routes.tsx`:** la ruta `/missions/:missionId/volunteers` para el personal. El rescatista va a la página de prohibido, como en `/teams`.
- **`src/participations/` (nuevo):**
  - `queries.ts`, con las consultas y mutaciones de TanStack Query; invalidan la bandeja, la misión y los candidatos.
  - `volunteers-page.tsx`, la bandeja.
    - Pestañas Pendientes, Aceptados y No seleccionados con sus contadores.
    - Filtros de equipo (`useActiveTeams`) y localidad, búsqueda por alias, paginación y botón «Actualizar». Todo en la dirección, con parámetros propios.
    - Al seleccionar todos, el aviso «Seleccionar los N resultados».
    - Barra de acciones según la pestaña: Pendientes → Aceptar y Rechazar; Aceptados → Quitar; No seleccionados → Reconsiderar.
    - Resultado con «aplicadas» y «omitidas»; aviso si alguien retiró su oferta.
  - `volunteer-card.tsx`: la ficha en un panel lateral en escritorio y debajo de la lista a 375 px.
    - Lleva nombre real, alias, equipos, habilidades con «Abrir certificado» (`getCertificateLink`, como en `admin/user-page.tsx`), contacto, estado y fecha.
    - En el pie, «Aquí no aparecen documento, dirección ni historial».
    - Tiene Aceptar o Rechazar si está Pendiente.
  - `remove-dialog.tsx`: confirma con el número de afectados (`expectedCount`) y después da el aviso con «Deshacer» (D-V4).
  - `add-participants-dialog.tsx`: el selector con `listRescuers`, que enseña el **alias**. Se basa en `teams/add-members-dialog.tsx`.
  - `add-teams-dialog.tsx`, con los equipos activos.
  - `attendance-dialog.tsx`, «¿Quién participó?», con `listAttendanceCandidates`.
- **`src/pages/mission-detail-page.tsx`:** nueva sección «Voluntarios y participantes».
  - Muestra los recuentos que ya trae `participants`, el enlace a la bandeja y los equipos asignados (`MissionDetail.teams`).
  - Tiene «Quitar equipo» con confirmación, «Añadir equipo» y «Añadir rescatista». Las tres solo para coordinador y con la misión no cerrada.
- **`src/missions/lifecycle-actions.tsx`:** «Cerrar misión» abre `attendance-dialog.tsx` y envía la asistencia de todos. Sin aceptados, la confirmación simple que hay hoy.
- **`src/pages/my-mission-detail-page.tsx`:** «Me ofrezco como voluntario» y «Retirar mi oferta», según el estado y solo con la misión activa. Con el perfil incompleto, un aviso con enlace a Mi perfil.
- **Pruebas:** `test/volunteers.test.tsx`, `test/attendance-dialog.test.tsx` y `test/my-mission-offer.test.tsx` (nuevas), y se toca `test/missions.test.tsx` (el cierre).
- **E2E:** `e2e/h6-voluntariado-demo.spec.ts` y su entrada en `e2e/README.md`. Los apoyos `support/demo.ts` y `support/stack.ts` crean rescatistas con el perfil completo y una misión activa, como en `h5-equipos-demo.spec.ts`.

### `packages/i18n`
Las claves `volunteers.*`, `attendance.*` y `myMissions.offer.*`, en es y fr, más sus tipos en `types.ts`.

### `db/`
Nada: no hay migración. Todo lo que hace falta ya está en 0004, 0007, 0008 y 0015.

### `infra/`
`scripts/smoke.sh` comprueba que el coordinador lee la bandeja de la misión activa de la semilla y que ninguna fila trae `displayName`, `phone` ni `email`. Comprueba también que el rescatista recibe 403 en la bandeja.

### `data/seed`
`demo.json` y `apps/api/src/seed/seed.ts` siembran participaciones en la misión activa de la semilla, sin repetirlas al volver a sembrar:
- `rescatista2` *Pendiente* (voluntario);
- `rescatista3` *Aceptado* (coordinador);
- el equipo `BSC` asignado.

Así la bandeja no se ve vacía en la pila `onway`. Se actualizan `data/seed/README.md` y `test/api/seed.test.ts`.

## 4. Puertos implicados

`Clock` da `offered_at`, `decided_at` y la fecha de confirmación (ya la usa `closeMission`). No se llama a nada externo.

## 5. Decisiones

| Id | Decisión | Alternativa descartada |
|---|---|---|
| D-V1 | H6 en dos partes por demostración: `H6-voluntariado` (9) y `H6-privacidad` (7) | Un solo hito de más de 10 tareas, o tres partes |
| D-V2 | El alias sustituye al nombre en las listas; el nombre real solo sale en la ficha, para la propia persona y para el administrador | Nombre y alias juntos en las listas; alias también en la ficha |
| D-V3 | «Quitar» solo actúa sobre Aceptados; un No seleccionado va a `skipped` | Admitir No seleccionado → Quitado con una migración |
| D-V4 | «Deshacer» = `accept` con los mismos ids (Quitado → Aceptado) | Envío diferido en el cliente; sin deshacer |
| D-V5 | Cada acción del bloque cambia solo filas en su estado de partida: `accept` desde Pendiente (y Quitado, para deshacer); `reject` desde Pendiente; `reconsider` desde No seleccionado; `remove` desde Aceptado. Las demás van a `skipped` con `reason: 'state_changed'` (doc 03 §8.6.5). Con `remove`, si las filas que se pueden quitar no son `expectedCount`, da `STALE_RESOURCE` y no cambia nada. Todo va en una transacción (D-A4) | Fallar todo el lote si una fila cambió de estado, como en `decideSignupRequests` |
| D-V6 | Al añadir un equipo o rescatistas, quien ya tenía una participación: Pendiente → Aceptado; No seleccionado o Quitado → Aceptado solo si se le añade **por su nombre** (`addParticipants`, decisión explícita); Aceptado o Retirado cuentan en `alreadyPresent` y no cambian (no se acepta a quien retiró su oferta). Al añadir un equipo **solo** pasan a Aceptado los Pendientes | Dejar intacta cualquier participación anterior; o aceptar a todos, también a quien retiró su oferta |
| D-V7 | Solo entran rescatistas activos de la organización con el perfil completo: sin perfil completo no hay alias que enseñar. Un `userId` que no lo cumple da `VALIDATION_FAILED` con `path = userIds.N` (como `addTeamMembers`). Un `teamId` archivado o ajeno da `VALIDATION_FAILED` con `path = teamIds.N`. Al añadir un equipo, los miembros que no cumplen se omiten sin error | Aceptar perfiles incompletos (la base lo deja) y enseñarlos sin alias |
| D-V8 | Una línea de historial por llamada, con recuentos e ids, nunca nombres: `participation_accepted {count}`, `team_added {teamIds, added}`… El rescatista deja `participation_offered` y `participation_withdrawn` sin detalle | Una línea por persona (inunda el historial y repite nombres) |
| D-V9 | La bandeja va en su propia página, `/missions/:missionId/volunteers`, y el detalle de la misión enseña un resumen y el enlace | Toda la bandeja dentro del detalle de la misión, que ya es largo |

## 6. Riesgos

- **«Los N resultados» y la bandeja deben ser el mismo conjunto.** Se mitiga con `participation-filter.ts`, compartido, y con una prueba que compara `total` con el `affected` + `skipped` del modo `filter`.
- **Carreras entre retirar y aceptar.** El bloqueo de la fila de la misión (`lockMission`) serializa las escrituras del personal. Una retirada que entra antes cambia el estado, y la acción la manda a `skipped`. Hay una prueba con las dos transacciones.
- **INV-28 al leer el contacto.** La política `contact_select` deja leer con una participación en **cualquier** misión de la organización. La ficha es más estricta: mira **esta** participación. Hay una prueba de que un No seleccionado da `contact: null` aunque tenga otra participación aceptada.
- **Cambiar `displayName` por `alias` en el contrato** rompe los tipos de la web y de las pruebas que ya existen. T1 lo deja compilando, aunque sea provisional.

## 7. Verificación

**Pruebas por invariante, contra la base real:**

| INV | Dónde | Qué |
|---|---|---|
| INV-09 | `test/db/participations-policy.test.ts` y `test/api/offer.test.ts` | El rescatista no inserta una fila de otro ni con `origin` distinto de `volunteer`; en planificación o cerrada, no se ofrece |
| INV-10 | `participations-policy.test.ts` y `participations.test.ts` | El rescatista no puede pasar su fila a `accepted` (`UPDATE` denegado); `bulkParticipations` le da 403 |
| INV-12 | `participations-policy.test.ts` y `offer.test.ts` | Una segunda fila de la misma persona falla; ofrecerse dos veces da `ALREADY_OFFERED` |
| INV-20 | `participations-policy.test.ts` y `offer.test.ts` | Con el perfil incompleto, `PROFILE_INCOMPLETE`, y `INSERT` denegado en la base |
| INV-27 | `participations-policy.test.ts` y `missions-lifecycle.test.ts` | `participated` en un no aceptado falla; quitar limpia la asistencia; al cerrar, solo los marcados |
| INV-28 | `participations.test.ts` | La ficha trae contacto con Pendiente o Aceptado, `null` con No seleccionado; ningún listado trae contacto |
| INV-11 | `participations.test.ts` | Las 4 escrituras con la misión cerrada dan `MISSION_CLOSED` |
| INV-01 | `participations.test.ts` | Misión, participación o equipo de otra organización dan 404 |

**Demostración:** `apps/web/e2e/h6-voluntariado-demo.spec.ts`, la historia del §1, en escritorio y a 375 px.

**Comandos:**
- Por tarea: los de `tasks.md`.
- Al cerrar, la verificación completa de `CLAUDE.md`:
  - `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build` y `pnpm test`;
  - `pnpm --filter @onway/api test:db`, `pnpm --filter @onway/api test:api` y `db/tests/run-postgis.sh`;
  - el E2E con `CI=1` en la pila `onway-e2e`, en el puerto 18080.

## 8. Rama

`hito/H6-voluntariado` desde `main`. Un commit por tarea: `<tipo>(H6-voluntariado): Tn <resumen>`.

## 9. Documentos que habrá que actualizar

- **Doc 01:**
  - D-22, RF-803 y RN-21 pasan a alias (D-V2), y se añade la decisión con su registro de cambios.
  - B-02 pasa a «en listas de voluntarios, hecho; resto en issue».
- **Doc 02:**
  - §3.7: Quitar solo aceptados (D-V3), deshacer (D-V4), alias en las filas y la bandeja en su página (D-V9).
  - §4.5 y §7: lo que ve el rescatista.
  - «Tal como se construyó» y el registro de cambios.
- **Doc 03:** §8.6 (alias, D-V5 y D-V6) y su registro de cambios.
- **Doc 06:** se regenera; las notas de las 9 operaciones y el registro de cambios.
- **Doc 07:**
  - El aviso de partición de H6 con las dos partes y el recuento de montadas.
  - «Tal como se construyó (`H6-voluntariado`)».
  - El registro de cambios.
- **`docs/backlog-post-mvp.md`:** B-02 actualizado y una entrada para la issue «alias en las listas ya construidas».
- **`docs/estado.md` y `docs/historial.md`:** al cerrar.
- **`apps/web/e2e/README.md`:** qué crea y deja la demostración.
- **`data/seed/README.md`:** las participaciones sembradas.
