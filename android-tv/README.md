# Tasador para Android TV (Modo autónomo sin Tailscale)

Aplicación nativa para **Android TV / Google TV / Chromecast con Google TV / Xiaomi Box / Nvidia Shield** que embebe su propio servidor HTTP + WebSocket (Ktor) dentro de la tele:

- **Sin Tailscale y sin servidor externo:** al abrir la app en la TV, levanta el servidor en la red Wi-Fi local de esa casa (`http://<IP-de-la-TV>:3000`), crea la sala automáticamente y muestra el código QR gigante.
- **Hasta 6 móviles en la misma Wi-Fi:** cualquier amigo escanea el QR con la cámara de su móvil y juega desde el navegador sin instalar nada.
- **Anuncios reales en vivo:** consulta anuncios reales con fotos de Fotocasa directamente desde la TV (incluye los 179 municipios de Madrid y las principales ciudades de España), con respaldo offline automático.
- **Mando D-Pad + Control remoto desde el primer móvil:** las flechas del mando pasan las fotos en la TV y el primer móvil conectado puede elegir ciudad/municipio, empezar y avanzar rondas.

## Descargar el `.apk` compilado automáticamente

Cada push a `main` ejecuta el workflow **Build Android TV APK** en GitHub Actions y genera el archivo descargable `tasador-android-tv-apk` en la pestaña **Actions** del repositorio.

## Compilar localmente (opcional)

Requiere JDK 17 y Android SDK (API 34):

```bash
cd android-tv
gradle assembleDebug
# APK generado en: app/build/outputs/apk/debug/app-debug.apk
```

## Instalar en Android TV / Google TV

- **Por ADB (red local):**
  ```bash
  adb connect <IP-DE-TU-TV>:5555
  adb install -r app-debug.apk
  ```
- **Sin PC:** copia `app-debug.apk` en un pendrive o descárgalo con la app *Downloader* / *Send Files to TV* en tu Android TV.
