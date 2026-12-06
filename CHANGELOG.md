# Changelog

Todos los cambios relevantes de **Tasador** se documentan en este archivo siguiendo [Semantic Versioning](https://semver.org/).

## [1.0.0] - 2026-12-06

### Añadido
- **Motor multijugador en tiempo real (hasta 6 jugadores):** pantalla TV/Chromecast 16:9 con código QR local + apuestas secretas desde móvil y control remoto de la TV para el primer jugador conectado.
- **Cobertura completa de España:** las **52 provincias**, los **8.124 municipios oficiales (INE)** y **selector dinámico de barrios/distritos** en vivo en la misma pantalla.
- **Anuncios reales en vivo sin API key:** integración directa con Fotocasa (Compra y Alquiler, hasta 8 fotos reales y coordenadas GPS) + importador gratuito de Idealista (Bookmarklet 1 clic, JSON y formulario manual).
- **Mapa interactivo (Leaflet + OpenStreetMap)** en la pantalla TV y en la pestaña *Ver mapa* de cada móvil.
- **Calculadora bidireccional de `m²` y `€/m²`** y galería de fotos independiente en el móvil de cada jugador.
- **Modo Dirección / Referencia Catastral + Tasación AVM:** consulta al Catastro Oficial de España (superficie construida, año, planta, coordenadas, ortofoto PNOA) y algoritmo AVM con filtrado de outliers (IQR), ponderación espacial Haversine, similitud de superficie y ajustes hedónicos.
- **App autónoma para Android TV / Google TV (`android-tv/`):** servidor Ktor HTTP + WebSocket embebido en la propia tele (0 Tailscale, 0 servidor externo) + workflow de GitHub Actions para compilar el `.apk`.
- **Branding, Docker y SEO:** logo vectorial `tasador.`, `Dockerfile`, `docker-compose.yml`, capturas reales TV/móvil, Social Preview `1280×640` y licencia MIT.
