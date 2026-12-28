# OnWay — Listas de revisión

Qué mirar al revisar un cambio **en OnWay**: lo que una revisión genérica no sabe. Se usa la lista del ángulo que toca el diff, una vez, al cerrar el hito, junto a los 12 criterios de `docs/07-plan-de-implementacion.md` §4. Proceden de los revisores propios que vivían en `.claude/agents/` (retirados el 2026-12-27; están en el historial de git).

Un hallazgo lleva gravedad (alta, media o baja), `archivo:línea`, un caso concreto y qué se espera. Lo que no se pueda demostrar se anota como sospecha. Los de gravedad baja no bloquean. Al revisar no se toca el proyecto compose `onway` del usuario: se usa `onway-e2e` (órdenes en `CLAUDE.md`).

## Base de datos
Si toca `db/`, consultas del API, `packages/contracts` con efecto en datos o `data/seed`.

1. **Migraciones:** aditivas, numeradas y aplicables sobre una base vacía con PostGIS; ninguna ya aplicada se edita; el diario (`migrations-journal`) al día.
2. **Seguridad por filas:** toda tabla nueva con `ENABLE` y `FORCE ROW LEVEL SECURITY` y políticas por `app.org_id` y rol; sin política no hay acceso; `GRANT` mínimos a `onway_app`.
3. **Funciones `SECURITY DEFINER`:** `SET search_path` fijado, organización y rol comprobados **dentro**, `REVOKE ... FROM PUBLIC`, sin SQL dinámico con datos del usuario.
4. **Invariantes:** cada INV tocado tiene su restricción, índice o disparador y una prueba contra base real que lo rompe a propósito; la auditoría es de solo añadir.
5. **Consultas:** dentro de la transacción de la petición; parámetros enlazados; paginación y orden estables; sin N+1; SRID e índices GiST correctos; bloqueos donde hay carreras (decidir dos veces, doble envío).
6. **Semilla:** idempotente, ficticia y coherente con las políticas.
7. **Documento 05** al día.

## Seguridad y privacidad
Si toca acceso, sesión, endpoints públicos, datos personales, registros o `infra/`.

1. **Aislamiento:** un recurso de otra organización responde 404, nunca 403; ni superusuario ni `BYPASSRLS`.
2. **Permisos en el servidor:** cada operación nueva tiene su guarda de rol; una cuenta pendiente, rechazada o desactivada no llega a datos; no se confía en ids, roles ni geometrías del cliente.
3. **Datos personales:** ningún listado los devuelve; nombre, contacto y datos sensibles siguen separados; documento y dirección solo salen por la función auditada; la ubicación del dispositivo no se guarda.
4. **Cuentas y sesión:** Argon2id; cookie `HttpOnly`, `Secure` y `SameSite=Strict`; CSRF en lo que cambia estado; sin enumeración de cuentas (mismo código, cuerpo y coste); tokens de un solo uso de los que solo se guarda el hash; límites en endpoints públicos y origen de la IP (`TRUSTED_PROXIES`).
5. **Registros y errores:** nunca contraseñas, tokens, hashes ni códigos de invitación; formato único de error, sin trazas.
6. **Entrada:** esquemas Zod estrictos; límites de cuerpo y de listados.
7. **Secretos y datos reales:** ninguno en código, pruebas, semillas, compose o CI.
8. **Navegador:** CSP y cabeceras de `infra/site.caddy`; solo los anfitriones de terceros aprobados; tokens en el fragmento y no en la consulta; sin `innerHTML` con datos.
9. **Dependencias y contenedores:** `pnpm audit`, sin root cuando se pueda, puertos mínimos.

## Interfaz
Si toca `apps/web`, `packages/i18n` o estilos. Solo las vistas que cambian, con la pila levantada y midiendo.

1. **Tamaños:** 375, 768, 1280 y 1920 px, sin desborde horizontal; el mapa ocupa el alto que le corresponde.
2. **Estados:** carga, vacío y error traducido; botones con estado ocupado y sin doble envío.
3. **Teclado y foco:** todo accionable, orden lógico y foco visible; los diálogos lo atrapan, se cierran con Escape y lo devuelven a su sitio.
4. **Accesibilidad:** contraste AA calculado sobre los tokens; objetivos táctiles de al menos 24 px (se apunta a 48); cambios anunciados; nada depende solo del color; `prefers-reduced-motion`. El uso real es con guantes y luz solar.
5. **Textos:** todo por `packages/i18n`, es y fr completos; fechas y unidades según el idioma; el francés largo no rompe la maquetación.
6. **Mapa:** MapLibre solo en `apps/web/src/map/`; geometría fuera de los componentes; atribución visible.
7. **Coherencia:** componentes y tokens existentes, sin valores sueltos ni `!important`.
8. **Rendimiento:** tamaño del bundle principal y carga diferida.
