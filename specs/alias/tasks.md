# alias · Tareas

Plan: `specs/alias/plan.md`. Las tareas van en orden de dependencia, con un commit por tarea: `<tipo>(alias): Tn <resumen>`. Rama: `hito/alias`, desde `main` después de fusionar la PR #37.

- [x] **T1. Contrato y documentos de entrada.** Cubre D-35 con D-AL1 a D-AL6, RN-21 y las notas de `listMissions`, `getMission`, `listMissionHistory`, `getRoute`, `getTeam`, `listRescuers` y `listCoordinators`.
  - **Qué se hace:**
    - **Contrato:**
      - `PersonRef` pasa a `{ id, alias: string | null }`.
      - Se crea `NamedPersonRef` (`{ id, displayName }`) y `AuditLogItem.actor` y `subject` pasan a usarlo.
      - `RescuerPickerItem` pierde `displayName`.
      - Comentarios de `coordinator`, `CoordinatorOption` y `ListRescuersQuery.q`, y las notas de `endpoints.ts` (plan §3).
    - **Pruebas del contrato** (`behavior.test.ts`):
      - `PersonRef` acepta `alias` y `alias: null`.
      - `PersonRef` y `RescuerPickerItem` rechazan `displayName`, `fullName`, `phone` y `email`.
      - `NamedPersonRef` conserva `displayName`.
    - **Regenerar** el OpenAPI y el doc 06, con su registro de cambios.
    - **Doc 01:** D-35 con D-AL1 y D-AL2, y su registro.
    - **Compilación:** se rellenan los sitios que dejan de compilar con un valor provisional (`alias: null` en la API, `?.alias ?? ''` en la web) y se anota en el commit. La lógica llega en T2 a T4.
  - **Archivos:** `packages/contracts/src/common.ts`, `packages/contracts/src/admin.ts`, `packages/contracts/src/teams.ts`, `packages/contracts/src/missions.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/test/behavior.test.ts`, `docs/01-vision-y-requisitos.md` y `docs/06-contratos-de-api.md`. Provisionales: `apps/api/src/missions/mission-reads.ts`, `apps/api/src/routes/route-reads.ts`, `apps/api/src/teams/teams.service.ts`, `apps/api/src/teams/rescuers.service.ts`, `apps/api/src/identity/organization.service.ts` y los componentes de la web del plan §3.
  - **Comprobación:** `pnpm --filter @onway/contracts gen:openapi && pnpm --filter @onway/contracts gen:doc gen/ && pnpm check @onway/contracts && pnpm typecheck`.
  - **Hecho cuando:** las pruebas del contrato pasan, `pnpm typecheck` está en verde en todo el monorepo y el doc 06 está regenerado con `PersonRef` (alias) y `NamedPersonRef`.

- [x] **T2. Misiones: responsable, historial y selector de coordinadores con alias.** Cubre `listMissions`, `getMission` y las que devuelven `MissionDetail`, `listMissionHistory`, `listCoordinators`, D-AL2 e INV-01.
  - **Qué se hace:**
    - **`mission-reads.ts`:**
      - El responsable sale de `memberships.alias` (`LEFT JOIN memberships cm ON cm.organization_id = m.organization_id AND cm.user_id = m.coordinator_id`). `coordinator` es `null` solo sin `coordinator_id`.
      - El actor del historial sale del alias, con el `JOIN` por la organización de la fila. `actor` es `null` solo sin `actor_user_id`.
    - **`listCoordinators`:** devuelve `{ id, alias }`, ordenado por `lower(alias)` (`NULLS LAST`) y `id`.
    - **Pruebas:**
      - En `missions.test.ts`, las líneas 373, 521 y 550–554 esperan el alias (fijado con `MemberOptions.alias`) y las claves `['alias', 'id']`.
      - Un caso nuevo: un coordinador sin alias da `{ id, alias: null }`, nunca su nombre.
      - Las pruebas de aislamiento (404 de otra organización) siguen en verde.
  - **Archivos:** `apps/api/src/missions/mission-reads.ts`, `apps/api/src/identity/organization.service.ts` y `apps/api/test/api/missions.test.ts`.
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api missions`.
  - **Hecho cuando:** ninguna respuesta de misiones, historial o coordinadores lleva `displayName`, y `test:api missions` pasa.

- [x] **T3. Rutas y equipos: autor, validador, miembros y selector de rescatistas con alias.** Cubre `getRoute` y las que devuelven `RouteDetail`, `getTeam` y las que devuelven `TeamDetail`, `listRescuers`, D-AL3 e INV-01.
  - **Qué se hace:**
    - **`route-reads.ts`:** `createdBy` y `validatedBy` salen del alias, con `LEFT JOIN memberships` por la organización de la ruta. Se quita `COALESCE(..., '')`.
    - **`teams.service.ts`:** los miembros salen como `{ id, alias }`, ordenados por `lower(m.alias) NULLS LAST, u.id`.
    - **`rescuers.service.ts`:** sin `displayName`; `q` solo en `m.alias`; orden por alias.
    - **Pruebas:**
      - `teams.test.ts` (líneas 162, 164 y 241) y `rescuers.test.ts` (66, 70, 79 y 89) con alias.
      - En `rescuers.test.ts`, un caso nuevo: buscar por un trozo del nombre que no está en el alias no devuelve a nadie (D-AL3).
      - En `routes-reads.test.ts`, el autor y el validador con su alias.
  - **Archivos:** `apps/api/src/routes/route-reads.ts`, `apps/api/src/teams/teams.service.ts`, `apps/api/src/teams/rescuers.service.ts`, `apps/api/test/api/routes-reads.test.ts`, `apps/api/test/api/teams.test.ts` y `apps/api/test/api/rescuers.test.ts`.
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api routes-reads teams rescuers`.
  - **Hecho cuando:** las tres suites pasan y ninguna de esas respuestas lleva `displayName`.

- [x] **T4. La web enseña el alias en esas listas.** Cubre D-35, D-AL1, D-AL2 y D-AL5.
  - **Qué se hace:**
    - Clave `people.noAlias` en `packages/i18n`, en `es` («Sin alias») y en `fr` («Sans alias»).
    - Los componentes del plan §3 enseñan `alias ?? t('people.noAlias')`, también en el `aria-label` de «Quitar» del miembro.
    - Las vistas del administrador (usuarios, altas y ficha) no cambian (D-AL1).
    - **Pruebas:** se actualizan los ejemplos de `PersonRef` en las pruebas de la web. Se añaden a `team-detail.test.tsx` un miembro con `alias: null` (se ve «Sin alias») y a `missions.test.tsx` un responsable con alias.
  - **Archivos:** `packages/i18n/src/types.ts` (si declara las claves), `packages/i18n/src/es.ts`, `packages/i18n/src/fr.ts`, `apps/web/src/pages/missions-page.tsx`, `apps/web/src/pages/home-page.tsx`, `apps/web/src/pages/mission-detail-page.tsx`, `apps/web/src/missions/mission-history.tsx`, `apps/web/src/pages/route-detail-page.tsx`, `apps/web/src/teams/team-page.tsx`, `apps/web/src/teams/add-members-dialog.tsx`, `apps/web/src/participations/add-participants-dialog.tsx`, `apps/web/src/pages/create-mission-page.tsx`, `apps/web/src/missions/mission-edit-form.tsx` y `apps/web/src/admin/user-dialogs.tsx`. Pruebas: `apps/web/test/mission-fixtures.ts`, `support.tsx`, `missions.test.tsx`, `home.test.tsx`, `route-detail.test.tsx`, `team-detail.test.tsx`, `create-mission.test.tsx`, `admin-users.test.tsx`, `route-continue.test.tsx`, `route-editor.test.tsx` y `generate-routes.test.tsx`.
  - **Comprobación:** `pnpm check @onway/i18n @onway/web`.
  - **Hecho cuando:** `rg -n "\.displayName" apps/web/src` solo encuentra la cuenta propia, el registro y las vistas del administrador, y las pruebas de la web pasan.

- [x] **T5. Smoke y demostración extremo a extremo.** Cubre la demostración del plan §7.
  - **Qué se hace:**
    - **`smoke.sh`:** el detalle de un equipo de la semilla trae `"alias":"` y no `"displayName"`.
    - **`h1-demo.spec.ts:386`:** espera el alias del coordinador, no su nombre.
    - **`support/stack.ts`:** se añade `memberAlias(email)`, que lee `memberships.alias` por `docker compose exec`.
    - **Nueva `alias-demo.spec.ts`:** los pasos 1 a 7 del plan §7 en escritorio y a 375 px; la última prueba, solo con teclado y en francés. Solo lee, no crea datos.
    - **`e2e/README.md`:** la entrada de `alias-demo`.
  - **Archivos:** `infra/scripts/smoke.sh`, `apps/web/e2e/h1-demo.spec.ts`, `apps/web/e2e/support/stack.ts`, nuevo `apps/web/e2e/alias-demo.spec.ts`, `apps/web/e2e/README.md` y `apps/web/e2e/playwright.config.ts` (proyecto móvil). Añadidos al implementar: `apps/web/e2e/h5-equipos-demo.spec.ts` (buscaba rescatistas por nombre) y `apps/web/e2e/h5-usuarios-demo.spec.ts` (reasignaba eligiendo el nombre).
  - **Comprobación:** `COMPOSE_FILE=compose.yml:infra/compose.e2e.yml COMPOSE_PROJECT_NAME=onway-e2e ONWAY_HTTP_PORT=18080 docker compose up --build --wait -d`, y con las mismas variables y `E2E_BASE_URL=http://localhost:18080`, `pnpm --filter @onway/web exec playwright test -c e2e alias-demo.spec.ts h1-demo.spec.ts`. Después, `docker compose up --build --wait && infra/scripts/smoke.sh` en la pila `onway`. Ahí el smoke ya falla en «Valle de Ordesa»: se comprueba que la parte nueva pasa.
  - **Hecho cuando:** `alias-demo` y `h1-demo` pasan en los dos formatos y la línea nueva del smoke dice `ok`.

- [x] **T6. Documentos de cierre y verificación completa.**
  - **Qué se hace:**
    - **Doc 02:** §3.8 (miembros con alias), el historial de la misión, el historial de versiones de la ruta y el selector de responsable, con su registro.
    - **Doc 07:** «Tal como se construyó (`alias`)» junto al aviso de B-07 en H6, y su registro.
    - **Backlog:** B-07 pasa a **Construido**, y se añade la limpieza de `coordinatorName` como entrada nueva.
    - Después, la verificación completa de CLAUDE.md con el E2E entero (`CI=1`) en `onway-e2e`.
    - Al terminar, `docs/estado.md` y `docs/historial.md`.
  - **Archivos:** `docs/02-flujo-coordinador-y-vistas.md`, `docs/07-plan-de-implementacion.md`, `docs/backlog-post-mvp.md`, `docs/estado.md` y `docs/historial.md`.
  - **Comprobación:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm build && pnpm test && pnpm --filter @onway/api test:db && pnpm --filter @onway/api test:api && db/tests/run-postgis.sh`. Después, `CI=1 E2E_BASE_URL=http://localhost:18080 COMPOSE_FILE=compose.yml:infra/compose.e2e.yml COMPOSE_PROJECT_NAME=onway-e2e pnpm --filter @onway/web e2e`.
  - **Hecho cuando:** todo en verde y los documentos al día. Queda lista para `/sdd-validate alias`, con los revisores `reviewer`, `reviewer-security`, `reviewer-ui` y `reviewer-db`.

## Validación (2026-12-07)

`reviewer`, `reviewer-db`, `reviewer-security` y `reviewer-ui`: APROBADO en la primera vuelta, sin hallazgos altos ni medios (E2E entero con `CI=1` en `onway-review`, 213 de 213). La rama se fusionó en `main` (PR #38) antes de terminar la validación. Bajos sin corregir:
- `apps/web/src/styles.css:2043` (`.mission-card-line`) y `:1777` (`.history-meta`) sin `overflow-wrap`: un alias largo sin espacios podría desbordar a 375 px (sin medir).
- Dos claves para «Sin alias»: `volunteers.list.noAlias` (`participations/volunteer-card.tsx:20`) y `common.noAlias`.
- `listRescuers` busca con `m.alias ILIKE '%…%'`, sin índice (`apps/api/src/teams/rescuers.service.ts:29`); irrelevante con decenas de personas.
- Una persona anonimizada conserva su alias en el historial y la autoría: se decide en `H6-privacidad` (INV-22).
- `coordinatorName` en Mis misiones: B-08 del backlog.
