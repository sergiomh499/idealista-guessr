# Changelog

Todos los cambios relevantes de **Tasador** se documentan en este archivo siguiendo [Semantic Versioning](https://semver.org/).

## [1.8.1] - 2026-12-07

### Corregido
- **Android TV 1080p (`960×540` CSS px) 100% en una sola vista sin scroll:** reglas `body.android-tv` movidas al final de la hoja de estilos para no activar nunca el breakpoint móvil, foco inicial directo en *Provincia* (logo excluido del foco), chips táctiles para los toggles y ajuste limpio de Lobby, Ronda, Revelación y Podio.

## [1.8.0] - 2026-12-07

### Mejorado
- **UI de Android TV 10-foot Anti-Slop:** lobby y rondas encajados en `100vh` sin scroll vertical, foco arquitectónico limpio (sin neones excesivos) y selector de 2 columnas con **salto alfabético A–Z con Izquierda/Derecha**.
- **Ordenación estrictamente alfabética A–Z** en todas las listas (52 provincias, 8.124 municipios y todos los barrios).
- **Cobertura completa de barrios:** escaneo de hasta 6 páginas en vivo (180 anuncios) fusionado con el catálogo oficial de barrios y distritos de Madrid, Parla, Barcelona y Valencia.

## [1.7.0] - 2026-12-07

### Mejorado
- **Interfaz 100% navegable con mando a distancia en Android TV:** motor de navegación espacial 2D (`Arriba/Abajo/Izquierda/Derecha/OK/Atrás`), anillo de foco gigante fucsia+lima visible desde el sofá, selector de listas a pantalla completa para Provincia/Municipio/Barrio/Modo y limpieza de controles de escritorio en la TV.
- **Actualizaciones OTA estables:** firma fija en `debug.keystore` para que todas las versiones futuras se actualicen en 1 clic desde la propia TV.

## [1.6.0] - 2026-12-07

### Añadido
- **Modo "España Aleatoria":** mezcla pisos reales de las 52 provincias de España en la misma partida.
- **Modo "Duelo relámpago: ¿Cuál es más caro?":** dos viviendas reales cara a cara (Opción A vs Opción B) en la TV y votación rápida desde los móviles.
- **Modo "Reto Diario" (1 jugador, estilo Wordle):** 5 viviendas fijas cada día para todo el mundo con botón de **Copiar resultado para WhatsApp** (`🟩🟨🟥`).
- **Palmarés persistente dentro de la propia Android TV (`LeaderboardStore.kt`)** + botón manual **Buscar actualización** en la barra superior de la TV.
- **Wake Lock en móvil:** evita que la pantalla del teléfono se apague a mitad de ronda mientras jugáis.

## [1.5.0] - 2026-12-07

### Añadido
- **Auto-actualizador integrado en la app de Android TV (`AppUpdater.kt`):** comprueba automáticamente GitHub Releases al iniciar, muestra un aviso en pantalla cuando hay una nueva versión disponible, descarga el `.apk` con progreso en directo y abre el instalador nativo del sistema mediante `FileProvider`.

## [1.4.0] - 2026-12-06

### Añadido
- **Avatares/accesorios personalizables al entrar:** cada jugador elige accesorio (*Clásico*, *Casco obra*, *Gafas sol*, *Chistera*, *Boina*, *Gorra*) que aparece en su mini-personaje del podio.
- **Filtros de partida en el lobby:** opción *Excluir okupados / nuda propiedad* y filtro de tipo de vivienda (*Todas*, *Solo pisos / áticos*, *Solo casas / chalets*).
- **Palmarés histórico del grupo (`data/leaderboard.json`):** guarda automáticamente victorias, partidas jugadas, récord de puntuación y mejor `%` de acierto en el botón *Palmarés*.
- **App de Android TV sincronizada a v1.4.0:** incluye ya hasta 20 jugadores, barrios dinámicos, avatares, filtros, modo *Sin pasarse*, *Final x2*, bonus de velocidad, alertas de ocupación, podio con mini-personajes + confeti y reacciones en directo.

## [1.3.0] - 2026-12-06

### Añadido
- **6 fuentes reales de viviendas en vivo sin API key** consultadas en paralelo e intercaladas en cada partida: **Fotocasa**, **Pisos.com**, **Tecnocasa**, **Redpiso**, **Globaliza** y **ThinkSpain** (además del importador de **Idealista** y el modo **Catastro Oficial + AVM**).

## [1.2.0] - 2026-12-06

### Añadido
- **Hasta 20 jugadores simultáneos** (web y Android TV) con 20 colores distintos y rejillas con scroll suave.
- **Buscador instantáneo de municipios** para filtrar cualquiera de los 8.124 municipios de España al instante en TV y móvil.
- **Nuevos modos de juego:** *El Precio Justo (sin pasarse)* (0 puntos si te pasas del precio real) y **Ronda Final x2** (doble puntuación en el último piso).
- **Efectos de sonido en la TV (Web Audio API):** tic-tac en los últimos 5s, aviso al recibir apuesta, acorde de revelación y fanfarria en el podio (con botón *Sonido ON/OFF*).
- **Reacciones en directo desde el móvil** durante la revelación (*¡Vaya robo!*, *¡Chollo!*, *¡Clavado!*, *Ni loco*) con burbujas flotantes en la TV.
- **Humor inmobiliario en podio y premios:** *Especulador Supremo*, *Fondo Buitre Honorífico*, *Dedo de Arras*, *Inflador de Burbujas*, *El de "te doy 50k en mano"*, *Ciego de Ladrillo* e *Hipoteca a 99 años*.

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
