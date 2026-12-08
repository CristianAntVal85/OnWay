# OnWay — Estado del proyecto

Memoria entre sesiones. **Máximo 30 líneas, una idea por línea.** Lo que ya no sirva para decidir el siguiente paso se mueve a `docs/historial.md`. Sin recuentos de pruebas: se obtienen ejecutándolas. Repositorio: https://github.com/CristianAntVal85/OnWay.git

Última actualización: 2026-12-08

## Dónde estamos
- En `main`: MVP (H0 a H4), `H5-acceso`, `UI-rediseno`, issues #17 y #18, `UI-simplificacion`, nombre de las rutas y desvincular, pintar ruta y continuar a mano, tres ajustes de interfaz (PR #31), `H5-perfil` y `H5-habilidades` (PR #32 y #33), `H5-usuarios` (migración 0014), `H5-equipos` (PR #35, migración 0015; H5 completo), `H6-voluntariado` (PR #36), `fast-xml-parser` 5.12.1 (PR #37) y la issue B-07 `alias` (PR #38, cac0174).
- `H6-privacidad` construido y **validado** (2026-12-08) en `hito/H6-privacidad` (`specs/H6-privacidad/`): 7 operaciones, **97 montadas, H6 completo**, migración 0016. Los cuatro revisores aprueban sin altos; el medio-bajo (enlace al registro) está corregido.
- La rama sale de `docs/estado-tras-alias` (PR #39 abierta): fusionar esa antes que la de H6.

## Siguiente paso
- Fusionar la PR #39 y después la PR de `hito/H6-privacidad`; tras fusionar, `docker compose up --build` (y `down -v` para tener el historial de la semilla).
- Luego `/sdd-plan H7` (doc 07 §3).

## Pendiente del usuario
- Ver el pintado real del mapa de carreteras en oscuro y en claro con la pila `onway` reconstruida.
- Ver `forced-colors` en Windows real.
- Revisar los pesos del perfil de montaña (H3, `specs/H3-generacion-rutas/revision-pesos.md`).
- Decisiones abiertas (a) a (k): están en `docs/historial.md`.
- Bajos sin corregir de `H5-perfil` (`specs/H5-perfil/tasks.md`) y de `H5-habilidades` (límite de 50 sin bloqueo, `files_insert` sin comprobar el rol, `skills_guard` sin mirar `deleted_at`, certificados huérfanos, clave del enlace por proceso, un certificado en dos entradas, lectura del personal; `specs/H5-habilidades/tasks.md`) de `H5-usuarios` (smoke con paginación de archivadas, carrera al degradar un coordinador, cerrojo de `LAST_ADMIN`, tamaños táctiles; `specs/H5-usuarios/tasks.md`) de `H5-equipos` (selector cortado a 375 px, tope de 200 equipos en el selector, alias de la semilla sin cerrojo; `specs/H5-equipos/tasks.md`); los de `H6-voluntariado` ya están corregidos (queda la limpieza de equipos del E2E, que choca en una pila muy usada; `specs/H6-voluntariado/tasks.md`) los de `H6-privacidad` (`specs/H6-privacidad/tasks.md`, «Validación») y los de `alias` que quedan (`overflow-wrap` en `.mission-card-line` para alias largos, `ILIKE` del alias sin índice; `specs/alias/tasks.md`; las dos claves de «Sin alias» y `.history-meta` se resolvieron en `H6-privacidad`).

## Hechos que conviene recordar
- Tras cambiar de rama o fusionar: `docker compose up --build` en la pila `onway`.
- Claves de datos sensibles en el volumen `secrets`: si se pierden, se pierden documento y dirección (`infra/README.md`). Perfil incompleto de la semilla: `rescatista6`.
- En la pila `onway` la misión de semilla «Valle de Ordesa» está cerrada a mano: el smoke falla ahí (estado de la pila).
- El historial de la semilla («Maladeta» con `rescatista4` confirmado) solo llega a una base nueva (`down -v`): en una pila anterior a H6 la misión ya estaba cerrada (INV-11). El E2E de H6 anonimiza de verdad una cuenta «E2E …» por ejecución.
- E2E sin tocar la pila de desarrollo: proyecto `onway-e2e`, puerto 18080. Si acumula rutas archivadas, recrear con `down -v`. Sus cuentas creadas por SQL (`createApprovedAccount`) no tienen alias: salen como «Sin alias».
- Una sola organización en la demostración; no validar a mano la «Variante de la Pradera».
- Pruebas intermitentes: `test/unit/hgt.test.ts` (límite 5 s) y `h2-demo.spec.ts:352` (móvil).
