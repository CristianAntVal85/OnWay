# Publicar y operar la demo de OnWay

Guía para el servidor de la demo pública (H7). La pila local está en [README.md](README.md). Todo se ha ensayado en local (ver «Ensayo»); lo que depende del servidor real está marcado como **pendiente**.

## Qué hace falta

- Un servidor Linux con 8 GB de RAM, 4 vCPU y unos 20 GB libres (doc 04 §11.1), con Docker (Compose 2.26 o posterior), `git` y `gpg`.
- Un dominio con un registro **A** hacia el servidor. **No publiques un registro AAAA**: por IPv6, Docker entrega todas las visitas con la dirección de su propia red y el límite de inicios de sesión por IP sería uno solo para todo el mundo.
- Los puertos 22, 80 y 443 abiertos (el 443 también en UDP, para HTTP/3), y ninguno más.
- Las imágenes publicadas: las sube el trabajo `publish` del CI con cada cambio en `main`. La primera vez hay que hacer públicos los cinco paquetes `onway-*` en GitHub (Packages → Package settings → Change visibility).

## Primera instalación

Como `root`:

```
useradd --create-home --groups docker onway
install -d -o onway -g onway /opt/onway /etc/onway /var/backups/onway
sudo -u onway git clone https://github.com/CristianAntVal85/OnWay.git /opt/onway
```

`/etc/onway/onway.env` (fuera del repositorio; lo leen todos los scripts):

```
SITE_ADDRESS=demo.example.org
NOMINATIM_CONTACT=contacto@example.org
ONWAY_BACKUP_PASSPHRASE_FILE=/etc/onway/backup-passphrase
```

La frase de las copias, que también hay que guardar fuera del servidor:

```
sudo -u onway sh -c 'umask 077; head -c 32 /dev/urandom | base64 > /etc/onway/backup-passphrase'
```

Desde `/opt/onway`, como `onway`: despliega el último commit publicado. La primera vez descarga ~2,1 GB de mapas y prepara el motor de rutas, así que tarda bastante más que las siguientes.

```
infra/scripts/deploy.sh origin/main
infra/scripts/backup.sh --secrets ~/onway-secrets.gpg     # llévatelo a otro sitio
```

Y el reinicio nocturno, como `root`:

```
cp /opt/onway/infra/systemd/onway-demo-reset.* /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now onway-demo-reset.timer
```

## Desplegar y volver atrás

```
infra/scripts/deploy.sh <commit>
```

Pone el repositorio en ese commit, descarga sus imágenes, levanta la pila y pasa `smoke.sh` por la dirección pública. **Volver atrás es el mismo comando con el commit anterior**, que el script escribe al terminar y si algo falla. Si las imágenes no existen, no toca nada. Las migraciones solo añaden, así que el código anterior funciona con la base más nueva.

Si el humo falla porque los visitantes han cambiado los datos de la semilla, `infra/scripts/demo-reset.sh` y repetir.

Para usar `docker compose` a mano (`ps`, `logs`…) o repetir el humo (`infra/scripts/smoke.sh https://<dominio>`), carga antes el entorno: `. infra/scripts/prod-env.sh`.

## Reinicio nocturno

Las misiones y rutas de la demo son las de `data/seed/public-demo`. La semilla solo añade: tras un despliegue que las cambie, `infra/scripts/demo-reset.sh` quita las anteriores (o se espera al reinicio de la noche).

`demo-reset.sh` borra los volúmenes `db-data` y `files` y vuelve a sembrar; conserva las claves, el mapa y los datos del motor. Cierra todas las sesiones y la demo no responde durante cerca de un minuto. Se niega si la pila no está en modo demostración. Corre a las 04:00 (hora de Madrid); un fallo aparece en `systemctl --failed` y `journalctl -u onway-demo-reset`.

## Copia y restauración

```
infra/scripts/backup.sh /var/backups/onway              # base y archivos, cifrados: onway-<fecha>/
infra/scripts/restore.sh /var/backups/onway/onway-<fecha> [onway-secrets.gpg]
```

- La restauración solo funciona en una **pila vacía** (sin los volúmenes `db-data` y `files`) y comprueba la copia antes de crear nada. En una máquina nueva necesita además el archivo de claves; en la misma, usa las que ya hay. En los dos casos se niega si no son las claves con las que se hizo la copia.
- **Las claves van aparte** de las copias: sin ellas no se leen el documento ni la dirección de los perfiles, y con las dos cosas juntas el cifrado no protege nada.
- No hay copia externa diaria (recorte aceptado en D-36): los datos son ficticios y se rehacen cada noche.

## HTTPS

Caddy pide y renueva solo el certificado de `SITE_ADDRESS` y redirige el puerto 80. El certificado vive en el volumen `caddy-data`: no lo borres, Let's Encrypt limita cuántos emite por semana. HSTS es de un año y el navegador lo recuerda: el dominio no puede volver a HTTP. Cabeceras y rutas están en `site.caddy`, compartido con la pila local.

## Detrás de otro proxy (un equipo en casa y un VPS de entrada)

Para cuando la pila corre en una máquina sin puertos abiertos a Internet. El VPS pone el dominio, el HTTPS y el certificado con su propio Caddy, y pasa las visitas por un túnel WireGuard:

```
visitante ──HTTPS──> Caddy del VPS (10.8.0.1) ──WireGuard──> Caddy de OnWay (10.8.0.2:80) ──> API
```

Las direcciones son de ejemplo. Cambia respecto a «Qué hace falta»: el registro **A** apunta al VPS (sigue sin publicarse un AAAA) y la máquina de OnWay no abre los puertos 80 ni 443 a nadie.

**1. Túnel.** En las dos máquinas, como `root`: `apt install wireguard` y un par de claves (`umask 077; wg genkey | tee /etc/wireguard/private.key | wg pubkey`). La privada no sale de su máquina.

`/etc/wireguard/wg0.conf` en el VPS, con el puerto 51820/UDP abierto en su cortafuegos:

```
[Interface]
Address = 10.8.0.1/24
ListenPort = 51820
PrivateKey = <privada del VPS>

[Peer]
PublicKey = <pública del equipo de casa>
AllowedIPs = 10.8.0.2/32
```

Y en el equipo de casa. `PersistentKeepalive` mantiene abierto el paso por el router; `Endpoint` lleva la IP y no un nombre, para que el túnel arranque aunque el DNS todavía no responda:

```
[Interface]
Address = 10.8.0.2/24
PrivateKey = <privada del equipo de casa>

[Peer]
PublicKey = <pública del VPS>
Endpoint = <IP pública del VPS>:51820
AllowedIPs = 10.8.0.1/32
PersistentKeepalive = 25
```

En las dos: `chmod 600 /etc/wireguard/wg0.conf` y `systemctl enable --now wg-quick@wg0`. Desde casa, `ping 10.8.0.1` tiene que responder.

**2. Docker después del túnel**, en el equipo de casa. Si Docker arranca antes, la dirección 10.8.0.2 aún no existe y `web` no se levanta tras un reinicio. `systemctl edit docker`:

```
[Unit]
Wants=wg-quick@wg0.service
After=wg-quick@wg0.service
```

Si el túnel falla al arrancar, Docker arranca igual y `web` se queda parado: arregla el túnel y `systemctl restart docker`.

**3. OnWay.** La primera instalación es la de arriba, con tres líneas más en `/etc/onway/onway.env`:

```
COMPOSE_FILE=compose.yml:infra/compose.prod.yml:infra/compose.proxy.yml
EDGE_PROXY_ADDRESS=10.8.0.1
ONWAY_BIND_ADDRESS=10.8.0.2
```

**4. Caddy del VPS.** Un bloque más, y recargar. Si ese Caddy corre en Docker, el tráfico tiene que salir con la dirección 10.8.0.1 (lo normal con el enmascaramiento de Docker):

```
demo.example.org {
	reverse_proxy 10.8.0.2:80
}
```

Haz el paso 4 antes de `deploy.sh`: el humo entra por la dirección pública.

- OnWay solo acepta visitas de `EDGE_PROXY_ADDRESS` (las demás reciben 403) y solo de ella cree la IP del visitante. Un 403 en todas las páginas significa que el VPS llega con otra dirección: `docker compose logs web`.
- Las direcciones del túnel tienen que ser privadas (10.x, 172.16–31.x o 192.168.x). Con otras, como las 100.64.x de Tailscale, la API no reconoce al proxy y todos los visitantes comparten el límite de inicios de sesión.
- No se puede volver con `deploy.sh` a un commit anterior a `compose.proxy.yml`: se niega diciendo que no puede descargar las imágenes y no cambia nada.
- El VPS no debe confiar en el `X-Forwarded-For` de los visitantes: es lo que hace Caddy si no se le configura `trusted_proxies`.
- `infra/tests/edge-proxy.sh` lo prueba con contenedores desechables; lo pasa el CI.

## Vigilancia

Un comprobador externo gratuito sobre `https://<dominio>/api/v1/health` cada 5 minutos (**pendiente**, T10). Los registros de cada servicio rotan (3 archivos de 10 MB).

## Ensayo (2026-12-27)

En local, con un registro de imágenes propio, el repositorio del «servidor» en un clon aparte, `SITE_ADDRESS=localhost` (Caddy firma con su CA interna) y los datos sintéticos de `compose.e2e.yml`. Se repite con un `ONWAY_ENV_FILE` que fije `SITE_ADDRESS`, `ONWAY_REGISTRY`, `ONWAY_PUBLIC_HTTP_PORT`, `ONWAY_PUBLIC_HTTPS_PORT`, `ONWAY_PUBLIC_URL`, `COMPOSE_PROJECT_NAME` y `COMPOSE_FILE`, y `CURL_CA_BUNDLE` con la CA de Caddy.

| Qué | Resultado |
|---|---|
| Commit sin imágenes publicadas | Se niega y deja en marcha lo que había |
| Versión 1 → versión 2 → versión 1 | `smoke.sh` en verde en cada paso |
| Recrear Caddy | Mismo certificado (mismo número de serie) |
| Límite de inicios de sesión con `X-Forwarded-For` falso | 429 igual en la petición 21 |
| Reinicio | 22 s; datos y archivos del visitante borrados, sesión anterior 401, humo en verde |
| Reinicio sin modo demostración (en la configuración o en la API en marcha) | Se niega y no borra nada |
| Restaurar en una pila vacía, con sus claves | unos 30 s; humo en verde, documento de la semilla descifrado; permisos, políticas y *triggers* idénticos |
| Restaurar sobre una pila con datos, sin claves, con otras claves, con otra frase o con la copia dañada | Se niega y no deja nada a medias |

**Sin comprobar hasta tener servidor:** el túnel WireGuard y el arranque tras reiniciar la máquina, el certificado de Let's Encrypt, la publicación en GHCR y el temporizador de systemd (solo validado con `systemd-analyze verify`).
