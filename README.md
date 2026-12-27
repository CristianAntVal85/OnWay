# OnWay

Aplicación web para equipos de rescate en montaña. Un coordinador marca el objetivo y los puntos de partida, y OnWay propone **varias rutas** por carreteras, pistas y senderos, con su perfil de altitud. Los rescatistas consultan las rutas ya validadas y se ofrecen como voluntarios.

> [!WARNING]
> **Todos los datos son ficticios.** Es un proyecto didáctico y de portfolio: no lo uses en un rescate real ni escribas en él datos de personas reales.

![Detalle de una misión: lista de preparación y mapa topográfico con las rutas propuestas](docs/capturas/mision.jpg)

| Ruta con su perfil de altitud | Acceso a la demostración | Vista del rescatista |
|---|---|---|
| ![Detalle de una ruta con sus datos y su perfil de altitud](docs/capturas/ruta.jpg) | ![Pantalla de acceso con los tres botones de la demostración](docs/capturas/acceso.jpg) | <img src="docs/capturas/rescatista-movil.jpg" alt="Misión en el móvil, en solo lectura" width="220"> |

## Pruébalo

Solo necesitas Docker (Compose 2.26 o posterior):

```
DEMO_MODE=true docker compose up --wait
```

Abre <http://localhost:8080> y entra con un clic como coordinador, rescatista o administrador. La primera vez descarga unos 2,1 GB (mapa, relieve y red de caminos de los Pirineos) y tarda alrededor de 10 minutos en prepararlos.

`docker compose down` para la aplicación y conserva los datos; con `-v` los borra. Sin `DEMO_MODE` se abren también el registro y la gestión de usuarios, con las cuentas de [data/seed/README.md](data/seed/README.md).

## Qué hace

- **Misiones:** objetivo, orígenes, puntos intermedios y de reunión sobre el mapa, con lista de preparación y cierre.
- **Rutas:** varias alternativas calculadas, edición a mano, importación y exportación GPX/KML, versiones y validación.
- **Personas:** voluntariado, equipos, cursos con certificado y permisos por rol.
- **Entorno:** tiempo, luz solar y luna en el objetivo.
- En español y francés, en escritorio y móvil, manejable con teclado e instalable como aplicación.

## Cómo está hecho

```mermaid
flowchart LR
  N["Navegador<br/>React · MapLibre"] -->|HTTPS| C["Caddy<br/>web, mapa base y proxy"]
  C --> A["API<br/>NestJS"]
  A --> D[("PostgreSQL + PostGIS<br/>datos y cola de trabajos")]
  W["Worker<br/>cálculo de rutas"] --> D
  A --> G["GraphHopper<br/>red de caminos de OpenStreetMap"]
  W --> G
  A --> E["Tiempo y direcciones<br/>Open-Meteo · Nominatim"]
```

TypeScript en todo el proyecto, en un monorepo pnpm. Cuatro decisiones que lo definen:

1. **El aislamiento entre organizaciones lo impone la base de datos.** Cada petición abre su transacción con la organización, la persona y el rol, y PostgreSQL filtra las filas (*row-level security*). Si una consulta olvida un filtro, no se escapa ningún dato; el recurso de otra organización responde 404.
2. **Las versiones de una ruta no se modifican.** Editar crea otra versión y la misión fija una concreta. Lo que un rescatista lleva al monte no cambia sin que alguien lo valide.
3. **El motor de rutas está detrás de una interfaz**, elegido tras una [prueba técnica](poc/motor-rutas/README.md) entre dos candidatos con casos reales. Si se cae, las misiones y las rutas guardadas siguen disponibles.
4. **Los datos personales sensibles viven aparte y cifrados.** Documento y dirección solo salen por una operación que deja constancia de quién los leyó, y la persona puede ver ese registro.

El API se define primero en [packages/contracts](packages/contracts) (Zod); de ahí salen los tipos, el OpenAPI y el cliente. Las reglas de negocio se prueban contra una base real y los recorridos completos, con Playwright.

## Para seguir

| Quieres… | Mira |
|---|---|
| Entender qué se construye y por qué | [docs/01-vision-y-requisitos.md](docs/01-vision-y-requisitos.md) |
| Ver la arquitectura y las decisiones | [docs/04-arquitectura-y-stack.md](docs/04-arquitectura-y-stack.md) |
| Trabajar en el código | [CLAUDE.md](CLAUDE.md) (comandos, estructura y reglas) |
| Publicar u operar la demo | [infra/DESPLIEGUE.md](infra/DESPLIEGUE.md) |

Cartografía y datos: © Instituto Geográfico Nacional de España / CNIG (CC BY 4.0), © IGN Géoplateforme (Licence Ouverte 2.0), © colaboradores de OpenStreetMap (ODbL) y Copernicus DEM GLO-30.
