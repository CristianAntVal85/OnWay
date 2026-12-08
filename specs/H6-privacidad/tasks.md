# H6-privacidad · Tareas

Plan: `specs/H6-privacidad/plan.md`. Las tareas van en orden de dependencia, con un commit por tarea: `<tipo>(H6-privacidad): Tn <resumen>`. Rama: `hito/H6-privacidad`.

- [x] **T1. Contrato, decisiones y documentos de entrada.** Cubre D-P1 a D-P8, RF-809 y RF-810 (la aclaración) y las notas de las 7 operaciones.
  - **Qué se hace:**
    - **Contrato:**
      - `PersonRef` gana `anonymized: z.boolean()`, en `common.ts`;
      - `ParticipationListItem` y `AttendanceCandidate` ganan `anonymized`;
      - `MyHistoryItem` gana `activatedAt` y `team: TeamRef.nullable()`, y `UserHistoryItem` pasa a ser el mismo esquema;
      - `MyAccessLogItem` pasa a `actor: PersonRef.nullable()` y `actorRole: z.enum(['admin','coordinator']).nullable()`, sin `actorDisplayName`;
      - `DataExport`, nuevo (plan §2);
      - las notas de las 7 operaciones en `endpoints.ts`.
    - **Pruebas del contrato:** las del plan §3.
    - **Regenerar** el OpenAPI y el doc 06.
    - **Documentos:** los de «En T1» del plan §7.
    - **Compilación:** los productores de la API que dejan de compilar llevan `anonymized: false` provisional, con un `TODO(T3)`.
  - **Archivos:** `packages/contracts/src/common.ts`, `packages/contracts/src/profile.ts`, `packages/contracts/src/admin.ts`, `packages/contracts/src/participations.ts`, `packages/contracts/src/endpoints.ts`, `packages/contracts/test/behavior.test.ts`, los productores de `apps/api/src` del plan §3 (provisional), `docs/01-vision-y-requisitos.md`, `docs/03-modelo-de-dominio.md`, `docs/05-modelo-de-datos.md` y `docs/06-contratos-de-api.md`.
  - **Comprobación:** `pnpm --filter @onway/contracts gen:openapi && pnpm --filter @onway/contracts gen:doc gen/ && pnpm check @onway/contracts && pnpm typecheck`.
  - **Hecho cuando:** las pruebas del contrato pasan, `pnpm typecheck` está en verde en todo el monorepo y el doc 06 está regenerado con su registro.

- [x] **T2. Migración 0016 y las invariantes en la base.** Cubre INV-19, INV-22, D-P1, D-P5 y D-P8.
  - **Qué se hace:**
    - **`0016_privacy.sql`:** redefine `delete_own_rescuer_data()` (`alias = NULL` en sus membresías y sus `pending` a `withdrawn`) y crea `list_my_access_log(p_limit, p_offset)` (plan §3), con sus `GRANT`. Entra en `_journal.json` y en lo que cuente migraciones (como hizo 0015).
    - **Pruebas como `onway_app`, en `privacy-policy.test.ts`:**
      - **INV-19:** el administrador lee con `read_rescuer_sensitive` y queda exactamente una fila `sensitive_data_read` con actor y sujeto. Un perfil de otra organización da `no_data_found` y no deja fila; un coordinador y un rescatista dan `insufficient_privilege`. El administrador no lee `rescuer_sensitive` directamente: 0 filas.
      - **INV-22:** tras `delete_own_rescuer_data()`:
        - las participaciones siguen con su `participated`, las `pending` están `withdrawn` y las `accepted` no cambian;
        - `alias` es `NULL`, no queda contacto, sensibles ni habilidades, y el usuario está anonimizado y sin sesiones;
        - hay una fila `personal_data_deleted` y las filas de auditoría anteriores siguen ahí;
        - una segunda llamada da `no_data_found`.
      - **D-P8:** `list_my_access_log` devuelve solo las filas de las que soy sujeto, solo de las dos acciones, con el alias y el rol del actor y el total.
  - **Archivos:** `db/migrations/0016_privacy.sql`, `db/migrations/meta/_journal.json`, `apps/api/src/db/migrate.ts` (si cuenta migraciones), `apps/api/test/db/privacy-policy.test.ts` (nuevo), `apps/api/test/db/fixture.ts`, `apps/api/test/db/schema.test.ts`, `apps/api/test/api/database.test.ts`, `db/tests/run_tests.sql`, `db/tests/seed_and_tests.sql` e `infra/compose.yml` (si nombra la última migración).
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:db && db/tests/run-postgis.sh`.
  - **Hecho cuando:** `test:db` y `run-postgis.sh` están en verde con las pruebas nuevas.

- [x] **T3. La marca «anonimizado» en las listas de la API.** Cubre INV-22 en las listas y D-P1.
  - **Qué se hace:** se quitan los `anonymized: false` provisionales:
    - el actor del historial de la misión, los miembros de un equipo, la bandeja y los candidatos de «¿Quién participó?» leen `u.anonymized_at IS NOT NULL`;
    - el responsable, los autores de las rutas y los selectores de personal llevan `false` con el comentario del plan §5.
    
    Pruebas de API: un rescatista anonimizado con una participación aceptada en una misión cerrada sale en la bandeja y en el historial de la misión con `alias: null` (o `''` en la bandeja) y `anonymized: true`, y no sale en el selector de rescatistas.
  - **Archivos:** `apps/api/src/missions/mission-reads.ts`, `apps/api/src/missions/my-missions.service.ts`, `apps/api/src/routes/route-reads.ts`, `apps/api/src/teams/teams.service.ts`, `apps/api/src/teams/rescuers.service.ts`, `apps/api/src/identity/organization.service.ts`, `apps/api/src/participations/participation-reads.service.ts`, `apps/api/test/api/participations.test.ts` y `apps/api/test/api/missions.test.ts`.
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api -- participations missions teams`.
  - **Hecho cuando:** no queda ningún `TODO(T3)` (`grep -rn "TODO(T3)" apps/api/src` vacío) y las pruebas pasan.

- [x] **T4. Historial y registro de accesos del rescatista.** Cubre RF-809, INV-21, INV-26 e INV-28 (registro): `listMyHistory` y `listMyAccessLog`.
  - **Qué se hace:**
    - `history-query.ts` con la consulta de INV-21: participaciones `participated = true` de misiones `closed`, con `targetLabel`, `activatedAt`, `closedAt` y el equipo de `via_team_id`, paginada y ordenada por `closed_at DESC, mission_id`.
    - `privacy.controller.ts` y `privacy.service.ts`, con las dos operaciones; el registro sale de `list_my_access_log`.
    - Se montan en `ProfileModule`.
  - **Pruebas en `privacy.test.ts`:**
    - **INV-21:** un aceptado desmarcado no sale, una misión activa no sale, y una reabierta deja de salir hasta que se vuelve a cerrar marcándolo.
    - **INV-26 e INV-28:** un coordinador con participación abre el certificado y la fila sale en el registro del rescatista, con su alias y `actorRole: 'coordinator'`. Una lectura del administrador sale con `admin`. Las filas de otro rescatista no salen.
    - **Roles:** un coordinador recibe 403 en las dos.
  - **Archivos:** `apps/api/src/profile/history-query.ts`, `apps/api/src/profile/privacy.controller.ts`, `apps/api/src/profile/privacy.service.ts`, `apps/api/src/profile/profile.module.ts`, `apps/api/test/api/privacy.test.ts` (nuevo) y `apps/api/test/api/app.test.ts` (montadas: 92).
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api -- privacy app`.
  - **Hecho cuando:** las pruebas pasan y `app.test.ts` cuenta 92 montadas.

- [x] **T5. Descargar y eliminar mis datos.** Cubre RF-812, RN-22, INV-22, D-P3 y D-P6: `exportMyData` y `deleteMyData`.
  - **Qué se hace:**
    - **`exportMyData`:** arma `DataExport`, lo valida con el esquema y lo envía como `application/json` con `Content-Disposition: attachment; filename="onway-mis-datos.json"` y `Cache-Control: no-store`.
    - **`deleteMyData`:** comprueba la contraseña con `verifyPassword`, llama a `delete_own_rescuer_data()`, borra los archivos con `database.afterCommit(() => storage.delete(key))` y limpia la cookie de sesión.
  - **Pruebas en `privacy.test.ts`:**
    - **Exportar:** la exportación lleva documento y dirección descifrados y valida contra `DataExport`.
    - **Contraseña:** con una contraseña errónea, `INVALID_CREDENTIALS` y no cambia nada.
    - **INV-22, tras el borrado:**
      - la siguiente petición con la misma cookie da 401 y `login` falla;
      - el archivo del certificado ya no está en el `FileStorage` de prueba;
      - las participaciones y `listMissionHistory` siguen, con `anonymized: true`;
      - el administrador recibe `NOT_FOUND` en `getUser`.
    - **Registro:** el registro de la aplicación no contiene ni el documento ni la dirección.
  - **Archivos:** `apps/api/src/profile/privacy.controller.ts`, `apps/api/src/profile/privacy.service.ts`, `apps/api/src/profile/profile.module.ts` (si necesita `FileStorage`) y `apps/api/test/api/privacy.test.ts`.
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api -- privacy app`.
  - **Hecho cuando:** las pruebas pasan y `app.test.ts` cuenta 94 montadas.

- [x] **T6. Datos sensibles, historial y registro del administrador.** Cubre RF-810, RF-813, INV-19, INV-26 y D-P7: `readUserSensitive`, `listUserHistory` y `listAuditLog`.
  - **Qué se hace:**
    - **`readUserSensitive`:** busca el perfil del usuario en la organización (si no lo hay, o está `deleted`, 404), llama a `read_rescuer_sensitive` y descifra con `SensitiveCipher`. Lleva `no-store`.
    - **`listUserHistory`:** reutiliza `history-query.ts`; si la persona no es de la organización, 404.
    - **`audit-log.service.ts`:** aplica los filtros de D-P7, con `actor` y `subject` como `NamedPersonRef` desde `users.display_name` (`null` si no hay persona).
  - **Pruebas en `admin-audit.test.ts`:**
    - **INV-19:** cada `readUserSensitive` añade una fila y aparece en `listAuditLog?onlyAccessToPersonalData=true`. Un usuario de otra organización da 404 y no deja fila.
    - **INV-26:** `certificate_opened` sale con el actor y el sujeto.
    - **Filtros:** `userId`, `action`, `from` y `to` filtran; `team_created` y `mission_closed` no salen nunca.
    - **Historial:** `listUserHistory` coincide con `listMyHistory` del mismo rescatista.
    - **Roles:** el coordinador recibe 403 en las tres.
  - **Archivos:** `apps/api/src/admin/users.controller.ts`, `apps/api/src/admin/users.service.ts`, `apps/api/src/admin/audit-log.service.ts` (nuevo), `apps/api/src/admin/admin.controller.ts`, `apps/api/src/admin/admin.module.ts`, `apps/api/test/api/admin-audit.test.ts` (nuevo) y `apps/api/test/api/app.test.ts` (montadas: 97).
  - **Comprobación:** `pnpm check @onway/api && pnpm --filter @onway/api test:api -- admin-audit admin-users app`.
  - **Hecho cuando:** las pruebas pasan y `app.test.ts` cuenta **97** montadas.

- [x] **T7. Web: historial y «Mis datos y privacidad» en Mi perfil.** Cubre RF-809, RF-812 y el boceto 15.
  - **Qué se hace:**
    - **«Historial de misiones»:** nombre, fechas y equipo, paginado, con los estados de carga, vacío («Aún no hay misiones confirmadas») y error.
    - **«Mis datos y privacidad», con tres partes:**
      - **Quién ha accedido:** alias o «Participante anónimo», rol, acción y fecha, paginado.
      - **Descargar mis datos:** baja el JSON del endpoint, con un enlace o un `fetch` a `blob`.
      - **Eliminar mis datos:** abre un diálogo que explica qué se borra y qué queda anonimizado. Pide la contraseña y escribir `ELIMINAR`, con el foco inicial en «Cancelar» y el error `INVALID_CREDENTIALS` en su campo. Al acabar, lleva al acceso con un aviso.
    - Textos en es y fr. Se usa con teclado y a 375 px.
    - Pruebas de componente (Vitest) del diálogo: no envía sin `ELIMINAR` y enseña el error de la contraseña.
  - **Archivos:** `apps/web/src/profile/history-section.tsx`, `apps/web/src/profile/privacy-section.tsx`, `apps/web/src/profile/delete-data-dialog.tsx` (nuevos), `apps/web/src/profile/queries.ts`, `apps/web/src/pages/profile-page.tsx`, `apps/web/src/styles.css` (si hace falta), `packages/i18n/src/es.ts`, `packages/i18n/src/fr.ts` y la prueba junto al diálogo, `apps/web/src/profile/delete-data-dialog.test.tsx`.
  - **Comprobación:** `pnpm check @onway/web @onway/i18n`, y una comprobación a 375 px en la pila de desarrollo (`docker compose up --build --wait`).
  - **Hecho cuando:** la comprobación pasa y las tres secciones se ven y se usan con teclado a 375 px.

- [x] **T8. Web: administración y la persona anonimizada en las listas.** Cubre RF-810, RF-813, el boceto 13 y D-P1.
  - **Qué se hace:**
    - **Ficha de usuario:**
      - «Ver datos sensibles» abre un diálogo que avisa de que la consulta queda registrada y, al confirmar, enseña documento y dirección. Al cerrarse se descartan: no quedan en la caché de consultas.
      - «Historial de misiones», paginado.
    - **«Registro de accesos» en Administración:**
      - **Columnas:** fecha, acción, quién y de quién, con los nombres (D-AL1).
      - **Filtros:** usuario, acción, desde y hasta, y «Solo accesos a datos personales» activado por defecto. Viven en la dirección.
      - Paginado, con los estados de carga, vacío y error.
    - **`person-label.ts`:** `personLabel(ref, t)` devuelve el alias, «Sin alias» (`common.noAlias`) o «Participante anónimo» (`common.anonymous`). Sustituye los usos del plan §5 y `aliasText`, y elimina `volunteers.list.noAlias`.
  - **Archivos:** `apps/web/src/admin/user-page.tsx`, `apps/web/src/admin/sensitive-dialog.tsx` (nuevo), `apps/web/src/admin/audit-log-section.tsx` (nuevo), `apps/web/src/admin/queries.ts`, `apps/web/src/pages/admin-page.tsx`, `apps/web/src/components/person-label.ts` (nuevo) con su prueba `person-label.test.ts`, las 12 vistas del plan §5, `packages/i18n/src/es.ts` y `packages/i18n/src/fr.ts`.
  - **Comprobación:** `pnpm check @onway/web @onway/i18n && grep -rn "volunteers.list.noAlias" apps/web/src packages/i18n/src` (vacío), y una comprobación a 375 px de la ficha y del registro.
  - **Hecho cuando:** la comprobación pasa y no queda ningún `alias ?? t('common.noAlias')` fuera de `person-label.ts`.

- [x] **T9. Semilla, smoke y demostración extremo a extremo.** Cubre la demostración del plan §1 (criterios 1 y 10 del doc 07 §4).
  - **Qué se hace:**
    - **Semilla:** «Maladeta» con `rescatista1` confirmado y otro aceptado desmarcado (plan §3).
    - **`smoke.sh`:** el bloque del plan §3.
    - **`h6-privacidad-demo.spec.ts`:** los 5 pasos, en escritorio y a 375 px; la pasada de 375 px, solo con teclado y en francés. Crea su rescatista y su misión «E2E …», nunca usa una cuenta de la semilla, y comprueba en la base `participated`, `alias IS NULL` y la fila `personal_data_deleted`.
    - **Otras demostraciones:** se adaptan las que esperen `actorDisplayName` o el texto de «Sin alias» de la bandeja.
    - **Documentación:** `apps/web/e2e/README.md` (qué crea y deja) y `data/seed/README.md`.
  - **Archivos:** `data/seed/demo.json`, `apps/api/src/seed/seed.ts`, `apps/api/src/seed/demo.ts` (si el esquema de la semilla necesita las participaciones), `apps/api/test/api/seed.test.ts`, `infra/scripts/smoke.sh`, `apps/web/e2e/h6-privacidad-demo.spec.ts` (nuevo), `apps/web/e2e/support/stack.ts`, `apps/web/e2e/README.md` y `data/seed/README.md`.
  - **Comprobación:**
    1. `pnpm check @onway/api @onway/web && pnpm --filter @onway/api test:api -- seed`.
    2. En la pila de pruebas: `COMPOSE_FILE=compose.yml:infra/compose.e2e.yml COMPOSE_PROJECT_NAME=onway-e2e ONWAY_HTTP_PORT=18080 docker compose down -v && COMPOSE_FILE=compose.yml:infra/compose.e2e.yml COMPOSE_PROJECT_NAME=onway-e2e ONWAY_HTTP_PORT=18080 docker compose up --build --wait -d`.
    3. Con las mismas variables: `E2E_BASE_URL=http://localhost:18080 pnpm --filter @onway/web exec playwright test -c e2e h6-privacidad-demo.spec.ts`.
    4. `ONWAY_HTTP_PORT=18080 infra/scripts/smoke.sh`, para ver el bloque nuevo.
  - **Hecho cuando:** la demostración pasa en los dos formatos y el bloque nuevo del smoke pasa.

- [x] **T10. Documentos de cierre y verificación completa.** Cubre los criterios 2 y 11 del doc 07 §4.
  - **Qué se hace:**
    - **Documentos:** los de «En T10» del plan §7.
    - **Doc 07:** la fila «Tal como se construyó (`H6-privacidad`)», con las desviaciones y las 97 montadas.
    - **`docs/estado.md`:** H6 completo, y H7 como siguiente paso, sin pasar de 30 líneas.
    - **`docs/historial.md`:** la entrada del hito.
    - **Verificación completa:** la del plan §6, ejecutada una vez, con su resultado anotado aquí.
  - **Archivos:** `docs/02-flujo-coordinador-y-vistas.md`, `docs/07-plan-de-implementacion.md`, `docs/estado.md`, `docs/historial.md`, `CLAUDE.md` y `specs/H6-privacidad/tasks.md`.
  - **Comprobación:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm build && pnpm test && pnpm --filter @onway/api test:db && pnpm --filter @onway/api test:api && db/tests/run-postgis.sh`, y el E2E entero con `CI=1` en `onway-e2e` (plan §6).
  - **Hecho cuando:** todo está en verde y los documentos están al día.
  - **Resultado (2026-12-08):** todo en verde a la primera. `lint`, `format:check`, `typecheck` y `build`; `test` (i18n 8, api 226, web 1157, más contracts y geo); `test:db` 112 (11 archivos); `test:api` 699 (40 archivos); `run-postgis.sh` 194 PASS; E2E entero con `CI=1` en `onway-e2e` reconstruida, **221 de 221**, sin intermitentes. `smoke.sh` sobre `onway-e2e` (base nueva) en verde con el bloque de privacidad.

## Desviaciones y decisiones que el plan no cubría

- **Confirmado de la semilla:** `rescatista4`, no `rescatista1`. Con `rescatista1` en «Maladeta», cualquier coordinador abre su certificado (INV-28) y el smoke perdía su comprobación del 404. `rescatista1` sigue sin participaciones.
- **Foco en «Ver datos sensibles»:** el botón «Ver los datos» se desactivaba con el foco dentro y, en Chrome, el foco caía a `body` y Escape dejaba de cerrar el diálogo. Visto en la comprobación a 375 px; ahora el foco pasa a «Cerrar» y una prueba lo cubre con Escape.
- **Filtro de persona del registro:** llega desde la ficha (`?audit.user=`, «Ver su registro de accesos»), no es un selector. Así la página no lista a toda la organización ni añade otra lectura de usuarios.
- **«Solo accesos a datos personales»** es la vista por defecto y no cuenta como filtro para el mensaje de vacío.
- **Rama:** sale de `docs/estado-tras-alias` (PR #39 abierta).
- **Doc 06:** editado a mano en las filas de estas operaciones, porque el generador borraba las notas escritas a mano.
- **`AuthService.confirmPassword`:** se extrae de `changePassword`.
- **Prueba de ruta no montada:** usa ahora `adaptRoute` (H9), porque `/my/history` ya está montada.
- **Pruebas de la web:** van en `apps/web/test/`, como las demás, y no junto al componente.
- **`person-label.ts`:** nace en T7 y no en T8.
- **`HistorySection`:** sirve también a la ficha del administrador (`useMissionHistory(userId?)`).
- **`addressText`:** se comparte entre Mi perfil y el diálogo del administrador.
- **Formato:** T9 incluye el formateo con Prettier de líneas de T7 y T8.
- **E2E:** la persona borrada se busca por su identificador, porque su correo también se anonimiza. `createApprovedRescuer` acepta el idioma, y la demostración entra al proyecto `mobile`.

## Validación (2026-12-08)

`reviewer`, `reviewer-db`, `reviewer-security` y `reviewer-ui`: APROBADO en la primera vuelta, sin hallazgos altos. Verificación completa en la pila `onway-review`: todo en verde, E2E 221 de 221 y smoke con el bloque de privacidad.

- **Corregido antes de la PR (medio-bajo, `reviewer-ui`):** el enlace «Ver su registro de accesos» abría `/admin?audit.user=…` arriba, con el registro unos 4200 px más abajo a 375 px. Ahora, llegando con `audit.user`, «Registro de accesos» se pinta la primera y recibe el foco tras el de `Shell`. El orden se fija al llegar, así que quitar el filtro no mueve la sección. Lo cubre `admin-audit.test.tsx`.

**Bajos sin corregir (no bloquean):**
- **Ofertas de misiones cerradas.** `0016_privacy.sql` retira solo las ofertas pendientes de misiones no cerradas, y D-P5 decía todas. No tiene efecto por INV-11, pero la nota de INV-22 en el doc 05 §9 no recoge «no cerradas».
- **Varias organizaciones.** Al borrar, el alias y la membresía cambian en todas las organizaciones del usuario, pero las ofertas solo se retiran en la de la sesión. No es demostrable con una organización por usuario.
- **Auditoría del retiro.** Las ofertas retiradas por el borrado no dejan su propia línea de auditoría.
- **`actor.id` en el registro de accesos.** `listMyAccessLog` entrega al rescatista el identificador interno de quien accedió, aunque la web no lo usa.
- **Página de la exportación.** El bucle de la exportación depende de que la página sea de 200, el tope de `PageQuery` y de `list_my_access_log`, y no hay prueba ni comentario que lo fije.
- **Regla CSS duplicada.** `.audit-person` está dos veces en `styles.css`.
- **Diálogo de datos sensibles.** El título sigue en pregunta cuando ya enseña los datos. Es posible que el foco se pierda con un error que no sea 404 (no se probó).
- **Paginadores.** Dos `Pager` en Mi perfil llevarían el mismo `aria-label`.
- **Accesibilidad menor.** Botones de 40 px y casilla de 24 px, el patrón de toda la app. La nota de descarga no tiene `aria-describedby`. Las fechas del filtro salen en el formato del navegador.
- **Comentarios repetidos.** Hay un JSDoc duplicado en `session/session.ts` y dos comentarios seguidos en `profile/queries.ts`.

