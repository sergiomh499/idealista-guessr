# Precio Justo · Edición Inmobiliaria

Juego web multijugador (estilo Kahoot / Jackbox) para adivinar precios reales de viviendas en España con hasta **6 personas**: pantalla TV para proyectar por **Chromecast** y apuestas secretas desde cada móvil (en Wi-Fi local, **Tailscale** o internet vía **Tailscale Funnel**).

## Características principales

- **TV / Chromecast + hasta 6 móviles:** selector de **Ciudad / Provincia** y **Municipio** en la misma pantalla (incluye los **179 municipios oficiales de la Comunidad de Madrid** y las principales ciudades de España), Compra o Alquiler, rondas y temporizador (1 minuto por defecto).
- **Anuncios reales en vivo sin API key:** consulta anuncios reales con fotos de **Fotocasa** usando códigos oficiales del INE, más importador gratuito (Bookmarklet 1 clic / JSON / manual) para añadir anuncios reales de **Idealista**.
- **Mapa interactivo (Leaflet + OpenStreetMap):** visible tanto en la pantalla TV como en el móvil de cada jugador.
- **Calculadora bidireccional de `m²` y `€/m²`** en el móvil de cada jugador, además de galería de fotos independiente y ficha completa.
- **Modo Dirección / Referencia Catastral + Tasación AVM:** consulta el **Catastro Oficial de España** (superficie construida, año, planta, coordenadas e imagen aérea PNOA) y calcula una valoración AVM ponderada por distancia Haversine, similitud de tamaño, filtrado de outliers IQR y ajustes hedónicos.
- **Control remoto desde el primer móvil:** el primer jugador en unirse puede cambiar de municipio, pasar fotos y avanzar rondas desde su móvil mientras se proyecta en Chromecast.

## Instalación y uso

```bash
npm install
npm start
```

El servidor escucha en `http://0.0.0.0:3000`.

### Jugar fuera de casa (Tailscale / Tailscale Funnel)

- **Solo dentro de tu Tailnet:** abre `http://<tu-ip-tailscale>:3000` o `http://<tu-equipo>.ts.net:3000`.
- **Abierto a amigos sin Tailscale:**

```bash
tailscale funnel --bg 3000
```

Al abrir la URL HTTPS generada por Tailscale Funnel, el código QR del lobby apunta automáticamente a esa dirección pública para que cualquier móvil se una escaneándolo.
