# OnWay — Documento 05: Modelo de datos

Versión: 1.7 (borrador) · Fecha: 2026-12-08 · Depende de: documentos 01 (v1.5), 02 (v1.3), 03 (v0.9) y 04 (v1.4)

Este documento traduce el modelo de dominio (documento 03) a una base de datos PostgreSQL 16 con PostGIS: tablas, tipos, claves, restricciones, índices, seguridad por filas y plan de migraciones. **El esquema está escrito como SQL ejecutable** (carpeta `db/` del proyecto) y se ha probado en PostgreSQL 16 con PostGIS real (imagen `postgis/postgis:16-3.4`) con 118 comprobaciones de invariantes y permisos. Las migraciones aplican en base vacía y las consultas espaciales de la sección 8.2 con datos reales siguen **por verificar** (sección 12).

Los elementos marcados *(propuesto)* los he decidido yo para poder avanzar y están pendientes de confirmar.

---

## 1. Qué contiene este documento y qué no

| Contenido | Dónde |
|---|---|
| Decisiones de diseño de la base de datos | Sección 2 |
| Diagramas entidad-relación | Sección 3 |
| Catálogo de tablas | Sección 4 |
| Cómo se hace cumplir cada invariante del documento 03 | Sección 5 |
| Seguridad por filas, roles y funciones | Sección 6 |
| Cifrado de datos sensibles | Sección 7 |
| Índices y consultas clave | Sección 8 |
| Plan de migraciones y datos de ejemplo | Secciones 9 y 10 |
| Pruebas de la base de datos | Sección 11 |
| Qué no está verificado | Sección 12 |

Los archivos SQL son la **fuente de verdad** del esquema:

| Archivo | Contenido |
|---|---|
| `db/migrations/0001_extensions_roles.sql` | Extensiones, roles y funciones de contexto |
| `db/migrations/0002_identity.sql` | Organizaciones, usuarios, sesiones, membresías, solicitudes de alta |
| `db/migrations/0003_profiles_files_teams.sql` | Archivos privados, perfiles (tres tablas), cursos y habilidades, equipos |
| `db/migrations/0004_missions.sql` | Misiones, puntos, asignación de equipos, participación |
| `db/migrations/0005_routes.sql` | Trabajos de cálculo, rutas, versiones, tramos, rutas en misión, zonas a evitar |
| `db/migrations/0006_audit_cache.sql` | Auditoría y caché meteorológica |
| `db/migrations/0007_invariants.sql` | Disparadores que hacen cumplir las invariantes que no caben en una restricción |
| `db/migrations/0008_rls_grants.sql` | Funciones de identidad, concesiones y políticas de seguridad por filas |
| `db/tests/seed_and_tests.sql`, `db/tests/run_tests.sql`, `db/tests/run.sh`, `db/tests/stub.py` | Pruebas de la base de datos (sección 11) |

## 2. Decisiones de diseño

| ID | Decisión | Motivo |
|---|---|---|
| DB-01 | **SQL escrito a mano como fuente de verdad** (migraciones numeradas). Drizzle se usa para consultas tipadas y se mantiene su esquema en TypeScript (`apps/api/src/db/schema.ts`); las migraciones **no se generan**: son estos SQL, y el migrador de Drizzle (`migrate()`) los aplica en orden con su diario `db/migrations/meta/_journal.json` (sin `drizzle-kit`) | Drizzle no expresa bien RLS, disparadores, columnas generadas ni geometría. Lo importante (seguridad, invariantes) no debe depender de lo que un generador sepa describir |
| DB-02 | **Identificadores `uuid`** generados por la base (`gen_random_uuid()`) | No se pueden adivinar ni contar. Sirven igual en la futura app móvil |
| DB-03 | **Fechas `timestamptz`** siempre. Las unidades son metros (`_m`) y porcentajes (`_pct`), y se llaman así en el nombre de la columna (INV-17) | Sin ambigüedad de zona horaria ni de unidades |
| DB-04 | **Enumerados nativos de PostgreSQL** para estados y tipos | Valores validados por la base. Añadir un valor es una migración trivial |
| DB-05 | **Claves foráneas compuestas con `organization_id`.** Cada tabla padre tiene `UNIQUE (id, organization_id)` y la hija la referencia con ambas columnas | La base de datos impide por construcción enlazar entidades de dos organizaciones (documento 03, sección 10), sin depender de que el código lo recuerde |
| DB-06 | **Geometría en SRID 4326 con altitud** (`PointZ`, `LineStringZ`). Además, una columna `geography` generada, en 2D, para medir distancias en metros | `ST_DWithin` y `ST_Distance` en metros necesitan `geography`; la altitud se conserva en `geometry` |
| DB-07 | **Versiones de ruta inmutables por disparador**, no solo por convención | INV-04 es la garantía de seguridad más importante del producto |
| DB-08 | **Usuarios globales, sin `organization_id`.** El correo es único en toda la plataforma. Todo lo que depende de la organización cuelga de la membresía | El inicio de sesión ocurre antes de conocer la organización. Mantiene abierta la opción de varias membresías |
| DB-09 | **El perfil del rescatista se divide en tres tablas** (`rescuer_profiles`, `rescuer_contact`, `rescuer_sensitive`) con visibilidad distinta cada una | La seguridad por filas protege filas, no columnas. Separar por tabla hace que la propia base de datos haga cumplir INV-18 e INV-28 |
| DB-10 | **Roles de base de datos sin privilegios especiales:** `onway_owner` (migraciones), `onway_app` (API y worker) y `onway_platform` (alta de organizaciones). Ni `onway_app` ni `onway_platform` son superusuario ni `BYPASSRLS` | Si la aplicación fuera propietaria o superusuaria, RLS no se aplicaría (documento 04, sección 6.2) |
| DB-11 | **Seguridad por filas con políticas restrictivas de organización más políticas permisivas por rol** | Una política restrictiva se aplica siempre y no puede relajarse añadiendo otras permisivas |
| DB-12 | **Funciones `SECURITY DEFINER` para lo que RLS no puede expresar:** inicio de sesión, registro, aprobación de cuentas, lectura auditada de datos sensibles y eliminación de datos propios | Operaciones que cruzan varias tablas con reglas propias, o que ocurren antes de tener sesión. Cada una comprueba el rol y la organización dentro |
| DB-13 | **La aplicación no puede cambiar `account_status`, `email` ni `is_platform_admin`** de un usuario directamente (permisos por columna) | Evita que alguien se apruebe a sí mismo (INV-25, INV-29) aunque encuentre una vulnerabilidad en la API |
| DB-14 | **Auditoría de solo añadir y sin claves foráneas** | Debe sobrevivir a la anonimización y al archivado (INV-22) |
| DB-15 | **Sin borrado lógico general.** Se usa el estado (`archived`, `disabled`, `deleted`) donde el dominio lo pide; lo demás se borra de verdad | Menos columnas y consultas que recordar. El rastro está en la auditoría |

## 3. Diagramas entidad-relación

Se muestran solo claves y columnas relevantes. El detalle está en el SQL.

### 3.1 Identidad, perfiles y equipos

```mermaid
erDiagram
    organizations ||--o{ memberships : tiene
    users ||--o| memberships : "pertenece (v1: una)"
    organizations ||--o{ signup_requests : recibe
    users ||--o| signup_requests : solicita
    users ||--o{ sessions : abre
    users ||--o| rescuer_profiles : "tiene (si es rescatista)"
    rescuer_profiles ||--o| rescuer_contact : "teléfono"
    rescuer_profiles ||--o| rescuer_sensitive : "documento y dirección"
    rescuer_profiles ||--o{ skills : declara
    skills }o--o| files : "certificado"
    organizations ||--o{ teams : tiene
    teams ||--o{ team_members : incluye
    users ||--o{ team_members : pertenece

    organizations {
        uuid id PK
        text name
        char country
        text invite_code UK
        int validation_max_age_days "N de RF-519, por defecto 90"
    }
    users {
        uuid id PK
        citext email UK
        text password_hash
        text display_name
        enum account_status
        bool is_platform_admin
        timestamptz anonymized_at
    }
    memberships {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        enum role
        enum status
        text alias
    }
    signup_requests {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        enum status
        enum granted_role
        uuid decided_by
    }
    rescuer_profiles {
        uuid id PK
        uuid organization_id FK
        uuid user_id FK
        text full_name
        enum status
    }
    rescuer_contact {
        uuid profile_id PK
        text phone
    }
    rescuer_sensitive {
        uuid profile_id PK
        enum document_type
        bytea document_enc
        bytea document_hash
        bytea address_enc
        smallint key_id
    }
    skills {
        uuid id PK
        uuid profile_id FK
        text name
        enum kind
        uuid certificate_file_id FK
    }
    files {
        uuid id PK
        uuid organization_id FK
        uuid owner_user_id FK
        enum purpose
        text storage_key UK
        bytea sha256
    }
    teams {
        uuid id PK
        uuid organization_id FK
        text name
        text locality
        text code
        enum status
    }
    team_members {
        uuid team_id PK
        uuid user_id PK
    }
```

### 3.2 Misiones y participación

```mermaid
erDiagram
    organizations ||--o{ missions : posee
    memberships ||--o{ missions : "coordina"
    missions ||--o{ mission_points : contiene
    missions ||--o{ mission_team_assignments : asigna
    teams ||--o{ mission_team_assignments : "es asignado"
    missions ||--o{ participations : recibe
    memberships ||--o{ participations : tiene
    teams |o--o{ participations : "entró por"
    missions ||--o{ avoid_zones : "puede tener"
    missions ||--o{ mission_routes : usa

    missions {
        uuid id PK
        uuid organization_id FK
        text name
        uuid coordinator_id FK
        enum status
        geometry target "PointZ 4326"
        enum target_source
        timestamptz activated_at
        timestamptz closed_at
    }
    mission_points {
        uuid id PK
        uuid mission_id FK
        enum kind "origin, waypoint, rendezvous"
        text name
        geometry geom "PointZ 4326"
    }
    mission_team_assignments {
        uuid mission_id PK
        uuid team_id PK
    }
    participations {
        uuid id PK
        uuid mission_id FK
        uuid user_id FK
        enum status
        enum origin
        uuid via_team_id FK
        timestamptz offered_at
        bool participated "NULL hasta cerrar"
        uuid attendance_confirmed_by
        timestamptz attendance_confirmed_at
    }
    avoid_zones {
        uuid id PK
        uuid mission_id FK
        geometry geom "Polygon 4326"
        text reason
    }
```

### 3.3 Rutas

```mermaid
erDiagram
    organizations ||--o{ routes : posee
    routes ||--|{ route_versions : "tiene versiones"
    routes }o--o| routes : "deriva de"
    routes ||--o| route_versions : "última / última validada"
    route_versions ||--o{ route_segments : "se compone de"
    calculation_jobs ||--o{ route_versions : produce
    files |o--o{ route_versions : "GPX original"
    routes ||--o{ mission_routes : "es usada"
    route_versions ||--o{ mission_routes : "es fijada"
    mission_points |o--o{ mission_routes : "origen de"
    teams |o--o{ mission_routes : sigue

    routes {
        uuid id PK
        uuid organization_id FK
        text name
        enum status
        uuid derived_from_route_id FK
        uuid derived_from_version_id FK
        uuid latest_version_id FK
        uuid latest_validated_version_id FK
    }
    route_versions {
        uuid id PK
        uuid route_id FK
        int version_number
        enum status "draft, validated"
        geometry geom "LineStringZ 4326"
        geography geog "generada, 2D"
        numeric distance_m
        numeric ascent_m
        numeric descent_m
        numeric max_slope_pct
        enum provenance
        bool manually_modified
        uuid validated_by
        timestamptz validated_at
    }
    route_segments {
        uuid id PK
        uuid version_id FK
        int position
        geometry geom "LineStringZ 4326"
        enum road_type
        numeric distance_m
    }
    mission_routes {
        uuid id PK
        uuid mission_id FK
        uuid route_id FK
        uuid pinned_version_id FK
        uuid origin_point_id FK
        uuid team_id FK
        enum status "added, unavailable"
    }
    calculation_jobs {
        uuid id PK
        uuid organization_id FK
        enum kind "generate, adapt"
        jsonb params
        enum status
        smallint progress
        text error_code
        jsonb result "routeIds o candidato de adaptación"
    }
```

### 3.4 Transversales

`audit_log` (registro de solo añadir, sin claves foráneas), `forecast_cache` (caché meteorológica por celda de ~1 km, sin organización) y `sessions` (sesiones por hash, sin organización).

### 3.5 Diferencias respecto al documento 03

El documento 03 es conceptual. Al bajarlo a tablas hubo que tomar estas decisiones. **La del perfil en tres tablas está confirmada y el documento 03 (v0.4) ya la recoge**; las demás son detalles de implementación que el 03 no necesita:

| Documento 03 | Base de datos | Motivo |
|---|---|---|
| Perfil de rescatista, una entidad | **Tres tablas:** perfil, contacto y sensibles | DB-09 |
| Correo de contacto | No existe columna: es `users.email` | INV-31 |
| Sin entidad de sesión | Tabla `sessions` con el hash del identificador | Cookies de sesión (documento 04) |
| Usuario con estado | Además `is_platform_admin`, `failed_logins`, `locked_until`, `anonymized_at` | Superadministrador (Q-01), bloqueo por intentos (RF-101), INV-22 |
| Participación | Además `via_team_id` | Mostrar con qué equipo participó en el historial |
| Archivo privado, propietario = perfil | `owner_user_id` | Más simple. Equivale al perfil, que es uno por usuario |
| Pronóstico en caché | Clave por proveedor, celda de latitud y longitud (0,01°) y banda de altitud (100 m) | Es el redondeo que fija la regla (RF-704) |

## 4. Catálogo de tablas

| Tabla | Módulo | Qué guarda | Filas esperadas (demo) | RLS |
|---|---|---|---|---|
| `organizations` | Identidad | Organizaciones y su código de invitación | 1–3 | Sí |
| `users` | Identidad | Cuentas de acceso, globales | decenas | Sí |
| `sessions` | Identidad | Sesiones activas (hash) | decenas | No |
| `memberships` | Identidad | Rol de un usuario en una organización | decenas | Sí |
| `signup_requests` | Identidad | Solicitudes de alta | decenas | Sí |
| `files` | Archivos | Certificados y GPX importados | decenas | Sí |
| `rescuer_profiles` | Perfiles | Nombre y estado del perfil | decenas | Sí |
| `rescuer_contact` | Perfiles | Teléfono | decenas | Sí |
| `rescuer_sensitive` | Perfiles | Documento y dirección, cifrados | decenas | Sí |
| `skills` | Perfiles | Cursos y habilidades, con certificado opcional | cientos | Sí |
| `teams`, `team_members` | Equipos | Equipos con localidad y sus miembros | decenas | Sí |
| `missions` | Misiones | Misiones y su objetivo | decenas | Sí |
| `mission_points` | Misiones | Orígenes, intermedios y puntos de reunión | cientos | Sí |
| `mission_team_assignments` | Misiones | Equipos asignados | decenas | Sí |
| `participations` | Participación | Voluntarios y participantes, con asistencia confirmada | cientos | Sí |
| `calculation_jobs` | Planificación | Trabajos de cálculo (H3: `generate`; `pending → running → completed/failed`, con `progress` y el código del fallo; la columna `queue_job_id` no se rellena en H3) | cientos | Sí |
| `routes` | Biblioteca | Identidad estable de cada ruta | decenas a miles | Sí |
| `route_versions` | Biblioteca | Versiones inmutables con geometría y métricas | decenas a miles | Sí |
| `route_segments` | Biblioteca | Tramos de cada versión | miles | Sí |
| `mission_routes` | Misiones | Rutas añadidas a una misión, con versión fijada | cientos | Sí |
| `avoid_zones` | Planificación | Zonas a evitar (H3: de la organización, con `mission_id` opcional; polígonos de hasta 200 vértices sin cortarse a sí mismos) | pocas | Sí |
| `audit_log` | Auditoría | Registro de solo añadir | miles | Sí |
| `forecast_cache` | Información ambiental | Caché de pronóstico | cientos | No |
| `password_resets` | Identidad | Tokens de recuperación de contraseña (solo hash, un uso, caducan). Sin permisos para `onway_app`: se usa por funciones | decenas | Activada, sin políticas |

Volumen total pequeño: la base cabe holgadamente en la memoria asignada (documento 04). La tabla que más crecerá es `route_versions`, por la geometría. Con 10.000 rutas de unos 2.000 puntos cada una serían del orden de cientos de MB, dentro del presupuesto.

## 5. Invariantes: cómo se hace cumplir cada una

Las 32 invariantes del documento 03, sección 7. "Restricción" es una restricción declarada (clave, `CHECK`, clave foránea). "Disparador" está en `0007`. "RLS" está en `0008`. "Aplicación" significa que no se puede expresar en la base de datos y se cubre en el código y con una prueba automática.

| Inv. | Mecanismo | Dónde / cómo |
|---|---|---|
| INV-01 | **RLS + claves compuestas** | Política restrictiva `org_isolation` en 20 tablas. Claves foráneas compuestas (DB-05) |
| INV-02 | Restricción | `missions.coordinator_id NOT NULL`, `target NOT NULL`, clave foránea a la membresía |
| INV-03 | Disparador | `missions_guard` (reemplazada en la 0011): el responsable es un miembro activo con rol `coordinator`; un administrador no puede serlo (Q-14 = no) |
| INV-04 | Disparador | `route_versions_guard`: solo se permite Borrador → Validada; una validada no se edita, y solo se borra si su ruta está archivada y no figura en ninguna misión (migración 0013, issue #17). `route_segments_immutable` |
| INV-05 | RLS | `versions_rescuer`, `mroutes_rescuer` con `version_is_validated()` |
| INV-06 | Restricción | Clave foránea compuesta `(pinned_version_id, route_id)` → `route_versions (id, route_id)` |
| INV-07 | Disparador | `routes_archive_guard`. Además, `mission_routes.route_id` (sin cascada) impide borrar una ruta que figure en cualquier misión, también cerrada |
| INV-08 | RLS | `missions_select`: el rescatista solo ve `active` y `closed` |
| INV-09 | RLS + disparador | `part_offer`, `part_withdraw`; `participations_guard` exige misión activa y rescatista |
| INV-10 | RLS | El rescatista no puede dejar una participación en `accepted`; solo `pending` o `withdrawn` |
| INV-11 | Disparador | `assert_mission_open` en cuatro tablas hijas. `missions_guard` bloquea editar una misión cerrada |
| INV-12 | Restricción | `UNIQUE (mission_id, user_id)` |
| INV-13 | Restricción | `UNIQUE (mission_id, route_id)` |
| INV-14 | Aplicación | Generar desde una misión exige objetivo y un origen. Es una regla de la petición, no del dato |
| INV-15 | Aplicación + restricción | La versión nace `draft` por defecto; las métricas las calcula el servidor al importar |
| INV-16 | Aplicación | Cada servicio escribe en `audit_log` en la misma transacción. Prueba: cada operación de escritura deja una fila |
| INV-17 | Convención | Columnas con sufijo `_m` y `_pct`, tipos `numeric` |
| INV-18 | **Estructura + RLS** | `rescuer_sensitive` solo es legible por el propio usuario. El administrador usa `read_rescuer_sensitive()`. El coordinador no tiene vía |
| INV-19 | Función | `read_rescuer_sensitive()` escribe en `audit_log` en la misma transacción que la lectura. No hay otra vía |
| INV-20 | Disparador | `participations_guard`: una oferta pendiente exige perfil `complete` |
| INV-21 | Consulta + índice | Historial = participaciones con `participated` de misiones `closed`. Sin tabla propia. Índice parcial `participations_history_idx` |
| INV-22 | Función | `delete_own_rescuer_data()` borra datos, anonimiza al usuario y conserva participaciones y auditoría. Desde 0016 también quita el alias de sus membresías (D-P1) y pasa sus ofertas `pending` a `withdrawn` (D-P5) |
| INV-23 | Restricción | `teams.locality NOT NULL CHECK (...)`, nombre único (`teams_org_name_uq`) y `teams.code NOT NULL CHECK (code ~ '^[A-Z0-9]{3}$')` con `UNIQUE (organization_id, code)` (0015) |
| INV-24 | Restricción | `UNIQUE (organization_id, document_hash)` |
| INV-25 | Restricción + función | `users.account_status` solo cambia por funciones (DB-13). Una cuenta sin membresía no pasa ninguna política |
| INV-26 | Aplicación + auditoría | La apertura de un certificado ajeno la registra el servicio al firmar el enlace. La base solo garantiza que el archivo sea del propio rescatista (`skills_guard`). Dos límites conocidos (`test:db`, `H5-habilidades`): `skills_guard` no mira `deleted_at` del archivo y `files_insert` pide dueño y finalidad pero no el rol; ambos los comprueba el servicio |
| INV-27 | Restricción + disparador | `CHECK (participated IS NULL OR status = 'accepted')`; `participations_guard` lo limpia al dejar de estar aceptado |
| INV-28 | **Estructura + RLS** | `contact_select`: propio, administrador o coordinador con participación pendiente o aceptada |
| INV-29 | RLS + función | Solo `admin_decide_signup()` crea membresías; solo el administrador puede cambiar un rol (`memberships_admin`) |
| INV-30 | Estructura | `forecast_cache` no tiene columna de usuario ni de organización |
| INV-31 | Estructura | No existe una columna de correo de contacto |
| INV-32 | Estructura + RLS | Tres tablas (`rescuer_profiles`, `rescuer_contact`, `rescuer_sensitive`), cada una con sus propias políticas |

**Pendientes de reforzar con prueba de aplicación:** INV-14, INV-15, INV-16, INV-26. Son reglas sobre procesos, no sobre datos.

## 6. Seguridad por filas, roles y funciones

### 6.1 Contexto de cada transacción

La API y el worker abren cada transacción fijando tres variables locales (`set_config(..., true)`), a partir de la sesión autenticada o del trabajo en cola:

```sql
SELECT set_config('app.org_id',  '<uuid de la organización>',          true);
SELECT set_config('app.user_id', '<uuid del usuario>',                 true);
SELECT set_config('app.role',    'coordinator' /* o rescuer o admin */, true);
```

Si faltan, las políticas no dejan ver nada (la prueba "sin contexto no se ve ninguna misión" lo comprueba). En NestJS, esto se hace en un único punto: el proveedor de la conexión por petición, que abre la transacción, fija el contexto y la cierra al terminar. **Ninguna consulta de negocio se ejecuta fuera de ese envoltorio.**

### 6.2 Roles de base de datos

| Rol | Uso | Privilegios |
|---|---|---|
| `onway_owner` | Migraciones, datos de ejemplo. Propietario del esquema | Todos. No lo usa la aplicación. Las funciones `SECURITY DEFINER` pertenecen a este rol |
| `onway_app` | API y worker | `SELECT/INSERT/UPDATE/DELETE` sujeto a RLS. No puede cambiar ni borrar la auditoría. En `users` solo puede actualizar `display_name`, `locale` y `password_hash`. No inserta en `signup_requests` ni en `users` |
| `onway_platform` | Alta de organizaciones y de su primer administrador | Solo `organizations`, `users`, `memberships`. **No ve perfiles, contacto, datos sensibles ni archivos** (documento 03, sección 10) |

### 6.3 Matriz de visibilidad

Además del filtro de organización, que se aplica siempre. C = lectura, E = escritura. El rescatista ve solo lo suyo o lo que corresponde a misiones que puede ver.

| Tabla | Administrador | Coordinador | Rescatista |
|---|---|---|---|
| `organizations` | C, E | C | C |
| `users` | C (miembros y solicitudes) | C (miembros) | C (la suya) |
| `memberships` | C, E (solo `role`; `alias` y `status` por funciones) | C | C (la suya) |
| `signup_requests` | C | — | — |
| `rescuer_profiles` | C | C | C, E (la suya) |
| `rescuer_contact` | C | C (solo con participación pendiente o aceptada) | C, E (la suya) |
| `rescuer_sensitive` | **nada directo** (función auditada) | — | C, E (la suya) |
| `skills` | C | C | C, E (las suyas) |
| `files` | C | C, E (los GPX/KML de importación de rutas, migración 0012) | C, E (los suyos) |
| `teams` | C, E | C, E | C (todos los de su organización, D-34; migración 0015) |
| `team_members` | C, E | C, E | C (los suyos) |
| `missions` | C | C, E | C (solo activas y cerradas) |
| `mission_points` | C | C, E | C (de misiones visibles) |
| `mission_team_assignments` | C | C, E | — |
| `participations` | C | C, E | C (las suyas); crear oferta; retirarla |
| `routes`, `route_versions`, `route_segments` | C | C, E | C (solo las fijadas y validadas de misiones visibles) |
| `mission_routes` | C | C, E | C (versión fijada validada, misión visible) |
| `calculation_jobs` | C, E | C, E | — |
| `avoid_zones` | C | C, E | — |
| `audit_log` | C (toda la organización) | C (solo las filas `entity_type = 'mission'`, migración 0010) | C (los accesos a sus datos) |

`audit_log` y el coordinador (H1, P3): `audit_select` (0008) no le deja leer la auditoría, pero `listMissionHistory` es del personal. La migración 0010 añade `audit_mission_staff`, una política permisiva de solo lectura (`FOR SELECT TO onway_app USING (app_is_staff() AND entity_type = 'mission')`): el coordinador lee el historial de las misiones de su organización y nada más (ni accesos a datos sensibles, ni certificados, ni cambios de cuenta). El filtro de organización sigue encima. No cambia lo que ve el rescatista ni el administrador.

**Q-14 = no (resuelta el 2026-10-31, migración 0011).** El administrador **lee** misiones y rutas, pero no las escribe: lo decide el servidor (`MISSION_WRITERS = ['coordinator']` en el contrato) y, en profundidad, también la base de datos, de modo que un fallo del servidor no baste para que el administrador escriba. Hasta la 0010 las políticas de estas tablas eran `FOR ALL USING (app_is_staff())` y `app_is_staff()` agrupa a coordinador y administrador. La 0011 añade `app_is_coordinator()` (el rol de la sesión es `coordinator`) y, en `missions`, `mission_points`, `mission_team_assignments`, `participations`, `mission_routes`, `routes`, `route_versions`, `route_segments` y `avoid_zones`, sustituye la política `FOR ALL` por una de lectura para `app_is_staff()` (donde ya había otra de lectura, como `missions_select`, `points_select` o `part_select`, se conserva) y tres de escritura (`INSERT`, `UPDATE`, `DELETE`) para `app_is_coordinator()`, de nombre `<prefijo>_coordinator_insert|update|delete`. No cambian: la restrictiva `org_isolation`; las lecturas del rescatista; su oferta y retirada (`part_offer`, `part_withdraw`); `teams` y `team_members` (el administrador sigue gestionando equipos, Q-12); `calculation_jobs`; `files`; `audit_log` (el administrador sigue leyendo el historial de las misiones por `audit_select`, y el coordinador por `audit_mission_staff`); `users`, `memberships` y el resto. INV-03 también cambia: `missions_guard` acepta como responsable solo a un miembro activo con rol `coordinator`.

### 6.4 Funciones `SECURITY DEFINER`

| Función | Hace | Comprueba |
|---|---|---|
| `auth_find_user(email)` | Busca la cuenta para el inicio de sesión (antes de conocer la organización) | — |
| `auth_record_attempt(user, éxito)` | Cuenta intentos fallidos, bloquea y registra el último acceso | — |
| `auth_register(email, hash, nombre, código, idioma)` | Crea usuario pendiente y su solicitud | Código válido y correo nuevo. Error genérico si no (RF-104) |
| `admin_decide_signup(user, aprobar, rol)` | Aprueba o rechaza, crea la membresía y el perfil incompleto, audita | Rol `admin`, misma organización, solicitud pendiente |
| `admin_set_account_status(user, estado)` | Activa o desactiva una cuenta y su membresía, cierra sesiones, audita | Rol `admin`, misma organización |
| `admin_reassign_missions(de, a)` | Pasa al coordinador `a` las misiones no cerradas de `de`, con una línea `mission_updated` por misión; devuelve sus ids. `a` debe ser un coordinador activo de la organización y distinto de `de` (0014) | Rol `admin`, misma organización |
| `set_member_alias(persona, base, código)` | Fija el alias de la membresía: el primero libre entre `base`, `base2`… y, si llega código, `base CÓDIGO`; con alias sin código, añade ` CÓDIGO`; en cualquier otro caso no cambia nada (fijo). Devuelve el alias (0015) | La propia persona o el personal, de la misma organización |
| `list_my_access_log(límite, desplazamiento)` | Quién leyó mis datos sensibles o abrió mis certificados: fecha, acción, alias y rol del actor y el total. Solo las filas de `audit_log` cuyo sujeto es quien llama (D-P8, 0016) | Cualquiera, sobre sí mismo |
| `mission_coordinator_alias(misión)` | Alias del responsable de la misión, para que lo lea el rescatista (D-E3). `NULL` si la misión no es de la organización o quien llama no puede verla (0015) | Personal, o rescatista con la misión activa o cerrada |
| `read_rescuer_sensitive(perfil)` | Devuelve documento y dirección cifrados y **audita en la misma transacción** | Rol `admin`, misma organización |
| `delete_own_rescuer_data()` | Elimina y anonimiza los datos propios, devuelve las claves de los certificados a borrar del disco | El propio usuario |
| `version_is_validated(version)` | Auxiliar de política, evita recursión entre políticas | — |

Las funciones fijan `search_path = public`, se revocan a `PUBLIC` y se conceden solo a `onway_app`. Los disparadores que consultan otras tablas también son `SECURITY DEFINER`, para ver todas las filas aunque quien escribe esté limitado por RLS. Esta lección salió de una prueba: un rescatista podía ofrecerse a una misión en planificación, porque su propio disparador no veía la misión.

### 6.5 Lo que RLS no cubre

| Riesgo | Dónde se cubre |
|---|---|
| Que una respuesta de lista incluya campos de más (por ejemplo el teléfono) | Lista de campos permitidos por endpoint en `packages/contracts` y prueba de contrato (documento 06) |
| Registro de apertura de certificados (INV-26) | Servicio `files`, al firmar el enlace |
| Cifrado y descifrado de documento y dirección | Aplicación, sección 7 |
| Que alguien abra una conexión con otro rol | Credenciales de `onway_app` en el archivo de secretos. `onway_owner` solo se usa en el despliegue |
| Lectura de tablas por inyección de SQL | Consultas parametrizadas siempre, y que el rol de la aplicación tenga el menor privilegio posible (esta sección) |

## 7. Cifrado de datos sensibles

Resumen de lo ya decidido en el documento 04, sección 6.3, con el formato concreto.

| Elemento | Detalle |
|---|---|
| Algoritmo | AES-256-GCM, en la aplicación, antes de guardar |
| Formato de `document_enc` y `address_enc` | `nonce (12 bytes) ‖ texto cifrado ‖ etiqueta (16 bytes)`. El texto cifrado de la dirección es un JSON con calle, número, piso, código postal, localidad, provincia y país |
| Datos autenticados adicionales | `profile_id ‖ nombre del campo`. Impide copiar un valor cifrado de un perfil a otro |
| Clave | `key_id` identifica la clave usada. Para rotar: nueva clave, volver a cifrar en segundo plano, retirar la antigua |
| Huella para duplicados | `HMAC-SHA256` con una clave distinta, sobre el documento normalizado: mayúsculas, sin espacios, guiones ni puntos, y con el tipo de documento delante *(propuesto)* |
| Dónde viven las claves | Archivo de secretos del servidor, fuera de la base de datos y de sus copias |
| Qué se pierde si se pierde la clave | Documento y dirección. Es un riesgo aceptado y se documenta en el README |

## 8. Índices y consultas clave

### 8.1 Índices

| Índice | Para qué |
|---|---|
| GiST en `route_versions.geom` y `.geog` | Biblioteca con mapa (primera entrega) y búsqueda por punto (segunda) |
| GiST en `missions.target`, `mission_points.geom`, `avoid_zones.geom` | Sugerencias cerca del objetivo y comprobaciones de zonas |
| GIN trigram en nombres de misión, ruta, perfil y habilidad | Búsqueda por nombre con `ILIKE` |
| `participations (mission_id, status, offered_at DESC)` | Lista de voluntarios con filtro por estado |
| `participations (user_id, mission_id) WHERE participated` | Historial del rescatista |
| `missions (organization_id, status, created_at DESC)` | Pestañas de misiones |
| `mission_routes (route_id)` | "Usada en…" de una ruta |
| `audit_log (organization_id, entity_type, entity_id, occurred_at DESC)` y por usuario sujeto | Consultas de auditoría y "quién ha accedido a mis datos" |
| Únicos parciales y sobre `lower(name)` | Nombre de equipo único; nombre de misión abierta único |

### 8.2 Consultas

**Biblioteca de rutas por área visible del mapa** (RF-512, primera entrega):

```sql
SELECT r.id, r.name, v.id AS version_id, v.status, v.distance_m, v.ascent_m,
       v.max_elevation_m, v.validated_at,
       (SELECT count(*) FROM mission_routes mr WHERE mr.route_id = r.id) AS missions_count
FROM routes r
JOIN route_versions v ON v.id = r.latest_version_id
WHERE r.status = 'active'
  AND v.geom && ST_MakeEnvelope($west, $south, $east, $north, 4326)   -- usa el índice GiST
ORDER BY v.created_at DESC
LIMIT 50 OFFSET $offset;
```

**Buscar rutas cerca de un punto** (RF-514, segunda entrega):

```sql
WITH p AS (SELECT ST_SetSRID(ST_MakePoint($lon, $lat), 4326) AS geom)
SELECT r.id, r.name, v.id AS version_id,
       ST_Distance(v.geog, p.geom::geography)           AS distance_m,
       ST_LineLocatePoint(v.geom, p.geom)               AS fraction_along   -- para cortar la ruta (RF-515)
FROM p, routes r
JOIN route_versions v ON v.id = r.latest_validated_version_id
WHERE r.status = 'active'
ORDER BY v.geog <-> p.geom::geography                    -- vecinos más próximos con el índice
LIMIT 20;
-- Los que pasan dentro del radio: añadir  AND ST_DWithin(v.geog, p.geom::geography, $radius_m)
```

**Lista de voluntarios** (RF-803): nombre, equipos con su localidad, estado y fecha. Nada más (RN-21).

```sql
SELECT pa.id, rp.full_name, pa.status, pa.offered_at,
       COALESCE(jsonb_agg(jsonb_build_object('team', t.name, 'locality', t.locality))
                FILTER (WHERE t.id IS NOT NULL), '[]') AS teams
FROM participations pa
JOIN rescuer_profiles rp ON rp.user_id = pa.user_id
LEFT JOIN team_members tm ON tm.user_id = pa.user_id AND tm.organization_id = pa.organization_id
LEFT JOIN teams t ON t.id = tm.team_id AND t.status = 'active'
WHERE pa.mission_id = $mission AND pa.status = $status
GROUP BY pa.id, rp.full_name
ORDER BY pa.offered_at DESC
LIMIT 25 OFFSET $offset;
```

**Acción en bloque sobre "los N resultados"** (documento 03, 8.6): se ejecuta sobre el conjunto filtrado y solo toca las filas que siguen en el estado esperado.

```sql
UPDATE participations SET status = 'accepted', decided_by = $me, decided_at = now()
WHERE mission_id = $mission AND status = 'pending' AND id = ANY($ids)
RETURNING id;      -- el recuento devuelto es "aplicadas"; el resto, "omitidas"
```

**Cerrar una misión confirmando la participación** (RF-208, documento 03, 8.7). Una sola transacción:

```sql
-- 1. Confirmar la asistencia de cada aceptado (los marcados en el diálogo)
UPDATE participations
   SET participated = (user_id = ANY($attended_user_ids)),
       attendance_confirmed_by = $me, attendance_confirmed_at = now()
 WHERE mission_id = $mission AND status = 'accepted';
-- 2. Cerrar
UPDATE missions SET status = 'closed', closed_at = now() WHERE id = $mission AND status = 'active';
-- 3. Auditar (marcados sobre el total)
INSERT INTO audit_log (organization_id, entity_type, entity_id, action, actor_user_id, detail)
VALUES ($org, 'mission', $mission, 'mission_closed', $me,
        jsonb_build_object('attended', $n_attended, 'accepted', $n_accepted));
```

El orden importa: la asistencia se escribe antes de cerrar, porque una misión cerrada no admite cambios (INV-11).

**Historial de un rescatista** (INV-21):

```sql
SELECT m.id, m.name, m.activated_at, m.closed_at, t.name AS team
FROM participations pa
JOIN missions m ON m.id = pa.mission_id AND m.status = 'closed'
LEFT JOIN teams t ON t.id = pa.via_team_id
WHERE pa.user_id = $user AND pa.participated
ORDER BY m.closed_at DESC;
```

**Misiones con una versión más nueva de una ruta** (RF-518):

```sql
SELECT mr.mission_id, mr.route_id, pv.version_number AS pinned, lv.version_number AS latest_validated
FROM mission_routes mr
JOIN route_versions pv ON pv.id = mr.pinned_version_id
JOIN routes r ON r.id = mr.route_id
JOIN route_versions lv ON lv.id = r.latest_validated_version_id
WHERE mr.mission_id = $mission AND lv.version_number > pv.version_number;
```

**Crear una versión nueva de una ruta** (INV-04): en una transacción, se inserta la versión con `version_number = max + 1` y se actualizan los punteros `latest_version_id` (y `latest_validated_version_id` al validar). Las claves foráneas de esos punteros son diferibles, para poder crear ruta y primera versión en la misma transacción.

## 9. Plan de migraciones

Las migraciones son aditivas y se ejecutan en orden. Cada entrega solo estrena las tablas que usa, pero **el esquema completo de la primera entrega se crea en la primera fase** para no mover la base de datos durante la implementación.

| Migración | Entrega | Contenido | Se puede probar sola con |
|---|---|---|---|
| 0001 | 1 | Extensiones (PostGIS, citext, pg_trgm), roles, funciones de contexto | Comprobar roles sin privilegios |
| 0002 | 1 | Identidad y sesiones | Registro, aprobación, inicio de sesión |
| 0003 | 1 | Archivos, perfiles, cursos, equipos | Alta de rescatista, certificado |
| 0004 | 1 | Misiones, puntos, participación | Crear misión, voluntariado, cierre |
| 0005 | 1 | Rutas, versiones, rutas en misión, trabajos, zonas | Biblioteca, generar, validar, añadir a misión |
| 0006 | 1 | Auditoría y caché meteorológica | Inicio |
| 0007 | 1 | Disparadores de invariantes | Pruebas de la sección 11 |
| 0008 | 1 | Funciones de identidad, concesiones y RLS | Pruebas de la sección 11 |
| 0009 | 1 | Recuperar contraseña: `password_resets` y dos funciones (Q-33) | Pedir, usar, caducar, límite por hora |
| 0010 | 1 (H1) | Política `audit_mission_staff`: el personal lee las filas `entity_type = 'mission'` de `audit_log` de su organización (§6.3) | `apps/api/test/db/audit-policy.test.ts` |
| 0011 | 1 (H1) | Q-14 = no: función `app_is_coordinator()`; en las nueve tablas de misión y ruta, lectura para el personal y escritura solo para el coordinador (§6.3); `missions_guard` solo acepta a un coordinador como responsable (INV-03) | `db/tests/run_tests.sql` (sección Q-14) y `apps/api/test/db/mission-writers-policy.test.ts` |
| 0012 | 1 (H2) | Tipo de vía `unknown` («sin clasificar») en `road_type`: las rutas importadas, dibujadas o editadas a mano no tienen clasificación hasta que exista el motor (H3, RF-503). `files_insert`: los archivos `route_import` solo los inserta el coordinador (defensa en profundidad de Q-14) | `apps/api/test/db/routes-h2-policy.test.ts` |
| 0013 | 1 (issue #17) | `route_versions_guard` (INV-04): una versión validada se borra solo si su ruta está archivada y no figura en ninguna misión (cerradas incluidas); editarla sigue prohibido. Función `SECURITY DEFINER` con `search_path` fijo | `route-delete-guard.test.ts` (15 con `onway_app`) |
| 0014 | 1 (H5-usuarios) | `admin_reassign_missions(p_from, p_to)` `SECURITY DEFINER` (D-U1, RN-11, INV-03, INV-11, Q-14): solo el administrador reasigna las misiones no cerradas de una persona a otro coordinador activo de su organización, con una línea `mission_updated` por misión; `onway_app` no gana permisos sobre `missions` ni `memberships` | `apps/api/test/db/admin-reassign.test.ts` |
| 0015 | 1 (H5-equipos) | `teams.code` (tres caracteres, `UNIQUE (organization_id, code)`, relleno de los equipos que ya existen), `teams_select` abierta a todos los roles de la organización (D-34), `memberships.alias` (único por organización sin distinguir mayúsculas; la aplicación solo conserva `UPDATE (role)` sobre `memberships`), y las funciones `set_member_alias` y `mission_coordinator_alias` `SECURITY DEFINER` (Q-36, D-E1, D-E3) | `apps/api/test/db/teams-alias.test.ts` |
| 0016 | 1 (H6-privacidad) | `delete_own_rescuer_data()` redefinida: quita el alias de sus membresías (D-P1) y pasa sus ofertas `pending` de misiones no cerradas a `withdrawn` antes de desactivarlas (D-P5); `list_my_access_log(p_limit, p_offset)` `SECURITY DEFINER` con `GRANT` a `onway_app` (D-P8) | `apps/api/test/db/privacy-policy.test.ts` |
| 0017+ | 2 | Lo que traiga la segunda entrega (por ejemplo, etiquetas si se acepta Q-21) | — |

Orden de ejecución y responsabilidades:
- **0001** la ejecuta un superusuario una sola vez, **en el arranque de la base** (el script de inicio `infra/db/init/10-onway-roles.sh` de la imagen de PostGIS, que además da `LOGIN` y contraseña a los roles). No pasa por el migrador. **0002–0014** las aplica el migrador de Drizzle como `onway_owner` (servicio `migrate` de `docker compose`, comando `pnpm --filter @onway/api migrate`) y quedan anotadas en el diario `db/migrations/meta/_journal.json`; aplicarlo otra vez no hace nada.
- Las contraseñas de `onway_owner`, `onway_app` y `onway_platform` se fijan en el despliegue con `ALTER ROLE ... PASSWORD`, leídas de archivos de secretos, nunca del repositorio. En local las genera al azar el servicio `secrets` de `docker compose`.
- Las tablas internas de la cola (pg-boss 12) las crea la propia biblioteca en su esquema `pgboss`, **no una migración SQL**: el migrador (`apps/api/src/jobs/install-queue.ts`, como `onway_owner`, tras las migraciones) instala el esquema y la cola `calculate` y da a `onway_app` solo USAGE del esquema y SELECT/INSERT/UPDATE/DELETE, secuencias y EXECUTE, con privilegios por defecto para lo que cree una migración futura de pg-boss; `onway_app` no crea nada (hay una prueba). Los procesos en marcha arrancan con `createSchema: false, migrate: false`. La cola solo guarda identificadores (trabajo, organización, usuario). El envío es transaccional con la fila de `calculation_jobs`. H3 no añade ninguna migración SQL.
- Cada migración debe poder aplicarse sobre una base vacía en CI con la imagen de PostGIS, y las pruebas de la sección 11 deben pasar después de la última.

## 10. Datos de ejemplo

Parte del proyecto (`data/seed/demo.json`, comando `pnpm --filter @onway/api seed`), siempre ficticios (R-10). La demo publicada usa otras misiones y rutas, también ficticias (`DEMO_CONTENT=public`, `data/seed/README.md`). Se cargan como `onway_owner`, no por la API. Cada hito añade los datos que su demostración necesita; la tabla es el objetivo de v1 y la columna «Hecho» dice lo que existe hoy y en qué hito se hizo.

| Dato | Cantidad | Hecho |
|---|---|---|
| Organizaciones | 1 en la demostración. El aislamiento se prueba con una segunda que **crean las propias pruebas** (el fixture de `test:api` y la preparación del E2E) y que no forma parte de `demo.json` (D-H0-18) | 1 |
| Administrador y coordinadores | 1 y 2 | 1 y 2 (uno con interfaz en francés) |
| Rescatistas | 6, con perfil incompleto hasta que H5 traiga el perfil y sus datos; sin contacto ni datos sensibles | **`H5-perfil`: 5 completos y 1 (`rescatista6`) incompleto** |
| Cuentas pendientes | 1, con su solicitud de alta | 1 |
| Equipos | 4, con localidades distintas, y rescatistas en 0, 1 y 2 equipos | 4 |
| Datos sensibles | Documentos y direcciones inventados, con letra de DNI válida, cifrados | **`H5-perfil`**: los 5 perfiles completos, con DNI `00000001R` a `00000005M`, teléfono y dirección inventados; la semilla los cifra con las claves de la API (volumen `secrets`), como `updateMyProfile`, y los completa en una pila ya sembrada |
| Cursos y habilidades | 20, algunos con certificado ficticio (un PDF de una página) | H5 |
| Misiones | 6: dos en planificación, dos activas, dos cerradas. Las cerradas con participación confirmada y alguna desmarcada. **H1 siembra 3 (una por estado, ficticias; la activa con origen, intermedio y reunión; la cerrada sin participaciones, que llegan en H6)**, cada una con sus filas de `audit_log` y la altitud calculada por el `ElevationProvider`; las 6 completas, con participaciones, son de H6 | H1 (3 de 6) |
| Rutas | 8 en la biblioteca, con 1 a 3 versiones. Entre ellas una derivada, una archivada y una con borrador más nuevo que la validada. **H2 siembra 6** (una validada de una versión, una con tres versiones, una con borrador más nuevo que la validada, una derivada, una archivada y una con la validación de hace más de 90 días), a partir de GPX inventados de `data/seed/gpx/`, con sus filas de `audit_log` y las métricas que calcula el servidor; las 2 que faltan, generadas por el motor: **H3 no las siembra**, porque la semilla no depende del motor ni de su red; las produce el botón *Generar* (la demostración E2E crea por API una misión «E2E …» con un origen a cada lado de la frontera inventada y genera desde ella, y las deja archivadas) | H2 (6 de 8) |
| Rutas en misiones | 2 a 4 por misión | **H4 siembra 4 en la misión activa «Valle de Ordesa»**, como las dejaría `addMissionRoutes`: la validada «Pradera a la Brecha»; «Senda del Circo» con la **versión 2** fijada y la 3 validada (aviso de versión nueva); «Collado con borrador nuevo» (validada) marcada **no disponible**; y «Variante de la Pradera» con el **borrador** fijado (invisible al rescatista). Con sus filas de `audit_log` (`route_added`, `route_marked_unavailable`); sin tocar las 3 misiones ni las 6 rutas. El rescatista ve 3 de las 4 y el coordinador las 4 | H4 |
| Objetivos | En el Pirineo, escogidos con la prueba técnica del motor de rutas (documento 04, sección 7.3); la geometría de las rutas de ejemplo sale de esa prueba. Los 3 objetivos de H1 son inventados y caen dentro de la caja de `geodata` (lon −2…4, lat 42…44) | H1 (inventados) |

## 11. Pruebas de la base de datos

La base de datos tiene su propio juego de pruebas, independiente de la API, porque las invariantes viven aquí. En el repositorio están en `apps/api/test/db/`: una prueba de Vitest levanta PostGIS con Testcontainers (`postgis/postgis:16-3.4`), aplica las migraciones con el migrador de Drizzle y ejecuta los SQL de `db/tests/` (`seed_and_tests.sql` y `run_tests.sql`, que no se editan) (documento 04, sección 12).

**Cobertura actual: 194 comprobaciones SQL, todas correctas, sobre PostgreSQL 16 con PostGIS real.** De ellas, 76 son de Q-14 (migración 0011) y 21 de la recuperación de contraseña (0009). A ellas se suman las pruebas de Vitest de la base (`pnpm --filter @onway/api test:db` ejecuta 49: las 4 del migrador y los roles, la que lanza las 194, las 8 de la política de la migración 0010 en `audit-policy.test.ts`, las 6 de la 0011 en `mission-writers-policy.test.ts`, las 6 de la 0012, las 9 de lo que lee el rescatista en las rutas de la misión y las 15 de la 0013 en `route-delete-guard.test.ts` —INV-04 e INV-07 al borrar una ruta archivada y sin misión—, con el inicio de sesión real de `onway_app`), y las de la 0014 en `admin-reassign.test.ts` (quién puede reasignar, qué misiones y a quién, y que un coordinador no cambia roles —INV-29—). El total de Vitest se obtiene ejecutándolo.

| Grupo | Qué se comprueba |
|---|---|
| Aislamiento | Sin contexto no se ve nada. Una organización no ve ni escribe en otra. Una ruta o versión de otra organización no se puede fijar en una misión |
| Visibilidad por rol | El rescatista no ve misiones en planificación ni datos de otros. El coordinador no lee datos sensibles y solo ve el teléfono de quien tiene participación. Los usuarios visibles son los esperados |
| Participación | Ofrecerse solo a misión activa y con perfil completo. No se puede ofrecer a otro, ni autoaceptarse, ni crearse como aceptado. Retirar y volver a ofrecerse |
| Cierre | Marcar "participó" solo en aceptados. Cerrar bloquea puntos, rutas, participaciones y la propia misión. Reabrir. Al quitar a un aceptado, se limpia la asistencia. No se vuelve a planificación |
| Rutas | Una versión validada no se edita ni se borra. Un borrador solo cambia a validada. Validada exige quién y cuándo. Versión de otra ruta, misma ruta dos veces, archivar una ruta en uso, origen que no es de tipo origen |
| Datos sensibles y auditoría | Lectura por el administrador solo por función, con auditoría en la misma transacción. El rescatista ve quién consultó sus datos. La auditoría no se puede modificar ni borrar. Política de 0010 (Vitest): el coordinador lee solo las filas `mission` de su organización; el rescatista, ninguna; las demás `entity_type`, ninguna; el administrador sigue leyéndolo todo |
| Registro y aprobación | Código válido e inválido, correo repetido, aprobar con rol, rechazar, no decidir dos veces, perfil que no puede completarse sin datos, un coordinador no puede aprobar |
| Eliminación | Las participaciones se conservan, el perfil queda anónimo, desaparecen contacto y datos sensibles |
| Plataforma y roles | La plataforma no lee perfiles, sensibles ni archivos. Ningún rol de aplicación es superusuario ni `BYPASSRLS`. Todas las tablas de negocio tienen RLS |
| Permisos por columna | Un rescatista no puede aprobarse a sí mismo cambiando `account_status` |
| Q-14 (0011) | Sobre las nueve tablas de misión y ruta, con las mismas sentencias: el administrador lee lo mismo que antes y no escribe (el `INSERT` falla, el `UPDATE` y el `DELETE` afectan 0 filas); el coordinador sigue haciendo las tres cosas; el rescatista no escribe y su oferta y retirada siguen funcionando; el administrador sigue gestionando equipos y leyendo el historial; INV-03 rechaza a un administrador como responsable en `INSERT` y `UPDATE`; ninguna política de escritura de esas tablas (salvo `org_isolation`) nombra a `app_is_staff()` |

Cómo se ejecutan: `pnpm --filter @onway/api test:db` (necesita Docker; es el que usa la integración continua). Además, `db/tests/run-postgis.sh` aplica las migraciones sobre `postgis/postgis` sin pasar por Node y `db/tests/run.sh` usa un PostgreSQL local con PostGIS sustituido por texto (solo para entornos sin PostGIS). Muestran una línea por caso (`PASS` o `FAIL`) y el total.

En el stack real, `infra/scripts/smoke.sh` comprueba además contra `pg_roles` que `onway_app`, `onway_owner` y `onway_platform` no son superusuario ni `BYPASSRLS`, y que `onway_app` y `onway_platform` no son dueños de ningún objeto ni miembros de otro rol.

## 12. Qué no está verificado

**Verificado en H0 (2026-10-30):** las migraciones 0001–0009 aplican en base vacía sobre `postgis/postgis:16-3.4` (la 0001 como superusuario en el arranque; 0002–0009 con el migrador de Drizzle y su diario; la 0010 se añade en H1); las 118 comprobaciones pasan; la columna generada `geog` (`ST_Force2D(geom)::geography`) es admitida por PostgreSQL; el migrador de Drizzle aplica estas migraciones personalizadas y es idempotente.

| Qué | Estado | Cómo se cierra |
|---|---|---|
| **Consultas PostGIS de la sección 8.2 con datos reales** (`ST_MakeEnvelope`, `ST_LineLocatePoint`, `<->` sobre `geography`) | Las columnas, índices y funciones del esquema existen y se crean sin error, pero las consultas con geometrías de verdad aún no se han ejecutado | H1 (puntos de misión) y H3 (rutas) con las geometrías de la demostración |
| **Rendimiento de la búsqueda por punto** con 10.000 rutas (objetivo menos de 2 s) | Sin medir | Prueba con rutas sintéticas en la segunda entrega |
| **Rendimiento de las políticas RLS** con subconsultas (contacto, rutas del rescatista) | Sin medir. Con los volúmenes del proyecto no debería importar | Medir con `EXPLAIN ANALYZE` con los datos de ejemplo |
| **Carga de la cola pg-boss** y sus permisos para `onway_app` | Sin probar | Primera tarea que use la cola (H3) |

## 13. Supuestos y preguntas abiertas

**Supuestos tomados (propuestos)**

| Supuesto | Alternativa |
|---|---|
| Un usuario tiene una sola membresía en v1 (`UNIQUE (user_id)`) | Quitar esa restricción para permitir varias organizaciones |
| Las zonas a evitar viven en la organización, con misión opcional, y solo las ve el personal (Q-05, opción simple) | Que el rescatista también las vea, o que cuelguen siempre de una misión |
| Sin etiquetas en las rutas (Q-21, opción simple) | Tabla `route_tags` o columna `text[]` en 0009 |
| Teléfono con formato libre pero validado (`^\+?[0-9 ().-]{6,20}$`) | Normalizar a E.164 |
| Archivos de hasta 10 MB y de tipos PDF, JPEG, PNG, GPX y KML | Ajustarlo al implementar |
| Un certificado pertenece a un curso; no se permite certificado en una habilidad | Permitirlo también en habilidades |
| El código de invitación se guarda en claro y se puede regenerar | Guardarlo como hash. Complica mostrarlo al administrador |
| Un rescatista puede volver a ofrecerse tras retirar su oferta; un coordinador puede readmitir a un quitado | Estados terminales |
| ~~El administrador puede hacer lo mismo que el coordinador en misiones y rutas (Q-14)~~ Resuelto el 2026-10-31: **no**; el administrador lee y no escribe, también en la base (0011) | Dejar que el administrador escriba cambiando el contrato, las políticas y INV-03 a la vez |
| Una cuenta rechazada no puede registrarse otra vez con el mismo correo | Permitir reintentar tras un plazo |

**Preguntas abiertas que afectan a este documento:** Q-05, Q-21 (documento 01, sección 9) y Q-26 (capas de IGN y licencias de teselas sin conexión, que condicionará la v2, no el esquema).

## 14. Siguiente documento

El **documento 06 (contratos de API)** ya está escrito (v0.1). Se apoya en las funciones de la sección 6 y en las consultas de la sección 8 de este documento, y añadió dos columnas (ver registro de cambios). El siguiente es el **documento 07: plan de implementación y `CLAUDE.md`** para Claude Code.

## 15. Registro de cambios

**1.7 (2026-12-08)** `H6-privacidad` (T1). La fila INV-22 de §9 (alias y ofertas pendientes) y la función `list_my_access_log` de §6.4, que llegan con la **migración 0016** (T2).

**1.6 (2026-11-22)** Cierre de `H5-equipos` (T10): el diagrama de §3.1 (`teams.code`, `memberships.alias`), la matriz de §6.3 (`teams` legible por todos los roles de la organización; `memberships` solo `UPDATE (role)` para la aplicación), las dos funciones nuevas de §6.4 y INV-23 con el código. Sin migración nueva.

**1.5 (2026-11-22)** `H5-equipos` (T2). **Migración 0015** (`0015_teams_code_alias.sql`): `teams.code` con relleno, `teams_select` por organización, `memberships.alias` y las funciones `set_member_alias` y `mission_coordinator_alias`. La descripción completa, las funciones y la matriz de permisos se actualizan al cerrar el hito.

**1.4 (2026-11-22)** `H5-usuarios`. **Migración 0014** (`0014_admin_reassign_missions.sql`): función `admin_reassign_missions(p_from, p_to)`, `SECURITY DEFINER` con `search_path` fijo, `GRANT` a `onway_app` y `REVOKE` a `PUBLIC`. §3 (funciones) y la tabla de migraciones. Probada en `test/db/admin-reassign.test.ts`.

**1.3 (2026-11-22)** `H5-habilidades`. Sin migración. §INV-26: nota de que `skills_guard` no mira `deleted_at` y `files_insert` no comprueba el rol (lo hace el servicio); probado en `test/db/skills-policy.test.ts`.

**1.2 (2026-11-22)** `H5-perfil`. Sin migración: las tablas, políticas y funciones del perfil ya estaban. §12 (semilla): 5 rescatistas con el perfil completo y los datos sensibles cifrados con las claves de la API; `rescatista6` sigue incompleto. Las dos claves de §7 (cifrado y huella) son archivos del volumen `secrets` (`sensitive/key` y `fingerprint/key`), de los que la API deriva con HKDF-SHA256 las claves de 32 bytes; `key_id = 1`.

**1.1 (2026-11-13)** Issue #17. **Migración 0013** (`0013_route_delete.sql`): `route_versions_guard()` pasa a `SECURITY DEFINER` y permite el `DELETE` de una versión validada solo si su ruta está `archived` y no hay filas de `mission_routes` para ella; el resto de INV-04 no cambia. Las políticas de borrado del coordinador (0011) bastan. INV-04 e INV-07 reformulados en §5.

**1.0 (2026-11-02)** H4. **Sin migraciones SQL nuevas**: `mission_routes` y sus claves compuestas (INV-06, INV-13), los disparadores (INV-07, INV-11, origen de tipo origen) y las políticas `mroutes_rescuer`, `versions_rescuer`, `segments_rescuer` y `routes_rescuer` (0005 a 0011) solo se probaron, entre otras cosas con SQL directo como `onway_app` con rol de rescatista (`test/db/mission-routes-rescuer-policy.test.ts`, 9 pruebas): el rescatista lee la versión fijada y validada de una misión activa o cerrada, y nada más; no escribe. Hallazgo anotado: `teams_select` solo deja a un rescatista leer los equipos de los que es miembro, así que el equipo de una ruta le llega nulo si no es suyo (D-34 lo cambiará en H5, `docs/backlog-post-mvp.md` B-01). §10: las 4 rutas de la misión sembrada.

**0.9 (2026-11-01)** H3. Sin migraciones SQL nuevas: `calculation_jobs` y `avoid_zones` (0005) pasan a usarse, y las políticas de 0008/0011 bastan (el personal lee y el coordinador escribe; el rescatista no accede a ninguna de las dos). §3.3 y §4 con el uso real; la cola (pg-boss) y sus permisos las instala el migrador (§9); §10: la semilla no incluye rutas generadas.

**0.8 (2026-10-31)** H2-T10. §10: las 6 rutas de demostración de H2 (P6) y su origen (GPX inventados); las 2 generadas, en H3. Sin cambios de esquema.

**0.7 (2026-10-31)** H2-T1. Migración 0012: valor `unknown` («sin clasificar») en `road_type` y política `files_insert` solo para el coordinador cuando `purpose = 'route_import'` (la lectura de archivos sigue abierta al personal). Matriz de §6.3 al día (`files`: el coordinador escribe los GPX/KML de importación).

**0.6 (2026-10-31)** Q-14 resuelta (no) y cerrada también en la base de datos. Migración 0011: función `app_is_coordinator()`; en `missions`, `mission_points`, `mission_team_assignments`, `participations`, `mission_routes`, `routes`, `route_versions`, `route_segments` y `avoid_zones` la lectura es del personal y la escritura solo del coordinador; `missions_guard` (INV-03) acepta como responsable solo a un coordinador. §5 (INV-03), §6.3 (matriz y nota), §9, §11 (194 comprobaciones SQL y 19 pruebas de Vitest) y §13 al día. Motivo: defensa en profundidad (regla 2): lo decide el servidor y también la base.

**0.5 (2026-10-30)** H1-T4: §10 con las 3 misiones de demostración de H1 (P4 b; las 6 completas, en H6). H1-T2. Migración 0010: política permisiva `audit_mission_staff` en `audit_log` para que el personal lea el historial de las misiones de su organización (`listMissionHistory`, P3 del plan de H1). §6.3 (matriz y nota), §9 (plan de migraciones, 0010 en la primera entrega), §11 (pruebas de la política) y §12 al día. Las 118 comprobaciones SQL no cambian.

**0.4 (2026-10-30)** Cierre de H0. PostGIS real verificado (118 comprobaciones sobre `postgis/postgis:16-3.4`) y migrador de Drizzle verificado; se quita de «no verificado» lo que ya lo está. DB-01: las migraciones son SQL a mano aplicadas por el migrador de Drizzle con su diario, sin `drizzle-kit`. §9: la 0001 la ejecuta un superusuario en el arranque de la base; 0002–0009, `onway_owner` con el migrador. §10: la demostración lleva una organización (la segunda, para el aislamiento, la crean las pruebas), seis rescatistas con perfil incompleto hasta H5 y una cuenta pendiente. §11: las pruebas corren desde `apps/api/test/db/` sobre los SQL de `db/tests/`; comprobación de roles en el humo del stack.

**0.3 (2026-10-30)** Perfil en tres tablas confirmado por el propietario; documento 03 (v0.4) alineado, con la invariante INV-32. Migración 0009 (`password_resets`, `auth_request_password_reset`, `auth_consume_password_reset`) para recuperar contraseña (Q-33). 118 pruebas en verde.

**0.2 (2026-10-29)** El contrato de API (documento 06) pidió dos columnas: `organizations.validation_max_age_days` (migración 0002, por defecto 90, Q-35) y `calculation_jobs.result` (migración 0005). Las 97 pruebas siguen pasando.

**0.1 (2026-10-29)** Primera versión. Esquema SQL de ocho migraciones, probado en PostgreSQL 16 con 97 comprobaciones (parte espacial sin ejecutar). Una prueba descubrió que los disparadores debían ser `SECURITY DEFINER` para ver filas ocultas por RLS al rescatista; corregido.
