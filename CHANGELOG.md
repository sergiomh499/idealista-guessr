# Changelog

Todos los cambios relevantes de **Tasador** se documentan en este archivo siguiendo [Semantic Versioning](https://semver.org/).

## [1.1.0] - 2026-12-06

### Añadido
- **Podio final animado con mini personajes SVG y confeti:** personajes personalizados con el color de cada jugador (corona y gafas para el #1, medalla de plata para el #2, bronce para el #3) + lanzamiento de confeti al terminar la partida.
- **Premios y estadísticas finales de partida:** *Ojo de Águila*, *El Más Rápido*, *El Más Optimista*, *El Regateador* y resumen del mercado jugado (precio medio, vivienda más cara y más barata).
- **Bonus de velocidad configurable:** hasta `+100 pts` extra por responder más rápido (solo cuando el acierto está dentro del 30% de error), con registro de tiempo medio por jugador.
- **Alertas automáticas de situación legal/ocupacional:** detección destacada de **Okupado / Sin posesión**, **Nuda propiedad**, **Cesión de remate / Subasta** y **Con inquilino / Alquilado** en TV y móvil.
- **Descripciones completas desplegables:** texto íntegro del anuncio con botón *Leer descripción completa / Ocultar* en TV y móvil.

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
