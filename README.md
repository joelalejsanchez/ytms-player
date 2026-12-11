<p align="center">
  <img src="docs/assets/banner.png" alt="Ytro" width="100%" />
</p>

<h3 align="center">High-fidelity local music player &amp; library</h3>

<p align="center">
  <a href="https://github.com/joelalejsanchez/ytms-player/releases"><strong>Descarga</strong></a>
  &nbsp;·&nbsp;
  <a href="#instalación-usuario-final"><strong>Instalación</strong></a>
  &nbsp;·&nbsp;
  <a href="https://github.com/joelalejsanchez/ytms-player/issues"><strong>Issues</strong></a>
  &nbsp;·&nbsp;
  <a href="CONTRIBUTING.md"><strong>Colaboración</strong></a>
</p>

<p align="center">
  <a href="docs/changelog.md"><img src="https://img.shields.io/badge/version-1.13.1-red.svg" alt="Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPLv3-blue.svg" alt="License: GPL-3.0" /></a>
  <a href="https://v2.tauri.app/"><img src="https://img.shields.io/badge/Tauri-v2-orange.svg" alt="Tauri v2" /></a>
  <a href="https://go.dev/"><img src="https://img.shields.io/badge/Go-1.22+-00ADD8.svg" alt="Go" /></a>
  <a href="https://www.rust-lang.org/"><img src="https://img.shields.io/badge/Rust-1.77+-black.svg" alt="Rust" /></a>
</p>

**Ytro** (paquete `ytms-player`) es un reproductor y organizador de audio local de alto rendimiento y bajo consumo, construido con **Tauri v2 (React/TypeScript + Rust/SQLite)**. Diseñado para gestionar, indexar y reproducir tus colecciones musicales privadas con streaming nativo directo desde disco, soporte para múltiples espacios de trabajo (*workspaces*) y un módulo complementario opcional para importar pistas y listas remotas mediante enlaces.

---

## Características Principales

* 🎵 **Reproductor de Música Local Nativo:** Transmisión de audio eficiente mediante HTTP 206 Partial Content directamente desde tus carpetas de música, sin saturar la memoria RAM.
* 📁 **Gestión Libre de Archivos y Workspaces:** Copia libremente tus archivos de música (`.mp3`, `.m4a`, `.opus`, etc.) dentro de la carpeta `tracks/` del espacio de trabajo; la aplicación los detecta e indexa automáticamente en su base de datos SQLite integrada.
* 📊 **Dashboard y Métricas:** Panel principal de bienvenida con estadísticas de duración acumulada, recuento de pistas, uso de almacenamiento en disco, pistas recientes y acceso rápido a playlists.
* 🎨 **Listas de Reproducción con Portadas Dinámicas:** Generación automática de carátulas para tus playlists, reproducción con un solo clic (*Quick Play*) y visualizadores de audio reactivos integrados.
* ⬇️ **Módulo Opcional de Importación Remota:** Soporte complementario para descargar pistas o playlists completas pegando enlaces de audio mediante un microservicio local en Docker.

---

## Instalación (Usuario Final)

Descarga el instalador o ejecutable correspondiente a tu sistema operativo desde la sección de **[Releases](https://github.com/joelalejsanchez/ytms-player/releases)**:

### Windows 🪟
1. Descarga el instalador oficial: formato **`.msi`** (Microsoft Installer) o **`.exe`** (Asistente de instalación).
2. Ejecuta el asistente y abre **Ytro** desde tu Menú Inicio o Escritorio.
3. Selecciona tu carpeta de música para comenzar a reproducir al instante.

### Linux 🐧
* **Ubuntu / Debian / Pop!_OS / Linux Mint:** Descarga el archivo **`.deb`** e instálalo con doble clic o con `sudo dpkg -i ytms-player_*_amd64.deb`.
* **Fedora / RHEL / openSUSE:** Descarga el archivo **`.rpm`** e instálalo con `sudo dnf install ./ytms-player-*.x86_64.rpm`.
* **Arch Linux / Universales:** Descarga el paquete universal **`.AppImage`**, dale permisos de ejecución (`chmod +x ytms-player_*.AppImage`) y ejecútalo directamente.

---

## Módulo Opcional: Microservicio de Descargas (Docker)

> [!NOTE]
> **El reproductor no requiere Docker para escuchar tu música local.**  
> Puedes copiar tus canciones directamente a tu carpeta de música y reproducirlas de inmediato.

Si además deseas importar música remotamente pegando enlaces de listas o canciones, puedes levantar el microservicio complementario en segundo plano:

1. Asegúrate de tener **Docker Desktop** (en Windows/macOS) o **Docker** activo (en Linux).
2. Desde la terminal en la raíz del proyecto:
   ```bash
   docker compose up -d
   ```

#### Solución de problemas con `yt-dlp` o `ffmpeg`

Si las descargas, búsquedas o conversiones de audio comienzan a fallar (frecuente cuando YouTube modifica sus mecanismos internos o cuando alguna librería del contenedor queda desactualizada), sigue estos pasos en orden:

1. **Verifica si existe una versión nueva del proyecto** en **[Releases](https://github.com/joelalejsanchez/ytms-player/releases)** y actualiza el repositorio si hay cambios recientes en la API.
2. **Reconstruye la imagen Docker sin caché** para descargar las versiones más recientes de `yt-dlp` y `ffmpeg` (evitando reutilizar capas cacheadas):
   ```bash
   docker compose build --no-cache
   docker compose up -d
   ```
3. **Abre una Issue si el problema persiste**, utilizando la plantilla **[Error de descargas (`yt-dlp` / `ffmpeg`)](https://github.com/joelalejsanchez/ytms-player/issues/new?template=ytdlp-ffmpeg-error.yml)** e incluyendo los logs del contenedor (`docker compose logs --tail=100 ytms-player-backend`).

---

### Integraciones Remotas Opcionales (OAuth / Cookies)

> [!NOTE]
> **Ytro no requiere cuentas externas para funcionar al 100%.**  
> Puedes organizar, copiar carpetas locales, crear listas y reproducir toda tu música sin iniciar sesión.

* **Sincronización remota (Opcional):** Si deseas sincronizar Likes con cuentas externas, consulta la [Guía Opcional de Configuración (`docs/setup-gcp.md`)](docs/setup-gcp.md).
* **Gestión de Cookies de Sesión (`cookies.txt`) (Opcional):** Solo si utilizas el microservicio complementario para respaldar contenido con restricciones de sesión, puedes importar tu archivo `.txt` directamente en la pestaña *Configuración* de la aplicación.

---

## ¿Quieres Realizar Modificaciones o Colaborar? (Guía Técnica)

Si deseas modificar el código fuente, agregar nuevas funcionalidades o colaborar con el proyecto, consulta nuestras guías técnicas y de desarrollo:

* 🤝 **[Guía de Contribución y Buenas Prácticas (`CONTRIBUTING.md`)](CONTRIBUTING.md):** Estándares de desarrollo, optimización de rendimiento (React/Rust/Go), formato de commits atómicos y pre-flight checks.
* 🐧 **[Guía de Desarrollo en Linux (`docs/setup-linux.md`)](docs/setup-linux.md):** WebKitGTK 4.1, Rustup, Node.js y compilación local.
* 🪟 **[Guía de Desarrollo en Windows (`docs/setup-windows.md`)](docs/setup-windows.md):** Visual Studio C++ Build Tools, WebView2, Rustup (MSVC) y Docker Desktop WSL2.

### Automatización Multiplataforma con Just

El monorepo utiliza **[Just](https://github.com/casey/just)** ([https://just.systems](https://just.systems)) como orquestador de tareas universal (reemplazo moderno y multiplataforma de Make compatible con Windows, Linux y macOS):

```bash
just dev         # Inicia la aplicación en modo desarrollo con Hot-Reload
just check       # Ejecuta fmt-check + lint + test en Go, Rust y React
just build       # Compila el ejecutable nativo de desarrollo
just release     # Genera el ejecutable de producción en /release/
just docker-up   # Construye y levanta el microservicio en Docker
just docker-down # Detiene el microservicio en Docker
```

*(En Linux también se mantiene compatibilidad con `make dev`, `make check`, `make release`, etc.)*.

---

## Documentación Adicional

- [Guía de Contribución (`CONTRIBUTING.md`)](CONTRIBUTING.md): Pautas de colaboración, formato de commits y rendimiento.
- [Registro de Cambios (`docs/changelog.md`)](docs/changelog.md): Historial cronológico de versiones y novedades.
- [Backlog e Ideas Futuras (`docs/backlog.md`)](docs/backlog.md): Roadmap técnico y mejoras planificadas.
- [Especificación de Diseño de Software (`docs/sdd.md`)](docs/sdd.md): Arquitectura detallada, diagramas de secuencia y contratos de API.
