# OnWay — Estado del proyecto

Memoria entre sesiones. **Máximo 30 líneas, una idea por línea.** Lo que ya no sirva para decidir el siguiente paso se mueve a `docs/historial.md`. Sin recuentos de pruebas: se obtienen ejecutándolas. Repositorio: https://github.com/CristianAntVal85/OnWay.git

Última actualización: 2026-12-28

## Dónde estamos
- En `main`: MVP (H0 a H4), `H5-acceso`, `UI-rediseno`, issues #17 y #18, `UI-simplificacion`, nombre de las rutas y desvincular, pintar ruta y continuar a mano, tres ajustes de interfaz (PR #31), `H5-perfil` y `H5-habilidades` (PR #32 y #33), `H5-usuarios` (migración 0014), `H5-equipos` (PR #35, migración 0015; H5 completo), `H6-voluntariado` (PR #36), `fast-xml-parser` 5.12.1 (PR #37) la issue B-07 `alias` (PR #38) y `H6-privacidad` (PR #40, migración 0016): 97 operaciones montadas, H6 completo.
- En curso: **H7**. T1 a T8 en `main` (PR #41 y #42) e imágenes publicadas en GHCR; de T9 faltan el enlace a la demo y los *topics*; licencia aplazada por el usuario; T10 en marcha: servidor en casa detrás del VPS, la web responde en la dirección pública sin motor de rutas (Geofabrik cambió sus direcciones; `fix/geofabrik-redirects`). Plan y registro: `odd/tasks/h7-despliegue.md`; operación: `infra/DESPLIEGUE.md`.
- El flujo propio de `.claude/` se retiró: ahora lo pone gentle-ai. Las listas de revisión están en `docs/listas-de-revision.md`.

## Siguiente paso
- Repetir `deploy.sh origin/main` en el servidor (PR #43). Fusionar `feat/demo-real-routes` (misiones y rutas reales del motor en la demo publicada), desplegar y `demo-reset.sh`. Después: copia de claves, reinicio nocturno, prueba de reinicio del equipo y vigilancia externa (T10, `infra/DESPLIEGUE.md`).
- En la pila `onway`, tras cambiar de rama o fusionar: `docker compose up --build` (y `down -v` para tener el historial de la semilla).

## Pendiente del usuario
- H7: probar un lector de pantalla real.
- Ver el pintado real del mapa de carreteras en oscuro y en claro con la pila `onway` reconstruida.
- Ver `forced-colors` en Windows real.
- Revisar los pesos del perfil de montaña (H3, `specs/H3-generacion-rutas/revision-pesos.md`).
- Decisiones abiertas (a) a (k): están en `docs/historial.md`.
- Bajos sin corregir de `H5-perfil` (`specs/H5-perfil/tasks.md`) y de `H5-habilidades` (límite de 50 sin bloqueo, `files_insert` sin comprobar el rol, `skills_guard` sin mirar `deleted_at`, certificados huérfanos, clave del enlace por proceso, un certificado en dos entradas, lectura del personal; `specs/H5-habilidades/tasks.md`) de `H5-usuarios` (smoke con paginación de archivadas, carrera al degradar un coordinador, cerrojo de `LAST_ADMIN`, tamaños táctiles; `specs/H5-usuarios/tasks.md`) de `H5-equipos` (selector cortado a 375 px, tope de 200 equipos en el selector, alias de la semilla sin cerrojo; `specs/H5-equipos/tasks.md`); los de `H6-voluntariado` ya están corregidos (queda la limpieza de equipos del E2E, que choca en una pila muy usada; `specs/H6-voluntariado/tasks.md`) los de `H6-privacidad` (`specs/H6-privacidad/tasks.md`, «Validación») y los de `alias` que quedan (`overflow-wrap` en `.mission-card-line` para alias largos, `ILIKE` del alias sin índice; `specs/alias/tasks.md`; las dos claves de «Sin alias» y `.history-meta` se resolvieron en `H6-privacidad`).

## Hechos que conviene recordar
- Claves de datos sensibles en el volumen `secrets`: si se pierden, se pierden documento y dirección (`infra/README.md`). Perfil incompleto de la semilla: `rescatista6`.
- En la pila `onway` la misión de semilla «Valle de Ordesa» está cerrada a mano: el smoke falla ahí (estado de la pila).
- El historial de la semilla («Maladeta» con `rescatista4` confirmado) solo llega a una base nueva (`down -v`): en una pila anterior a H6 la misión ya estaba cerrada (INV-11). El E2E de H6 anonimiza de verdad una cuenta «E2E …» por ejecución.
- E2E sin tocar la pila de desarrollo: proyecto `onway-e2e`, puerto 18080. Si acumula rutas archivadas, recrear con `down -v`. Sus cuentas creadas por SQL (`createApprovedAccount`) no tienen alias: salen como «Sin alias».
- `demo-reset.sh` borra la base: solo con `DEMO_MODE=true` en la API. Una sola organización en la demostración; no validar a mano la «Variante de la Pradera».
- Pruebas intermitentes: `test/unit/hgt.test.ts` (límite 5 s) y `h2-demo.spec.ts:352` (móvil).
