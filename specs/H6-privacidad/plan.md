# H6-privacidad · Plan

Segunda y última parte de H6. La partición por demostración la decidió el usuario el 2026-12-05 (doc 07, H6). La primera parte, `H6-voluntariado`, está en `main` (PR #36), igual que la issue B-07 `alias` (PR #38). Rama: `hito/H6-privacidad`, desde `main` después de fusionar la PR #39 (documentos de estado).

## 1. Alcance

**Operaciones (7, `x-milestone: H6`):** `listMyHistory`, `listMyAccessLog`, `exportMyData`, `deleteMyData`, `readUserSensitive`, `listUserHistory` y `listAuditLog`. Al acabar hay **97 montadas** (las 90 de antes más estas 7) y H6 queda completo. `CURRENT_MILESTONE` ya es `'H6'`.

**Identificadores:** RF-809, RF-810, RF-812 y RF-813 (registro de accesos). INV-19, INV-21, INV-22, INV-26 e INV-28 (la parte del registro). RN-18, RN-19, RN-21 y RN-22. D-24, D-27, D-35 y D-AL1. Boceto 15 (Mi perfil: historial y «Mis datos y privacidad») y boceto 13 (Administración: «Datos sensibles y accesos»).

**Decisiones del usuario (2026-12-08):**
- **D-P1, alias de una persona anonimizada (INV-22).** `delete_own_rescuer_data()` pone `memberships.alias = NULL`, porque el alias sale del nombre (`aliasBase`). `PersonRef` gana `anonymized: boolean`, y también la fila de la bandeja (`ParticipationListItem`) y el candidato de «¿Quién participó?» (`AttendanceCandidate`). La web enseña «Participante anónimo» (es) / «Participant anonyme» (fr) cuando `anonymized` es `true`. *Descartadas:* «Sin alias» sin marca (confunde anonimizado con perfil incompleto y se aparta de INV-22) y un alias neutro `anonimoN` (no se traduce y parece un alias más).
- **D-P2, quién accedió a mis datos (D-35).** `MyAccessLogItem` deja `actorDisplayName` y pasa a `actor: PersonRef | null` más `actorRole: 'admin' | 'coordinator'`. *Descartadas:* el nombre real (excepción nueva a D-35) y solo el rol (no dice quién fue).
- **D-P3, exportar mis datos.** El JSON lleva el documento y la dirección **descifrados y completos**: es el titular quien los pide (derecho de acceso, RF-812). Se aclara RF-810 en el doc 01: «exportaciones» son las de terceros (GPX/KML, listas), no la del propio titular. Respuesta con `Cache-Control: no-store` y `Content-Disposition: attachment`. *Descartada:* solo enmascarados.

**Decisiones del plan (sin decisión pendiente del usuario; se anotan en los documentos):**
- **D-P4, el historial lleva lo que dice el doc 03 §8.9.** Es decir, nombre, fechas de activación y cierre y equipo con el que participó. El contrato hoy no tiene `activatedAt` ni el equipo. Manda el doc 03 para el *qué*, así que `MyHistoryItem` gana `activatedAt` (`Timestamp | null`) y `team` (`TeamRef | null`, de `participations.via_team_id`). `UserHistoryItem` pasa a ser el mismo esquema que `MyHistoryItem`. *Descartada:* dejar el contrato como está y apartarse del doc 03.
- **D-P5, ofertas abiertas al borrar los datos.** `delete_own_rescuer_data()` pasa las participaciones `pending` de la persona a `withdrawn`, para que nadie acepte a un «Participante anónimo». Las `accepted` y todas las de misiones cerradas no cambian: INV-22 dice «nunca borra participaciones», y las aceptadas son el registro de la misión. Si el coordinador quiere, la quita. *Descartada:* no tocar nada, que deja ofertas pendientes aceptables sin contacto.
- **D-P6, borrado de los archivos.** Los certificados se borran del almacenamiento con `database.afterCommit(...)` al confirmar, igual que hace `deleteMySkill` (`skills.service.ts:139`), y no con un trabajo del worker. El doc 06 §10 decía «el worker borra después»: se corrige. *Descartada:* una cola nueva en pg-boss para algo que ya resuelve el patrón existente. El riesgo es que, si la API cae entre el commit y el borrado, el archivo queda huérfano. Es el mismo bajo ya anotado en `H5-habilidades`.
- **D-P7, qué enseña `listAuditLog`.** Solo las acciones del enum `AuditAction` del contrato (accesos y cambios de cuenta); las de misiones, rutas, equipos y perfil no salen. Por eso la consulta filtra `action = ANY(AuditAction)`. `onlyAccessToPersonalData=true` restringe a `sensitive_data_read` y `certificate_opened`. `userId` filtra por el **sujeto** de los datos. Orden: `occurred_at DESC, id DESC`.
- **D-P8, el registro del rescatista por función.** El rescatista no lee las membresías del personal (`memberships_select`). El alias y el rol de quien accedió salen de una función `SECURITY DEFINER`, `list_my_access_log(p_limit, p_offset)`, en la migración 0016. Solo devuelve las filas con `subject_user_id = app_user_id()` y acción `sensitive_data_read` o `certificate_opened`. Es el mismo patrón que `mission_coordinator_alias` (0015).

**Demostración de `H6-privacidad`, en escritorio y a 375 px, con una pasada solo con teclado y en francés.** Es la última frase de la demostración de H6 en el doc 07, más el historial:
1. **Historial.** Un rescatista E2E con el perfil completo participa en una misión «E2E …» que el coordinador cierra marcándolo (y desmarcando a otro). En Mi perfil, «Historial de misiones» enseña esa misión con fechas y equipo; la del desmarcado no le sale a este.
2. **Lectura auditada.** El administrador abre la ficha del rescatista y pulsa «Ver datos sensibles», tras un diálogo que avisa de que la consulta queda registrada. Ve documento y dirección. En «Registro de accesos» de Administración aparece la línea con su nombre y el del rescatista (D-AL1). También ve el historial del rescatista en su ficha.
3. **Quién accedió.** El rescatista abre «Mis datos y privacidad», en Mi perfil. En «Quién ha accedido a mis datos» ve la lectura del administrador con su alias y su rol. Si un coordinador abrió su certificado, sale también.
4. **Descargar.** Pulsa «Descargar mis datos»: baja un JSON con su perfil, contacto, documento, dirección, habilidades, equipos, participaciones e historial.
5. **Borrar.** Pulsa «Eliminar mis datos», escribe su contraseña y `ELIMINAR`, y confirma. La sesión se cierra y ya no puede entrar. En la misión cerrada, el coordinador ve «Participante anónimo» en el historial de la misión y en la bandeja. En la base, las participaciones siguen con `participated = true`, el alias es `NULL` y el certificado ya no está en el almacenamiento. El administrador ve la línea `personal_data_deleted` en el registro.

**Fuera del alcance:**
- Que el administrador borre los datos de otro.
- Plazos de conservación y base legal (doc 03 §11: fuera mientras sea didáctico).
- Filtrar voluntarios por habilidad (RF-811, H9).
- Los bajos de hitos anteriores, salvo el de `alias` sobre las dos claves de «Sin alias», que se resuelve solo al unificar el texto de una persona en la web (T8).

## 2. Contexto para el implementador

**Requisitos (doc 01):**
- **RF-809 (Must), historial de misiones.** Es una lista automática de las misiones en que el rescatista ha participado: nombre, fechas y estado de la misión.
  - La ven el propio rescatista y el administrador. **El coordinador no** (D-24).
  - No se edita a mano: se genera a partir de las participaciones **confirmadas al cerrar la misión** (RF-208, RN-19).
- **RF-810 (Should), protección de datos sensibles.** Documento de identidad y dirección solo los ven el propio rescatista y el administrador de su organización (D-24).
  - Cada consulta del administrador queda registrada.
  - Nunca aparecen en listas ni en respuestas pensadas para listas. Con D-P3, la exportación del propio titular sí los lleva.
- **RF-812 (Should), gestión de los propios datos.** El rescatista puede ver y corregir sus datos y solicitar su eliminación. Al eliminarlos, su historial de participaciones se conserva anonimizado, no se borra (RN-22).
- **RF-813 (Must), administración (la parte de H6).** El administrador puede consultar el registro de accesos a datos sensibles y a certificados.
- **RN-18:** el documento y la dirección de un rescatista solo los ven él mismo y el administrador de la organización.
- **RN-19:** el historial se genera a partir de las participaciones confirmadas al cerrar y no se edita a mano. Un aceptado desmarcado no cuenta (D-27).
- **RN-21:** ningún dato personal sale en listados. La ficha es una consulta individual.
- **RN-22:** eliminar los datos de un rescatista anonimiza su historial, no lo borra.
- **D-35:** en cualquier lista se ve el alias, para todo el mundo. El nombre real solo en la ficha individual. **D-AL1:** las listas del administrador (solicitudes, usuarios y **registro de auditoría**) conservan el nombre.

**Invariantes (doc 03 §7, mecanismo en doc 05 §9):**
- **INV-19:** cada lectura de datos sensibles por un administrador genera un registro de auditoría. *Mecanismo:* `read_rescuer_sensitive(p_profile)` (0008) escribe en `audit_log` en la misma transacción que la lectura. No hay otra vía (`sensitive_own` solo deja al propio). Devuelve `document_type`, `document_enc`, `address_enc` y `key_id`; descifra la API con `SensitiveCipher.decrypt(profileId, 'document' | 'address', buf, keyId)` (`apps/api/src/sensitive/sensitive-cipher.ts:30`), como hace `ProfileService.decrypted` (`apps/api/src/profile/profile.service.ts:190`).
  - Si el perfil es de otra organización o no existe, la función lanza `no_data_found`, y la API responde **404**.
  - Si quien llama no es administrador, lanza `insufficient_privilege`. No debería pasar, porque la ruta es solo de administrador.
- **INV-21:** el historial no se escribe: se calcula a partir de las participaciones con `participated = true` de misiones `closed`. No tiene tabla propia; usa el índice parcial `participations_history_idx (user_id, mission_id) WHERE participated`. Una misión reabierta deja de aparecer hasta que se cierra y se confirma otra vez (el cierre vuelve a fijar `participated`).
- **INV-22:** eliminar los datos de un perfil borra los datos personales y anonimiza las referencias. **Nunca borra participaciones.** *Mecanismo:* `delete_own_rescuer_data()` (0008, se redefine en 0016) hace esto:
  - marca los certificados como borrados y devuelve sus `storage_key`;
  - borra `skills`, `rescuer_contact` y `rescuer_sensitive`;
  - deja el perfil como `status='deleted'` y `full_name='Participante anónimo'`;
  - deja al usuario con `email='eliminado-<id>@invalid.onway'`, `display_name='Participante anónimo'`, `password_hash='!'`, `account_status='disabled'` y `anonymized_at=now()`;
  - desactiva las membresías y borra las sesiones;
  - escribe `personal_data_deleted` en la auditoría, sin los datos borrados.
  - **Con 0016, además:** `alias = NULL` (D-P1) y las participaciones `pending` pasan a `withdrawn` (D-P5).
  - `audit_log` no tiene claves foráneas, a propósito (DB-14): sobrevive a la anonimización.
- **INV-26:** abrir un certificado ajeno deja un registro de auditoría (`certificate_opened`, con `subject_user_id` = dueño). Ya lo hace `CertificateLinks` (`apps/api/src/files/certificate-links.ts:105`). Aquí solo se lee en los dos registros.
- **INV-28 (el registro):** teléfono y correo solo los leen el propio rescatista, el administrador y un coordinador con una participación `pending` o `accepted` de ese rescatista (`contact_select`, 0008). Lo que entra en este hito: el rescatista ve en su registro quién abrió sus certificados, y una apertura de un coordinador sin esa relación no existe (404, sin fila).

**Flujo de borrado (doc 03 §8.10):**
1. El rescatista lo pide desde Mi perfil y confirma.
2. Se borran nombre completo, documento, huella, teléfono, dirección, habilidades y certificados (los archivos se eliminan del almacenamiento).
3. El usuario se desactiva y su correo se anonimiza.
4. Las participaciones se conservan con la referencia anonimizada, incluido `participated`.
5. La eliminación se registra en auditoría, sin guardar lo eliminado.

Las filas que antes enseñaban a esa persona dicen «Participante anónimo» (doc 03 §8.9).

**Operaciones (de `packages/contracts/src/endpoints.ts:337-379`; todas `delivery: 1`):**

| Operación | Ruta | Rol | Entrada | Respuesta | Errores |
|---|---|---|---|---|---|
| `listMyHistory` | `GET /my/history` | rescuer | `page?`, `pageSize?` | 200 `{items: MyHistoryItem[], page, pageSize, total}` | — |
| `listMyAccessLog` | `GET /my/access-log` | rescuer | `page?`, `pageSize?` | 200 `{items: MyAccessLogItem[], page, pageSize, total}` | — |
| `exportMyData` | `GET /my/data-export` | rescuer | — | 200 archivo `application/json` | — |
| `deleteMyData` | `DELETE /my/profile` | rescuer | `{password, confirm: 'ELIMINAR'}` | 204 | `INVALID_CREDENTIALS` |
| `readUserSensitive` | `POST /admin/users/{userId}/sensitive` | admin | ruta `userId` | 200 `SensitiveRead {userId, document\|null, address\|null}` | — (404 si no es de la org) |
| `listUserHistory` | `GET /admin/users/{userId}/history` | admin | `userId`, `page?`, `pageSize?` | 200 `UserHistoryPage` | — |
| `listAuditLog` | `GET /admin/audit-log` | admin | `page?`, `pageSize?`, `userId?`, `action?`, `from?`, `to?`, `onlyAccessToPersonalData?` | 200 `AuditLogPage` (`actor`/`subject`: `NamedPersonRef \| null`) | — |

- **`readUserSensitive`** es `POST` por AC-14: es una lectura que deja huella. Lleva `Cache-Control: no-store`. Si el usuario no tiene perfil de rescatista, o su perfil está `deleted`, responde 404.
- **`deleteMyData`:**
  - comprueba la contraseña con `verifyPassword` (`apps/api/src/identity/password.ts`), como `changePassword` (`auth.service.ts:155`); si falla, `INVALID_CREDENTIALS` y no se borra nada;
  - llama a `delete_own_rescuer_data()` y, con `afterCommit`, borra cada `storage_key` con `FileStorage.delete`;
  - limpia la cookie `onway_session` (`apps/api/src/identity/cookies.ts`).
- **`listMyHistory` y `listUserHistory`:** el administrador solo ve el de un rescatista de su organización; si no lo es, 404. Orden `closed_at DESC`.
- **Formato de error único** `{error:{code,message,requestId,details?}}`, y solo con códigos de `ERROR_HTTP`.

**Esquemas tras T1** (`packages/contracts/src/profile.ts`, `admin.ts`, `common.ts`, `participations.ts`):
- `PersonRef = {id, alias: string|null, anonymized: boolean}`.
- `ParticipationListItem` y `AttendanceCandidate` ganan `anonymized: boolean`.
- `MyHistoryItem = {missionId, missionName, targetLabel: string|null, activatedAt: Timestamp|null, closedAt, team: TeamRef|null}`. `UserHistoryItem = MyHistoryItem`.
- `MyAccessLogItem = {occurredAt, action: 'sensitive_data_read'|'certificate_opened', actor: PersonRef|null, actorRole: 'admin'|'coordinator'|null}`.
- `DataExport`, esquema nuevo que describe el JSON de `exportMyData`. Es un `strictObject` con:
  - `exportedAt`;
  - `account {email, displayName, locale, role, alias}`;
  - `profile {status, fullName, phone, document, address} | null`;
  - `skills[]`, sin el archivo: nombre, tipo, entidad, fechas y `hasCertificate`;
  - `teams: TeamRef[]`;
  - `participations[]`, con misión, estado, origen, fechas y `participated`;
  - `history: MyHistoryItem[]`;
  - `accessLog: MyAccessLogItem[]`.
  - La respuesta sigue siendo un archivo; el esquema sirve para la prueba de contrato y para la API.

**Seguridad por filas que ya existe (0008):**
- `audit_select`: el administrador lee todo lo de su organización, y cualquiera las filas de las que es sujeto.
- `audit_insert`: el actor es quien tiene la sesión. `audit_log` no admite `UPDATE`, `DELETE` ni `TRUNCATE`.
- `users_select`: el personal lee los usuarios de su organización.
- `memberships_select`: el personal lee todas las membresías; el rescatista, solo la suya.
- `part_select`: el personal lee todas las participaciones; el rescatista, solo las suyas.

## 3. Qué cambia, por carpeta

- **`packages/contracts`:**
  - los esquemas de §2;
  - las notas de las 7 operaciones en `endpoints.ts` (D-P1 a D-P8);
  - pruebas en `behavior.test.ts`: el `DataExport` estricto, `MyAccessLogItem` sin `actorDisplayName`, `PersonRef` con `anonymized`, y ninguna lista (`MyHistoryItem`, `AuditLogItem`) con `document`, `address`, `phone` ni `email`;
  - se regeneran `openapi.json` y el doc 06.
- **`db/`:** migración `0016_privacy.sql` con:
  - `CREATE OR REPLACE FUNCTION delete_own_rescuer_data()`, con `alias = NULL` y `pending → withdrawn`;
  - `list_my_access_log(p_limit int, p_offset int)`, `SECURITY DEFINER`, que devuelve `occurred_at`, `action`, `actor_user_id`, `actor_alias`, `actor_role` y `total`, con `REVOKE` de `PUBLIC` y `GRANT` a `onway_app`;
  - la entrada en `meta/_journal.json`;
  - el ajuste de `db/tests/run_tests.sql` y `seed_and_tests.sql` si cuentan migraciones o funciones.
- **`apps/api`:**
  - `src/profile/privacy.controller.ts` y `privacy.service.ts`, nuevos: `listMyHistory`, `listMyAccessLog`, `exportMyData` y `deleteMyData`;
  - una consulta de historial compartida, `src/profile/history-query.ts`, que usan el rescatista y el administrador;
  - `src/admin/users.controller.ts` y `users.service.ts`: `readUserSensitive` y `listUserHistory`;
  - `src/admin/audit-log.service.ts` (nuevo) y `admin.controller.ts`: `listAuditLog`;
  - la marca `anonymized` en los productores de `PersonRef`: `missions/mission-reads.ts`, `missions/my-missions.service.ts`, `routes/route-reads.ts`, `teams/teams.service.ts`, `teams/rescuers.service.ts` e `identity/organization.service.ts`; y en la bandeja y los candidatos, `participations/participation-reads.service.ts`;
  - el recuento de montadas en `test/api/app.test.ts`.
- **`apps/web`:**
  - `src/components/person-label.ts` (nuevo): el texto de una persona en cualquier lista, que es el alias, «Sin alias» o «Participante anónimo». Sustituye los `alias ?? t('common.noAlias')` de las vistas que lista §5 y el `aliasText` de `participations/volunteer-card.tsx`;
  - en Mi perfil (`pages/profile-page.tsx`), las secciones nuevas `profile/history-section.tsx` y `profile/privacy-section.tsx`: quién accedió, descargar y eliminar;
  - en la ficha de usuario (`admin/user-page.tsx`), «Ver datos sensibles» con diálogo y el historial;
  - en Administración (`pages/admin-page.tsx`), `admin/audit-log-section.tsx`;
  - las consultas, en `profile/queries.ts` y `admin/queries.ts`.
- **`packages/i18n`:** las claves es y fr de las secciones nuevas, `common.anonymous` y la unificación de «Sin alias» en `common.noAlias` (desaparece `volunteers.list.noAlias`).
- **`data/seed`:** en `demo.json`, la misión cerrada «Maladeta» lleva a `rescatista1` como participante confirmado y a otro aceptado desmarcado. `apps/api/src/seed/seed.ts` inserta las participaciones antes de cerrarla, con `participated` y `attendance_confirmed_at` coherentes (INV-27). Una pila donde la misión ya está cerrada se deja como está (INV-11).
- **`infra/`:** `scripts/smoke.sh` añade estas comprobaciones, sin borrar nada:
  - `listMyHistory` de `rescatista1`, con «Maladeta»;
  - `listMyAccessLog` con `200`;
  - `readUserSensitive` del administrador sobre `rescatista1`, que da `200` y deja una línea en `listAuditLog?onlyAccessToPersonalData=true`;
  - `403` del coordinador en `listAuditLog` y en `readUserSensitive`.
  
  `compose.yml`, solo si nombra la última migración.

## 4. Puertos implicados

- `FileStorage`, para el borrado de los certificados tras el commit (D-P6).
- `Clock`, para `exportedAt`.

Ningún otro.

## 5. Riesgos

- **Anonimizado en todas las listas.** `PersonRef` tiene muchos productores. Donde la persona es por construcción personal (responsable de misión, autores de rutas, selector de coordinadores), `anonymized` es `false` sin consulta, con un comentario: solo un rescatista borra sus datos, y una cuenta anonimizada no vuelve a tener rol. Donde puede ser un rescatista (actor del historial de la misión, miembros, bandeja, candidatos), sale de `u.anonymized_at IS NOT NULL`.
- **Vistas web con «Sin alias»** (de `grep -rn noAlias apps/web/src`): `missions-page.tsx`, `home-page.tsx`, `mission-detail-page.tsx`, `create-mission-page.tsx`, `route-detail-page.tsx`, `missions/mission-history.tsx`, `missions/mission-edit-form.tsx`, `teams/team-page.tsx`, `teams/add-members-dialog.tsx`, `participations/add-participants-dialog.tsx`, `participations/volunteer-card.tsx` y `admin/user-dialogs.tsx`.
- **E2E irreversible.** Borrar los datos no tiene vuelta atrás y la auditoría es de solo añadir. La demostración crea su propio rescatista (`createApprovedRescuer` en `apps/web/e2e/support/stack.ts`) y su misión «E2E …», nunca una cuenta de la semilla. Se anota en `apps/web/e2e/README.md`.
- **Semilla sobre una pila existente.** «Maladeta» ya está cerrada en las pilas que existen, y el disparador de INV-11 impide añadirle participaciones. Solo una base nueva (`down -v`) trae el historial de `rescatista1`. El smoke lo comprueba solo si la misión tiene participaciones, o el README lo dice.
- **Exportación con datos descifrados (D-P3).** Es la única respuesta, además de `getMySensitive` y `readUserSensitive`, que lleva documento y dirección. La prueba de API comprueba `no-store` y que el registro de la aplicación no los escribe.
- **Orden de los registros.** Con varias filas en el mismo instante, el desempate es por `id DESC`; sin él, la paginación no es estable.

## 6. Verificación

- **Pruebas por INV, contra base real:**
  - INV-19, INV-22 y la función del registro (D-P8): `apps/api/test/db/privacy-policy.test.ts` (`test:db`), con SQL directo como `onway_app`;
  - INV-19, INV-21, INV-22, INV-26 e INV-28 (registro) por la API: `apps/api/test/api/privacy.test.ts` y `admin-audit.test.ts` (`test:api`).
- **Demostración como E2E:** `apps/web/e2e/h6-privacidad-demo.spec.ts`, en escritorio y a 375 px; la pasada de 375 px, solo con teclado y en francés.
- **Rápida por tarea:** `pnpm check [paquete…]`, más la prueba del INV que toque.
- **Completa al cerrar** (la ejecuta el `reviewer`):
  - `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm build` y `pnpm test`;
  - `pnpm --filter @onway/api test:db`, `pnpm --filter @onway/api test:api` y `db/tests/run-postgis.sh`;
  - el E2E entero con `CI=1` en la pila `onway-e2e`, en el puerto 18080: `COMPOSE_FILE=compose.yml:infra/compose.e2e.yml COMPOSE_PROJECT_NAME=onway-e2e ONWAY_HTTP_PORT=18080 docker compose up --build --wait -d` y, con las mismas variables más `E2E_BASE_URL=http://localhost:18080 CI=1`, `pnpm --filter @onway/web e2e`.
- **Revisores:** `reviewer`, `reviewer-db` (por `db/`, las consultas y la semilla), `reviewer-security` (por los datos personales y la auditoría) y `reviewer-ui` (por `apps/web` y `i18n`).

## 7. Documentos que habrá que actualizar

- **En T1:**
  - doc 01: RF-810, la aclaración de D-P3, y su registro;
  - doc 03: §8.9 (D-P4) y §8.10 (D-P1 y D-P5), con su registro;
  - doc 05: la fila INV-22 de §9 (alias y ofertas) y `list_my_access_log`, con su registro;
  - doc 06: se regenera, y en §10 `deleteMyData` pasa de «el worker» a `afterCommit` (D-P6), con su registro.
- **En T10:**
  - doc 02: §3.9 y §3.10, «Tal como se construyó (`H6-privacidad`)»;
  - doc 07: «Tal como se construyó» de H6 y las 97 montadas;
  - `docs/estado.md`, `docs/historial.md`, `apps/web/e2e/README.md`, `data/seed/README.md` y `CLAUDE.md` (la línea del smoke).
