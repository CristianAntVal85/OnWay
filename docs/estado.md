# OnWay — Estado del proyecto

Memoria entre sesiones. **Máximo 30 líneas, una idea por línea.** Lo que ya no sirva para decidir el siguiente paso se mueve a `docs/historial.md`. Sin recuentos de pruebas: se obtienen ejecutándolas. Repositorio: https://github.com/CristianAntVal85/OnWay.git

Última actualización: 2026-12-07

## Dónde estamos
- En `main`: MVP (H0 a H4), `H5-acceso`, `UI-rediseno`, issues #17 y #18, `UI-simplificacion`, nombre de las rutas y desvincular, pintar ruta y continuar a mano, tres ajustes de interfaz (PR #31), `H5-perfil` y `H5-habilidades` (PR #32 y #33), `H5-usuarios` (migración 0014), `H5-equipos` (PR #35, migración 0015; H5 completo) y `H6-voluntariado` (PR #36, a03e1f6).
- `H6-voluntariado` (H6 partido en dos, D-35 alias en las listas): 9 operaciones, 90 montadas, sin migración; validado por los cuatro revisores y sus bajos corregidos antes de fusionar (2026-12-05, `specs/H6-voluntariado/`).
- PR #37 (`fix/fast-xml-parser-audit`: `fast-xml-parser` 5.12.1, CI entero en verde) abierta y sin fusionar; `hito/alias` ya la lleva fusionada.
- Issue B-07 (`alias`, D-35) construida en `hito/alias` en 6 tareas (`specs/alias/`): `PersonRef` lleva el alias en las listas ya construidas y en el selector de coordinadores; sin operaciones nuevas ni migración; verificación completa en verde el 2026-12-07 (E2E 213 de 213 con `CI=1`).

## Siguiente paso
- Fusionar la PR #37; después `/sdd-validate alias` (revisores `reviewer`, `reviewer-security`, `reviewer-ui` y `reviewer-db`) y su pull request.
- Después: `/sdd-plan H6-privacidad` (7 operaciones: historial, registro de accesos, exportar y borrar mis datos, `readUserSensitive`, `listAuditLog`); decidir allí qué alias queda al borrar los datos (INV-22).

## Pendiente del usuario
- Ver el pintado real del mapa de carreteras en oscuro y en claro con la pila `onway` reconstruida.
- Ver `forced-colors` en Windows real.
- Revisar los pesos del perfil de montaña (H3, `specs/H3-generacion-rutas/revision-pesos.md`).
- Decisiones abiertas (a) a (k): están en `docs/historial.md`.
- Bajos sin corregir de `H5-perfil` (`specs/H5-perfil/tasks.md`) y de `H5-habilidades` (límite de 50 sin bloqueo, `files_insert` sin comprobar el rol, `skills_guard` sin mirar `deleted_at`, certificados huérfanos, clave del enlace por proceso, un certificado en dos entradas, lectura del personal; `specs/H5-habilidades/tasks.md`) de `H5-usuarios` (smoke con paginación de archivadas, carrera al degradar un coordinador, cerrojo de `LAST_ADMIN`, tamaños táctiles; `specs/H5-usuarios/tasks.md`) de `H5-equipos` (selector cortado a 375 px, tope de 200 equipos en el selector, alias de la semilla sin cerrojo; `specs/H5-equipos/tasks.md`); los de `H6-voluntariado` ya están corregidos (queda la limpieza de equipos del E2E, que choca en una pila muy usada; `specs/H6-voluntariado/tasks.md`).

## Hechos que conviene recordar
- Tras cambiar de rama o fusionar: `docker compose up --build` en la pila `onway`.
- Claves de datos sensibles en el volumen `secrets`: si se pierden, se pierden documento y dirección (`infra/README.md`). Perfil incompleto de la semilla: `rescatista6`.
- En la pila `onway` la misión de semilla «Valle de Ordesa» está cerrada a mano: el smoke falla ahí (estado de la pila).
- E2E sin tocar la pila de desarrollo: proyecto `onway-e2e`, puerto 18080. Si acumula rutas archivadas, recrear con `down -v`. Sus cuentas creadas por SQL (`createApprovedAccount`) no tienen alias: salen como «Sin alias».
- Una sola organización en la demostración; no validar a mano la «Variante de la Pradera».
- Pruebas intermitentes: `test/unit/hgt.test.ts` (límite 5 s) y `h2-demo.spec.ts:352` (móvil).
