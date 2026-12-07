<div align="center">

<img src="public/logo.svg" alt="tasador — juego inmobiliario" width="340" />

<br /><br />

**Juego web multijugador (TV / Chromecast + hasta 6 móviles) para adivinar precios reales de viviendas en España**

![Version](https://img.shields.io/badge/Versión-v1.6.0-1B1E23)
![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)
![Socket.IO](https://img.shields.io/badge/Socket.IO-Tiempo%20Real-010101?logo=socket.io&logoColor=white)
![Leaflet](https://img.shields.io/badge/Mapa-Leaflet%20%2B%20OSM-199900?logo=leaflet&logoColor=white)
![License: MIT](https://img.shields.io/badge/Licencia-MIT-B62682)

</div>

Proyecta la pantalla de la sala en tu **TV / Chromecast** y deja que hasta **6 amigos** se unan escaneando el **código QR** desde su móvil para apostar en secreto el precio real de pisos, áticos y chalets en cualquier ciudad o municipio de España.

---

## Capturas reales de la aplicación

### Pantalla TV / Chromecast — Lobby y selección de Ciudad + Municipio
> En una sola pantalla se elige Ciudad/Provincia y Municipio (incluyendo los **179 municipios oficiales de la Comunidad de Madrid**), Compra/Alquiler, rondas y tiempo, mientras el QR permite unirse al instante.

![Lobby TV con selector de ciudad, municipio y código QR](docs/screenshots/02-tv-lobby.png)

### Ronda en directo en TV (fotos reales + mapa interactivo)
> Anuncios reales en vivo con galería de fotos, características completas, mapa de ubicación y estado de apuestas en tiempo real.

![Ronda en directo en pantalla TV con fotos reales y mapa](docs/screenshots/03-tv-round.png)

### Experiencia en móvil (detalles + calculadora `m² × €/m²`) y Revelación en TV

| Móvil del jugador (fotos, ficha y calculadora `€/m²`) | Pantalla TV — Revelación y clasificación |
| :---: | :---: |
| <img src="docs/screenshots/04-mobile-play.png" alt="Vista móvil del jugador con calculadora de m2 y precio por m2" width="290" /> | <img src="docs/screenshots/05-tv-reveal.png" alt="Pantalla TV revelando el precio real y clasificación" width="560" /> |

<details>
<summary>Ver captura de portada (selección TV vs Móvil)</summary>

![Portada de Tasador](docs/screenshots/01-landing.png)

</details>

---

## Características

- **Multijugador estilo Kahoot / Jackbox (hasta 6 jugadores):**
  - Pantalla TV optimizada para 16:9 y **Chromecast** con botón de pantalla completa.
  - Apuestas secretas desde el móvil con deslizador, teclado numérico y botones de incremento rápido.
  - El **primer móvil en entrar** recibe control remoto de la TV (cambiar ciudad/municipio, pasar fotos, iniciar partida y avanzar rondas).
  - Reconexión automática por `localStorage` si se bloquea el móvil o cambia la red.
- **Anuncios reales en vivo sin API key:**
  - Integración directa con **Fotocasa** mediante códigos oficiales del **INE** (provincia y municipio) tanto para **Compra** como para **Alquiler**.
  - **Importador gratuito de Idealista** mediante Bookmarklet de 1 clic, pegado JSON o formulario manual (priorizado automáticamente sobre la zona elegida).
  - Soporte opcional para la API oficial de Idealista (`IDEALISTA_API_KEY` / `IDEALISTA_API_SECRET`).
- **Mapa interactivo (Leaflet + OpenStreetMap):**
  - Integrado tanto en la pantalla TV como en la pestaña *Ver mapa* de cada móvil.
- **Calculadora bidireccional de `m²` y `€/m²`:**
  - Sincronización instantánea en el móvil: editar el precio total calcula el `€/m²`, y ajustar el `€/m²` recalcula el precio total de la apuesta.
- **Modo Dirección / Referencia Catastral + Tasación AVM:**
  - Consulta el **Catastro Oficial de España** (superficie construida `m²`, año de construcción, planta/puerta, coordenadas GPS, ortofoto PNOA del IGN y plano catastral).
  - **Modelo de Tasación AVM (`src/catastroService.js`):**
    1. Recolecta hasta 90 testigos reales vivos en el municipio INE exacto.
    2. Filtra outliers estadísticos mediante rango intercuartílico (**IQR Tukey 1.5×**).
    3. Pondera por **distancia espacial Haversine** (kernel Gaussiano de proximidad) y **similitud de superficie** (50% media ponderada + 50% mediana ponderada).
    4. Aplica elasticidad de tamaño y **ajustes hedónicos** (antigüedad del Catastro, planta, estado y extras: ascensor, garaje, terraza, piscina).
    5. Devuelve precio estimado, rango de confianza e índice de fiabilidad (%).
  - Permite activar **Modo sorpresa** (oculta la tasación en pantalla) o introducir un **precio real secreto** para jugar con tu propia casa.

---

## Instalación rápida

### Opción 1: Node.js

```bash
git clone https://github.com/sergiomh499/idealista-guessr.git
cd idealista-guessr
npm install
npm start
```

Abre `http://localhost:3000` en tu navegador.

### Opción 2: Docker Compose

```bash
git clone https://github.com/sergiomh499/idealista-guessr.git
cd idealista-guessr
docker compose up -d
```

---

## Jugar fuera de casa (Chromecast + Tailscale)

1. **Dentro de tu Tailnet:** abre `http://<tu-ip-tailscale>:3000` desde el móvil o portátil y proyecta en el Chromecast con *Enviar pantalla / Cast*.
2. **Con amigos que NO tienen Tailscale instalado:** publica el puerto con **Tailscale Funnel**:
   ```bash
   tailscale funnel --bg 3000
   ```
   Al abrir la URL HTTPS (`https://<tu-equipo>.ts.net`), el código QR del lobby apunta automáticamente a esa URL pública para que cualquier móvil se una escaneándolo.

---

## Estructura del proyecto

```text
├── public/
│   ├── index.html             # Vistas TV, Móvil y modales (Catastro, Idealista, Cast)
│   ├── styles.css             # Diseño responsive (16:9 TV + móvil)
│   └── app.js                 # Cliente Socket.IO, Leaflet y calculadora €/m²
├── src/
│   ├── server.js              # Express + Socket.IO + QR + detección de red
│   ├── gameEngine.js          # Motor de salas, temporizador y puntuación
│   ├── fotocasaService.js     # Anuncios reales en vivo por código INE
│   ├── catastroService.js     # Catastro Oficial + algoritmo de tasación AVM
│   ├── idealistaService.js    # Bookmarklet, importador y API oficial opcional
│   ├── spainLocations.js      # Ciudades y municipios con códigos INE
│   ├── madridMunicipalities.js# Los 179 municipios oficiales de la Comunidad de Madrid
│   └── catalog.js             # Catálogo de respaldo calibrado por €/m²
├── docs/screenshots/          # Capturas reales de TV y móvil
├── Dockerfile
├── docker-compose.yml
└── LICENSE
```

## English Summary

**Tasador** is an open-source, Jackbox/Kahoot-style **Spanish real estate price guessing party game** built with Node.js, Express, Socket.IO, and Leaflet.

- **TV / Chromecast + up to 6 phones:** Cast the shared lobby & listing gallery to a TV while players join via QR code and submit secret price guesses from their phones.
- **Live real Spanish listings (no API key):** Pulls real sale & rent listings with photos via official Spanish INE municipality codes (including all 179 Madrid municipalities), plus a 1-click Idealista browser bookmarklet importer.
- **Interactive map & `€/m²` calculator:** Built-in Leaflet/OpenStreetMap location view and two-way `m² × €/m²` calculator on every player's phone.
- **Official Spanish Catastro + AVM valuation engine:** Look up any Spanish street address or Cadastral Reference (*Referencia Catastral*) to fetch official `m²`, build year, floor, GPS coordinates, and run a spatial Haversine + IQR + hedonic Automated Valuation Model.

## Licencia

Distribuido bajo licencia [MIT](LICENSE).
