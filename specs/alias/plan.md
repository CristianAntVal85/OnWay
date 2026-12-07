# alias · El alias en las listas ya construidas (B-07, D-35) — Plan

Estado: **APROBADO por el usuario (2026-12-07)** · Origen: backlog B-07 · Rama prevista: `hito/alias` (desde `main`, después de fusionar la PR #37; aún no creada) · Vía: hito (`/sdd-plan`), porque toca `packages/contracts` y datos personales.

**No es un hito de v1 ni monta operaciones.** Como `issue-17` o `issue-rutas-nombre`, es una issue con alcance. Cambia la **forma** de respuestas de operaciones ya montadas (H1, H2, H5). Siguen montadas **90 operaciones**, `CURRENT_MILESTONE` no cambia y no hay migración.

## 0. Decisiones del usuario al planificar (2026-12-07)

- **D-AL1. El administrador conserva el nombre en sus listas.** Son la bandeja de altas, la lista de usuarios y el registro de auditoría (`listAuditLog`, de `H6-privacidad`). Es una excepción explícita a D-35, porque el administrador gestiona identidades y un pendiente aún no tiene alias. Se anota en D-35 (doc 01).
- **D-AL2. El selector «Coordinador responsable» (`listCoordinators`) pasa a alias.** Es una lista, así que D-35 se aplica. Además queda coherente con el responsable de la lista de misiones.
- **D-AL3. El selector de rescatistas (`listRescuers`) busca solo por alias,** como la bandeja de voluntarios (D-V2). Si se buscara por nombre, se podría deducir qué alias corresponde a cada nombre sin abrir la ficha.

## 1. Alcance

Cada lista ya construida que enseña el nombre de una persona pasa a enseñar su **alias**:

| # | Dónde | Operación (hito) | Campo |
|---|---|---|---|
| 1 | Miembros de un equipo (`/teams/:teamId`) | `getTeam` y las que devuelven `TeamDetail` (`createTeam`, `updateTeam`, `addTeamMembers`) (H5) | `TeamDetail.members[]` |
| 2 | Selector «Añadir miembros» del equipo y «Añadir rescatista» de la misión | `listRescuers` (H5) | `RescuerPickerItem` pierde `displayName`; `q` solo por alias (D-AL3) |
| 3 | Responsable en la lista de misiones, en el inicio y en el detalle de misión del personal | `listMissions` (también la tarjeta del inicio), `getMission` y las que devuelven `MissionDetail` (`createMission`, `updateMission`, `duplicateMission`, `activateMission`, `closeMission`, `reopenMission`) (H1) | `MissionListItem.coordinator` / `MissionDetail.coordinator` |
| 4 | Autor en el historial de la misión | `listMissionHistory` (H1) | `MissionHistoryItem.actor` |
| 5 | Autor y «validado por» en las versiones de una ruta | `getRoute` y las que devuelven `RouteDetail` o `RouteVersionDetail` (H2) | `RouteVersion.createdBy`, `RouteVersion.validatedBy` |
| 6 | Selector «Coordinador responsable» (crear y editar misión, filtro de misiones y reasignar en la ficha del administrador) | `listCoordinators` (H1) | `CoordinatorOption` (D-AL2) |

**Fuera de alcance:**
- Las listas del administrador (D-AL1). `AuditLogItem` sigue con el nombre: pasa a un esquema propio `NamedPersonRef` (§3).
- `MyMissionItem.coordinatorName` y `MyMissionDetail.coordinatorName`. Ya son siempre `null` para el rescatista, que ve `coordinatorAlias`. Quitarlos es limpieza de contrato sin efecto en la privacidad: se anota en el backlog, no se hace aquí.
- La anonimización (INV-22, `deleteMyData`): qué alias queda tras borrar los datos lo decide `H6-privacidad` (§6, riesgo R3).
- Cambiar el alias a mano (B-02: fuera de alcance).

## 2. Contexto para el implementador

Copiado de los documentos para no tener que abrirlos:

- **D-35 (doc 01, confirmada 2026-12-05):** «El alias sustituye al nombre en cualquier lista, para todo el mundo (Q-36). El nombre real solo lo ven la propia persona, el administrador y el coordinador en la ficha individual de un voluntario, que ya le da su teléfono y su correo (INV-28).» El alias es único en la organización y fijo.
- **RN-21 (doc 01):** «La lista de voluntarios solo muestra alias (D-35), equipo y localidad del equipo. Ningún otro dato personal sale en listados. La ficha de un voluntario es una consulta individual, no un listado.»
- **Regla 3 de CLAUDE.md:** «Ningún listado devuelve datos personales. Nombre, contacto y datos sensibles (documento, dirección) son tres entidades separadas.»
- **Regla 1 / INV-01 (doc 03):** «Ninguna consulta ni escritura cruza organizaciones.» Un recurso de otra organización da 404, nunca 403.
- **INV-22 (doc 03):** «Eliminar los datos de un perfil borra los datos personales y anonimiza las referencias. Nunca borra participaciones.» Hoy no se puede ejecutar (`deleteMyData` es de `H6-privacidad`).
- **RN-11 (doc 01):** «Toda misión tiene siempre un coordinador responsable.» Hoy `coordinator` es `null` solo si no lo hay.
- **RF-201 (doc 01):** obligatorios al crear una misión: «nombre de la misión, coordinador responsable y punto objetivo» (el selector de §1, fila 6).
- **RF-801 (doc 01):** gestionar equipos: «crear, nombrar, indicar su localidad obligatoria, añadir y quitar miembros, archivar. Lo gestionan el administrador y el coordinador (Q-12).»
- **De dónde sale el alias (migración 0015, `H5-equipos`):**
  - Columna `memberships.alias text NULL`, con `CHECK (alias ~ '^[a-z]+[0-9]*( [A-Z0-9]{3})?$')` y único por organización sin distinguir mayúsculas. La aplicación **no** lo escribe: solo `set_member_alias`.
  - Lo tiene todo el que no es rescatista desde que se aprueba su cuenta. El rescatista lo tiene desde que completa el perfil.
  - **`NULL` solo** para un rescatista con el perfil incompleto (en la semilla, `rescatista6`) o para una membresía anterior a 0015 que no pasó por la semilla.
- **Seguridad por filas:** `memberships_select` deja leer `memberships` al personal (`app_is_staff()`) y a uno mismo. Todas las operaciones de §1 son solo del personal (`STAFF`), así que un `JOIN memberships` basta, sin función nueva. Hay que unir por `organization_id` **y** `user_id`.
- **Ya construido en `H6-voluntariado` y que sirve de modelo:**
  - `ParticipationListItem.alias`, `AttendanceCandidate.alias` y `RescuerPickerItem.alias`.
  - En `packages/contracts/test/behavior.test.ts`, la prueba que rechaza `displayName`, `fullName`, `phone` y `email` en esas filas.
  - En `infra/scripts/smoke.sh`, la línea 177, que falla si una lista trae `"displayName"`.
- **Cómo se pinta en la web:** `add-participants-dialog.tsx:82` ya hace `item.alias ?? item.displayName`. Aquí el respaldo deja de ser el nombre y pasa a ser el texto `people.noAlias` («Sin alias» / «Sans alias»).

## 3. Qué cambia, por carpeta

### `packages/contracts`
- **`common.ts`:**
  - `PersonRef = z.strictObject({ id: Id, alias: z.string().nullable() })`. Sustituye a `{ id, displayName }`; `null` = la persona aún no tiene alias.
  - Nuevo `NamedPersonRef = z.strictObject({ id: Id, displayName: z.string() })`, solo para el administrador (D-AL1).
- **`admin.ts`:** `AuditLogItem.actor` y `subject` pasan a `NamedPersonRef` (operación no montada, de `H6-privacidad`; la forma de la respuesta no cambia).
- **`teams.ts`:** `RescuerPickerItem` pierde `displayName`. `ListRescuersQuery.q` busca solo en el alias (comentario). `CoordinatorOption = PersonRef`, que ahora es alias (D-AL2).
- **`missions.ts`** y **`routes.ts`:** sin cambio de código, porque usan `PersonRef`. Solo cambia el comentario de `coordinator`.
- **`endpoints.ts`:** notas de `listMissions`, `getMission`, `listMissionHistory`, `getRoute`, `getTeam`, `listRescuers` y `listCoordinators`: «la persona sale por su alias (D-35); `alias: null` si aún no tiene».
- **`test/behavior.test.ts`:**
  - `PersonRef` acepta `{id, alias}` y `{id, alias: null}`, y rechaza `displayName`, `fullName`, `phone` y `email`.
  - `RescuerPickerItem` rechaza `displayName`.
  - `NamedPersonRef` conserva el nombre.
- Se regeneran `openapi.json` y el doc 06 (`gen:openapi`, `gen:doc`).

### `apps/api`
- **`src/missions/mission-reads.ts`:**
  - `cu.display_name AS coordinator_name` pasa a `cm.alias AS coordinator_alias`, con `LEFT JOIN memberships cm ON cm.organization_id = m.organization_id AND cm.user_id = m.coordinator_id`.
  - `coordinator` es `null` solo si `m.coordinator_id IS NULL`. Antes dependía del nombre.
  - En el historial, `u.display_name AS actor_name` pasa a `am.alias AS actor_alias`, con `LEFT JOIN memberships am` sobre la organización de la fila de auditoría. `actor` es `null` solo si `actor_user_id IS NULL`.
- **`src/identity/organization.service.ts` (`listCoordinators`):**
  - Devuelve `{ id, alias }` desde `memberships.alias`, ordenado por `lower(alias)` y `id`, con los `NULL` al final.
  - Mantiene el filtro de `users.anonymized_at`.
- **`src/routes/route-reads.ts`:** `created_by_name` y `validated_by_name` pasan a ser el alias, con `LEFT JOIN memberships` por la organización de la ruta. Desaparece `COALESCE(..., '')`.
- **`src/teams/teams.service.ts` (`detailIn`):** los miembros pasan a `{ id, alias: m.alias }`, ordenados por `lower(m.alias) NULLS LAST, u.id`. `ACTIVE_MEMBER` no cambia.
- **`src/teams/rescuers.service.ts`:** sin `displayName`; `q` solo `m.alias ILIKE`; orden por alias.
- **Pruebas:**
  - Se tocan `test/api/missions.test.ts` (líneas 373, 521 y 550–554), `test/api/teams.test.ts` (162, 164 y 241) y `test/api/rescuers.test.ts` (66, 70, 79 y 89).
  - Además, `test/api/routes-reads.test.ts` (autor y validador con alias).
  - Las fábricas de `test/support/fixtures.ts` ya aceptan `alias` (`MemberOptions.alias`).

### `apps/web`
- **`packages/i18n`:** `people.noAlias` en `es` y `fr`.
- **Lugares que pasan de `displayName` a `alias ?? t('people.noAlias')`:**
  - `pages/missions-page.tsx:112`
  - `pages/home-page.tsx:148`
  - `pages/mission-detail-page.tsx:215`
  - `missions/mission-history.tsx:70`
  - `pages/route-detail-page.tsx:305,307`
  - `teams/team-page.tsx:109,115,118`
  - `teams/add-members-dialog.tsx:92`
  - `participations/add-participants-dialog.tsx:82`
  - `pages/create-mission-page.tsx:208`
  - `missions/mission-edit-form.tsx:138`
  - `admin/user-dialogs.tsx:82` (reasignar)
- **Lugares que no cambian (D-AL1, o uno mismo):** `admin/users-section.tsx`, `admin/signup-inbox.tsx`, `admin/user-page.tsx`, `account-page.tsx` y `home-page.tsx:51`.
- **Pruebas:** `test/mission-fixtures.ts`, `test/support.tsx`, `test/missions.test.tsx`, `test/home.test.tsx`, `test/route-detail.test.tsx`, `test/team-detail.test.tsx`, `test/create-mission.test.tsx`, `test/admin-users.test.tsx`, `test/route-continue.test.tsx`, `test/route-editor.test.tsx` y `test/generate-routes.test.tsx`. Hay que cambiar los ejemplos `displayName` de `PersonRef` por `alias`, más una prueba de `noAlias`.

### `db/`
Nada. Sin migración: la columna, el índice y la política ya existen (0008 y 0015).

### `data/seed`
Nada: todos los miembros de la semilla ya reciben alias (`seedAliases`), salvo `rescatista6`, que tiene el perfil incompleto.

### `infra/`
`scripts/smoke.sh`: el bloque de equipos comprueba que el detalle de un equipo de la semilla trae `"alias":"` y no `"displayName"` (como la línea 177).

## 4. Puertos implicados
Ninguno.

## 5. Decisiones con alternativa descartada

| Id | Decisión | Descartada |
|---|---|---|
| D-AL1 | El administrador conserva el nombre en sus listas; `AuditLogItem` pasa a `NamedPersonRef` | Alias también en las listas del administrador (decisión del usuario) |
| D-AL2 | `listCoordinators` devuelve alias, también en la reasignación del administrador (es el mismo selector) | Mantener el nombre en el selector. Tampoco una forma distinta por rol: duplica el contrato para un solo diálogo, y el administrador tiene la ficha |
| D-AL3 | `listRescuers.q` solo por alias | Nombre o alias (decisión del usuario) |
| D-AL4 | `PersonRef` cambia de forma: `{id, alias: string \| null}` | (a) Dejar `displayName` y rellenarlo con el alias: oculta el cambio y no deja probar en el contrato que el nombre no sale. (b) Añadir `alias` junto a `displayName`: el nombre seguiría saliendo en las listas (contra D-35) |
| D-AL5 | `alias: null` se pinta como «Sin alias», nunca con el nombre | Recurrir al nombre si falta el alias: vuelve a sacar el nombre en una lista |
| D-AL6 | Sin migración: `JOIN memberships`, que el personal ya lee | Una función `SECURITY DEFINER` como `mission_coordinator_alias`: solo hace falta para el rescatista, que no ve estas listas |

## 6. Riesgos
- **R1. Cambio rompedor del contrato:** web y API se despliegan juntas (misma imagen y misma pila), sin clientes externos. T1 compila con valores provisionales y T2 a T4 los sustituyen.
- **R2. Un `JOIN` a `memberships` sin `organization_id` podría cruzar organizaciones (INV-01):** cada `JOIN` se hace por `organization_id` **y** `user_id`. La prueba de aislamiento de cada lectura sigue en `missions.test.ts`, `teams.test.ts` y `routes-reads.test.ts`.
- **R3. Anonimización (INV-22):** tras `deleteMyData` (`H6-privacidad`) el alias seguiría siendo identificable. Se anota en el plan de `H6-privacidad`. Aquí no se toca.
- **R4. El E2E busca nombres:** `h1-demo.spec.ts:386` espera el nombre del coordinador en el historial. Pasa a esperar su alias, que se lee de la base con `support/stack.ts`, y a comprobar que el nombre **no** sale.

## 7. Verificación
- **Pruebas por INV:** INV-01 (aislamiento de las lecturas tocadas), con las pruebas que ya existen en `test:api`. No se toca ningún otro INV.
- **Privacidad en el contrato (RN-21, D-35):** `behavior.test.ts`. `PersonRef` y `RescuerPickerItem` rechazan `displayName`, `fullName`, `phone` y `email`.
- **Demostración como E2E (`apps/web/e2e/alias-demo.spec.ts`, escritorio y 375 px, la última prueba solo con teclado y en francés):**
  1. Como `coordinador@example.org`, la lista de misiones y el detalle de la misión de la semilla enseñan el **alias** del responsable y no su nombre.
  2. El historial de la misión enseña el alias del autor.
  3. El detalle de una ruta enseña el alias del autor y de quien validó.
  4. El detalle de un equipo de la semilla enseña los alias de los miembros. «Añadir miembros» busca por alias y no encuentra a nadie por nombre.
  5. El selector «Coordinador responsable» de «Nueva misión» ofrece alias.
  6. Como administrador, la lista de usuarios sigue enseñando nombres (D-AL1).
  7. En ninguna de esas vistas aparece el nombre de un miembro de la semilla (lista de `demo.json`).
- **Comandos:**
  - Rápida, por tarea: la que diga cada tarea en `tasks.md`.
  - Completa, al cerrar: `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm --filter @onway/api test:db`, `pnpm --filter @onway/api test:api` y `db/tests/run-postgis.sh`.
  - Después, el E2E con `CI=1` en la pila `onway-e2e`: `COMPOSE_FILE=compose.yml:infra/compose.e2e.yml COMPOSE_PROJECT_NAME=onway-e2e ONWAY_HTTP_PORT=18080 docker compose up --build --wait -d`, y con las mismas variables y `E2E_BASE_URL=http://localhost:18080 CI=1 pnpm --filter @onway/web e2e`.
  - Por último, `docker compose up --build --wait && infra/scripts/smoke.sh` en la pila `onway`. Ahí el smoke ya falla en «Valle de Ordesa»: se comprueba que la parte nueva pasa.
- **Revisores al cerrar:** `reviewer`, `reviewer-security` (datos personales en listas), `reviewer-ui` (web e i18n) y `reviewer-db` (consultas del API).

## 8. Documentos que hay que actualizar
- **Doc 01:** D-35, con la excepción del administrador (D-AL1) y el selector de coordinadores (D-AL2), y su registro de cambios.
- **Doc 02:** §3.8, donde los miembros del equipo pasan a alias; el historial de la misión (RN-05); el historial de versiones de la ruta («autor» es el alias); el selector de responsable; y el registro de cambios.
- **Doc 06:** se regenera (`PersonRef`, `NamedPersonRef`, `RescuerPickerItem` y las notas), más una entrada en su registro de cambios.
- **Doc 07:** una línea «Tal como se construyó (`alias`)» junto al aviso de B-07 en H6, y el registro de cambios.
- **Backlog:** B-07 pasa a **Construido**, y se añade la limpieza de `coordinatorName` (§1, fuera de alcance).
- **`apps/web/e2e/README.md`:** qué crea `alias-demo` (nada: solo lee).
- **`docs/estado.md`** y **`docs/historial.md`:** al cerrar.
