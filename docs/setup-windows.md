# Guía de Desarrollo y Puesta en Marcha en Windows (`docs/setup-windows.md`)

Esta guía detalla el entorno de desarrollo necesario para compilar, probar y modificar **ytms-player** en Windows 10 y Windows 11.

---

## 1. Dependencias del Sistema

### 1.1 Microsoft Visual Studio C++ Build Tools
Rust en Windows requiere las herramientas de compilación de C++ (MSVC):
1. Descarga el instalador de [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/).
2. En el instalador, selecciona la carga de trabajo **"Desarrollo para el escritorio con C++"** (*Desktop development with C++*).
3. Asegúrate de incluir el *SDK de Windows 10 o 11* y pulsa **Instalar**.

### 1.2 Microsoft Edge WebView2
WebView2 es el motor de renderizado de Tauri en Windows. Viene preinstalado de fábrica en Windows 10 (actualizado) y Windows 11. Si no lo tienes, puedes instalar el [WebView2 Runtime Evergreen](https://developer.microsoft.com/microsoft-edge/webview2/).

### 1.3 Rustup (Toolchain MSVC)
Instala el compilador oficial de Rust para Windows:
1. Descarga y ejecuta [rustup-init.exe](https://rustup.rs/).
2. Selecciona la instalación por defecto con el toolchain `stable-x86_64-pc-windows-msvc`.

### 1.4 Node.js LTS
Descarga e instala [Node.js LTS (v20 o superior)](https://nodejs.org/).

### 1.5 Docker Desktop
1. Instala [Docker Desktop para Windows](https://www.docker.com/products/docker-desktop/).
2. Durante la instalación, marca la opción recomendada: **Use WSL 2 instead of Hyper-V**.
3. Inicia Docker Desktop y espera a que el servicio esté en estado *Running*.

---

## 2. Instalación de Just (Task Runner Multiplataforma)

En Windows utilizamos **[Just](https://github.com/casey/just)** como reemplazo nativo de Make:
- Sitio oficial: [https://just.systems](https://just.systems)
- Repositorio oficial: [https://github.com/casey/just](https://github.com/casey/just)

Puedes instalarlo desde PowerShell con cualquiera de estos comandos:

```powershell
# Opción A (Recomendada con Winget):
winget install Casey.Just

# Opción B (Con Cargo):
cargo install just

# Opción C (Con Chocolatey o Scoop):
choco install just
# o
scoop install just
```

Verifica la instalación en PowerShell:
```powershell
just --version
```

---

## 3. Puesta en Marcha del Microservicio (Docker)

Desde la raíz del proyecto en PowerShell o CMD:

```powershell
just docker-up
# O directamente:
docker compose up -d --build
```

> [!NOTE]
> **Mapeo del Espacio de Trabajo (Workspace):**  
> Por defecto, `docker-compose.yml` mapea la carpeta de música del usuario (`%USERPROFILE%\Music` en Windows, `~/Music` en Linux) hacia `/app/workspace` en el contenedor. Esto permite que cualquier subcarpeta creada dentro de Música funcione de forma transparente como espacio de trabajo.
> Si utilizas una carpeta en otra unidad de disco (por ejemplo `D:\MiMusica`), define la variable antes de iniciar:
> ```powershell
> $env:YTMS_PLAYER_WORKSPACE_HOST = "D:\MiMusica"
> docker compose up -d
> ```
> O configúrala en un archivo `.env` en la raíz del repositorio.

> [!TIP]
> **Monitoreo de Logs en Tiempo Real:**  
> Puedes inspeccionar el progreso de descargas, resolución de rutas y conversión de FFmpeg en cualquier momento mediante:
> ```powershell
> docker compose logs -f ytms-player-backend
> ```

> [!TIP]
> **Gestión de Cookies de YouTube (`cookies.txt`):**  
> Para descargar contenido con restricción de edad o evitar bloqueos antibot de YouTube, exporta las cookies de tu navegador en formato Netscape (`cookies.txt`). No necesitas copiar archivos manualmente en el repositorio:
> 1. Abre la aplicación de escritorio y ve a **Ajustes del Espacio de Trabajo** (icono de engranaje).
> 2. En el panel de **Cookies**, haz clic en **Importar cookies.txt**.
> 3. La aplicación almacena la copia maestra en `%APPDATA%\com.ytms-player.desktop\cookies.txt` y la sincroniza automáticamente con el espacio de trabajo activo (`workspace\cookies.txt`), donde el microservicio de Docker la consume directamente.

> [!WARNING]
> **Mantenimiento y solución de errores (`yt-dlp` / `ffmpeg`):**  
> YouTube actualiza frecuentemente sus firmas y mecanismos de protección antibot. Si las descargas o conversiones comienzan a fallar por errores de `yt-dlp` o `ffmpeg`:
> 1. Verifica primero en **[Releases](https://github.com/joelalejsanchez/ytms-player/releases)** si existe una versión más reciente del proyecto.
> 2. Si ya estás en la última versión, reconstruye la imagen sin caché para actualizar las librerías internas del contenedor (`yt-dlp` y `ffmpeg`):
>    ```powershell
>    docker compose build --no-cache
>    docker compose up -d
>    ```
> 3. Si el problema persiste, abre una issue usando la plantilla **[Error de descargas (`yt-dlp` / `ffmpeg`)](https://github.com/joelalejsanchez/ytms-player/issues/new?template=ytdlp-ffmpeg-error.yml)** adjuntando los logs de `docker compose logs --tail=100 ytms-player-backend`.

---

## 4. Ejecución en Modo Desarrollo

Instala las dependencias de Node.js:
```powershell
cd tauri-app
npm install
cd ..
```

Inicia la aplicación con recarga en caliente (Hot-Reload):
```powershell
just dev
```

---

## 5. Pruebas y Control de Calidad

Ejecuta las pruebas y linters en todo el monorepo (Go, Rust y React):
```powershell
just check
```

---

## 6. Compilación y Generación del Instalador (.msi / .exe)

En Windows no se requieren scripts manuales de accesos directos. Al compilar con Tauri, el sistema empaqueta un instalador nativo que registra el programa en el Menú Inicio, en el Escritorio y en *Agregar o quitar programas*:

```powershell
cd tauri-app
npm run tauri build
```

El instalador quedará listo en:
`tauri-app/src-tauri/target/release/bundle/msi/` o `/nsis/`.
Al hacer doble clic en el instalador, la app se instalará en Windows de forma estándar.
