use std::path::PathBuf;
use std::sync::Arc;

use tauri::State;

use crate::application::{
    download_sync_usecases, playlist_usecases, track_usecases, workspace_usecases,
};
use crate::domain::entities::{
    AppSettings, DownloadCommandInput, DownloadHistoryEntry, HealthStatusDto, IntegrityReport,
    LikeSyncResponseDto, LogEntryPayload, MicroserviceDownloadItem, MicroserviceDownloadResponse,
    NewTrack, OAuthStatusDto, Playlist, PlaylistPreviewDto, PlaylistWithTracks,
    SearchResultItemDto, Track, WorkspaceInfo,
};
use crate::domain::errors::{validate_youtube_id, DomainError, DomainResult};
use crate::domain::ports::{MicroserviceClientPort, TrackRepository, WorkspaceManagerPort};
use crate::infrastructure::go_microservice_client::GoMicroserviceClient;
use crate::infrastructure::sqlite_repository::SqliteWorkspaceStore;
use crate::interfaces::state::{ActiveWorkspaceContext, AppState};

/// Selecciona, inicializa o valida un directorio como Workspace de ytms-player (SDD 3.1 - 3.3).
#[tauri::command]
pub fn select_workspace(path: String, state: State<'_, AppState>) -> DomainResult<WorkspaceInfo> {
    let root_path = PathBuf::from(path.trim());
    let _initial_info = state.workspace_manager.initialize_or_validate(&root_path)?;
    let store = Arc::new(SqliteWorkspaceStore::open(&root_path)?);

    let info = workspace_usecases::initialize_workspace(
        &root_path,
        &state.workspace_manager,
        store.as_ref(),
    )?;

    let mut guard = state
        .workspace
        .write()
        .map_err(|e| DomainError::PersistenceError(format!("Workspace write lock error: {e}")))?;

    *guard = Some(ActiveWorkspaceContext {
        root_path: root_path.clone(),
        store,
    });

    let current_url = state.microservice_client().map_or_else(
        |_| "http://127.0.0.1:8080".to_string(),
        |c| c.base_url().to_string(),
    );
    let _ = state
        .settings_store
        .record_workspace_opened(&root_path, &current_url);

    // Sincronizar automáticamente cookies maestras desde AppData hacia el workspace para Docker
    let _ = state.settings_store.sync_cookies_to_workspace(&root_path);

    Ok(info)
}

/// Obtiene la información del Workspace actualmente seleccionado, si existe.
#[tauri::command]
pub fn get_workspace_info(state: State<'_, AppState>) -> DomainResult<Option<WorkspaceInfo>> {
    let guard = state
        .workspace
        .read()
        .map_err(|e| DomainError::PersistenceError(format!("Workspace read lock error: {e}")))?;

    let Some(ctx) = guard.as_ref() else {
        return Ok(None);
    };

    let mut info = state
        .workspace_manager
        .initialize_or_validate(&ctx.root_path)?;
    let all_tracks = ctx.store.get_all_tracks()?;
    let missing_tracks = ctx.store.get_missing_tracks()?;

    info.total_tracks = all_tracks.len();
    info.missing_tracks = missing_tracks.len();
    Ok(Some(info))
}

/// Ejecuta la verificación de integridad entre SQLite y los archivos físicos en `/tracks` (SDD 3.5).
#[tauri::command]
pub async fn verify_integrity(state: State<'_, AppState>) -> DomainResult<IntegrityReport> {
    let ctx = state.active_workspace()?;
    let root_path = ctx.root_path.clone();
    let manager = state.workspace_manager.clone();
    let store = ctx.store.clone();

    tokio::task::spawn_blocking(move || {
        workspace_usecases::verify_workspace_integrity(&root_path, &manager, store.as_ref())
    })
    .await
    .map_err(|e| {
        DomainError::MicroserviceError(format!("Integrity verification task failed: {e}"))
    })?
}

/// Lista todos los tracks del Workspace activo.
#[tauri::command]
pub fn get_tracks(state: State<'_, AppState>) -> DomainResult<Vec<Track>> {
    let ctx = state.active_workspace()?;
    track_usecases::list_all_tracks(ctx.store.as_ref())
}

/// Lista los tracks cuyos archivos físicos están extraviados (`is_missing = 1`, SDD 3.5).
#[tauri::command]
pub fn get_missing_tracks(state: State<'_, AppState>) -> DomainResult<Vec<Track>> {
    let ctx = state.active_workspace()?;
    track_usecases::list_missing_tracks(ctx.store.as_ref())
}

/// Registra o actualiza manualmente un track en SQLite verificando su existencia en disco.
#[tauri::command]
pub fn register_track(input: NewTrack, state: State<'_, AppState>) -> DomainResult<Track> {
    let ctx = state.active_workspace()?;
    track_usecases::register_or_update_track(
        &ctx.root_path,
        input,
        &state.workspace_manager,
        ctx.store.as_ref(),
    )
}

/// Persiste en SQLite un ítem cuya descarga asíncrona por SSE ha concluido.
#[tauri::command]
pub fn confirm_sse_download(
    item: MicroserviceDownloadItem,
    target_playlist_id: Option<i64>,
    skip_playlist: Option<bool>,
    state: State<'_, AppState>,
) -> DomainResult<Track> {
    let ctx = state.active_workspace()?;
    download_sync_usecases::persist_single_downloaded_item(
        &ctx.root_path,
        &item,
        target_playlist_id,
        skip_playlist.unwrap_or(false),
        &state.workspace_manager,
        ctx.store.as_ref(),
        ctx.store.as_ref(),
    )
}

/// Obtiene la previsualización de una playlist o mix sin descargar los audios (SDD 6.1).
/// Soporta paginación remota por rango (start..end) para optimizar el uso de red y memoria.
#[tauri::command]
pub async fn preview_playlist_url(
    url: String,
    start: Option<u32>,
    end: Option<u32>,
    state: State<'_, AppState>,
) -> DomainResult<PlaylistPreviewDto> {
    let client = state.microservice_client()?;
    tokio::task::spawn_blocking(move || client.preview_url(&url, start, end))
        .await
        .map_err(|e| DomainError::MicroserviceError(format!("Preview execution failed: {e}")))?
}

/// Busca canciones en YouTube a través del microservicio Go.
#[tauri::command]
pub async fn search_youtube_tracks(
    query: String,
    state: State<'_, AppState>,
) -> DomainResult<Vec<SearchResultItemDto>> {
    let client = state.microservice_client()?;
    tokio::task::spawn_blocking(move || client.search_tracks(&query))
        .await
        .map_err(|e| DomainError::MicroserviceError(format!("Search execution failed: {e}")))?
}

/// Sincroniza en bulk los tracks de una playlist con una lista de IDs de YouTube.
#[tauri::command]
pub fn sync_playlist_tracks(
    playlist_id: i64,
    current_youtube_ids: Vec<String>,
    unlink_removed: bool,
    state: State<'_, AppState>,
) -> DomainResult<usize> {
    let ctx = state.active_workspace()?;
    playlist_usecases::sync_playlist_tracks(
        playlist_id,
        &current_youtube_ids,
        unlink_removed,
        ctx.store.as_ref(),
    )
}

/// Cambia el estado de `liked` de un track en la base de datos local y lo refleja en YouTube si hay sesión activa.
#[tauri::command]
pub async fn toggle_track_like(
    youtube_id: String,
    liked: Option<bool>,
    state: State<'_, AppState>,
) -> DomainResult<Track> {
    let ctx = state.active_workspace()?;
    let client = state.microservice_client().ok();
    let store = ctx.store.clone();

    tokio::task::spawn_blocking(move || {
        let existing = store
            .get_track_by_youtube_id(&youtube_id)?
            .ok_or_else(|| DomainError::TrackNotFound(youtube_id.clone()))?;

        if existing.origin == "local" {
            // Para pistas locales, gestionar su estado de favorito puramente en SQLite sin llamar a YouTube
            return store.set_track_liked(&youtube_id, liked, false);
        }

        validate_youtube_id(&youtube_id)?;

        let mut is_synced = false;
        let mut sync_error: Option<String> = None;

        if let Some(client) = client {
            if let Some(is_liked) = liked {
                let rating = if is_liked { "like" } else { "none" };
                match client.rate_video(&youtube_id, rating) {
                    Ok(_) => {
                        is_synced = true;
                    }
                    Err(err) => {
                        sync_error = Some(err.to_string());
                    }
                }
            }
        }

        // Persistir en SQLite con el estado real de sincronización
        let track = store.set_track_liked(&youtube_id, liked, is_synced)?;

        if let Some(err) = sync_error {
            return Err(DomainError::MicroserviceError(err));
        }

        Ok(track)
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Toggle like task failed: {e}")))?
}

/// Actualiza los metadatos de un track (título, artista y `youtube_id`) renombrando archivos físicos si cambia el ID.
#[tauri::command]
pub async fn update_track_metadata(
    track_id: i64,
    youtube_id: String,
    title: String,
    artist: String,
    state: State<'_, AppState>,
) -> DomainResult<Track> {
    let ctx = state.active_workspace()?;
    let root_path = ctx.root_path.clone();
    let manager = state.workspace_manager.clone();
    let store = ctx.store.clone();

    tokio::task::spawn_blocking(move || {
        track_usecases::update_track_metadata(
            &root_path,
            track_id,
            &youtube_id,
            &title,
            &artist,
            &manager,
            store.as_ref(),
        )
    })
    .await
    .map_err(|e| {
        DomainError::MicroserviceError(format!("Update track metadata task failed: {e}"))
    })?
}

/// Elimina un track de SQLite y opcionalmente sus archivos en `/tracks` y `/thumbnails`.
#[tauri::command]
pub async fn delete_track(
    youtube_id: String,
    delete_files: bool,
    state: State<'_, AppState>,
) -> DomainResult<()> {
    let ctx = state.active_workspace()?;
    let root_path = ctx.root_path.clone();
    let manager = state.workspace_manager.clone();
    let store = ctx.store.clone();

    tokio::task::spawn_blocking(move || {
        track_usecases::remove_track(
            &root_path,
            &youtube_id,
            delete_files,
            &manager,
            store.as_ref(),
        )
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Delete track task failed: {e}")))?
}

/// Recupera un archivo extraviado re-descargándolo o re-validándolo en `/tracks` (SDD 3.5).
#[tauri::command]
pub async fn recover_track(youtube_id: String, state: State<'_, AppState>) -> DomainResult<Track> {
    let ctx = state.active_workspace()?;
    let client = state.microservice_client()?;
    let root_path = ctx.root_path.clone();
    let manager = state.workspace_manager.clone();
    let store = ctx.store.clone();

    tokio::task::spawn_blocking(move || {
        download_sync_usecases::recover_missing_track(
            &root_path,
            &youtube_id,
            &manager,
            store.as_ref(),
            store.as_ref(),
            client.as_ref(),
        )
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Recover track execution failed: {e}")))?
}

/// Crea una nueva playlist en el Workspace activo (SDD 4.2).
#[tauri::command]
pub fn create_playlist(
    title: String,
    youtube_playlist_id: Option<String>,
    state: State<'_, AppState>,
) -> DomainResult<Playlist> {
    let ctx = state.active_workspace()?;
    playlist_usecases::create_playlist(&title, youtube_playlist_id.as_deref(), ctx.store.as_ref())
}

/// Actualiza el título y/o `youtube_playlist_id` de una playlist existente.
#[tauri::command]
pub fn update_playlist_metadata(
    playlist_id: i64,
    title: String,
    youtube_playlist_id: Option<String>,
    state: State<'_, AppState>,
) -> DomainResult<Playlist> {
    let ctx = state.active_workspace()?;
    playlist_usecases::update_playlist_metadata(
        playlist_id,
        &title,
        youtube_playlist_id.as_deref(),
        ctx.store.as_ref(),
    )
}

/// Obtiene todas las playlists del Workspace activo.
#[tauri::command]
pub fn get_playlists(state: State<'_, AppState>) -> DomainResult<Vec<Playlist>> {
    let ctx = state.active_workspace()?;
    playlist_usecases::list_playlists(ctx.store.as_ref())
}

/// Obtiene el mapa completo de tracks asociados a playlists.
#[tauri::command]
pub fn get_playlist_track_map(
    state: State<'_, AppState>,
) -> DomainResult<std::collections::HashMap<i64, Vec<i64>>> {
    let ctx = state.active_workspace()?;
    playlist_usecases::get_playlist_track_map(ctx.store.as_ref())
}

/// Obtiene el detalle de una playlist junto con sus tracks asociados (SDD 4.3).
#[tauri::command]
pub fn get_playlist_details(
    playlist_id: i64,
    state: State<'_, AppState>,
) -> DomainResult<PlaylistWithTracks> {
    let ctx = state.active_workspace()?;
    playlist_usecases::get_playlist_with_tracks(playlist_id, ctx.store.as_ref())
}

/// Añade un track a una playlist.
#[tauri::command]
pub fn add_track_to_playlist(
    playlist_id: i64,
    track_id: i64,
    state: State<'_, AppState>,
) -> DomainResult<()> {
    let ctx = state.active_workspace()?;
    playlist_usecases::add_track_to_playlist(playlist_id, track_id, ctx.store.as_ref())
}

/// Elimina un track de una playlist.
#[tauri::command]
pub fn remove_track_from_playlist(
    playlist_id: i64,
    track_id: i64,
    state: State<'_, AppState>,
) -> DomainResult<()> {
    let ctx = state.active_workspace()?;
    playlist_usecases::remove_track_from_playlist(playlist_id, track_id, ctx.store.as_ref())
}

/// Elimina una playlist completa.
#[tauri::command]
pub fn delete_playlist(playlist_id: i64, state: State<'_, AppState>) -> DomainResult<()> {
    let ctx = state.active_workspace()?;
    playlist_usecases::delete_playlist(playlist_id, ctx.store.as_ref())
}

/// Inicia una descarga de video o playlist delegando en `POST /api/download` del microservicio Go (SDD 6.1).
#[tauri::command]
pub async fn start_download(
    input: DownloadCommandInput,
    state: State<'_, AppState>,
) -> DomainResult<MicroserviceDownloadResponse> {
    let ctx = state.active_workspace()?;
    let client = state.microservice_client()?;
    let root_path = ctx.root_path.clone();
    let manager = state.workspace_manager.clone();
    let store = ctx.store.clone();

    tokio::task::spawn_blocking(move || {
        download_sync_usecases::execute_download_and_persist(
            &root_path,
            &input,
            &manager,
            store.as_ref(),
            store.as_ref(),
            client.as_ref(),
        )
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Download task execution failed: {e}")))?
}

/// Sincroniza los estados de likes mediante `POST /api/sync-likes` en Go y actualiza SQLite transaccionalmente (SDD 6.3).
#[tauri::command]
pub async fn sync_likes(
    youtube_ids: Option<Vec<String>>,
    access_token: Option<String>,
    state: State<'_, AppState>,
) -> DomainResult<LikeSyncResponseDto> {
    let ctx = state.active_workspace()?;
    let client = state.microservice_client()?;
    let store = ctx.store.clone();

    tokio::task::spawn_blocking(move || {
        download_sync_usecases::sync_likes_with_youtube(
            youtube_ids,
            access_token,
            store.as_ref(),
            client.as_ref(),
        )
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Sync likes execution failed: {e}")))?
}

/// Consulta `GET /api/health` del microservicio Go (SDD 6.4).
#[tauri::command]
pub async fn check_microservice_health(
    state: State<'_, AppState>,
) -> DomainResult<HealthStatusDto> {
    let client = state.microservice_client()?;
    tokio::task::spawn_blocking(move || client.check_health())
        .await
        .map_err(|e| DomainError::MicroserviceError(format!("Check health task failed: {e}")))?
}

/// Obtiene la URL HTTP local para streaming nativo con soporte Byte-Range (HTTP 206 Partial Content).
#[tauri::command]
pub async fn get_audio_stream_url(
    state: tauri::State<'_, AppState>,
    file_path: String,
) -> DomainResult<String> {
    let path = std::path::Path::new(file_path.trim());
    if !path.is_file() {
        return Err(DomainError::ValidationError(format!(
            "Audio file does not exist: {file_path}"
        )));
    }

    let encoded_path: String = url::form_urlencoded::byte_serialize(file_path.as_bytes()).collect();
    let url = format!(
        "http://127.0.0.1:{}/stream?path={}",
        state.audio_server_port, encoded_path
    );
    Ok(url)
}

/// Lee el contenido binario de un archivo de audio local como Base64 Data URL para reproducción HTML5 sin restricciones de protocolo.
#[tauri::command]
pub async fn read_audio_data_url(file_path: String) -> DomainResult<String> {
    tokio::task::spawn_blocking(move || {
        let path = std::path::Path::new(file_path.trim());
        if !path.is_file() {
            return Err(DomainError::ValidationError(format!(
                "Audio file does not exist: {file_path}"
            )));
        }

        let bytes = std::fs::read(path).map_err(|e| {
            DomainError::PersistenceError(format!("Failed to read audio file: {e}"))
        })?;

        let ext = path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("mp3")
            .to_lowercase();

        let mime = match ext.as_str() {
            "m4a" => "audio/mp4",
            "opus" => "audio/ogg",
            "wav" => "audio/wav",
            _ => "audio/mpeg",
        };

        let mut base64_str = String::with_capacity(bytes.len() * 4 / 3 + 64);
        base64_str.push_str("data:");
        base64_str.push_str(mime);
        base64_str.push_str(";base64,");

        // Codificación Base64 estándar
        const CHARS: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        for chunk in bytes.chunks(3) {
            let b0 = chunk[0];
            let b1 = if chunk.len() > 1 { chunk[1] } else { 0 };
            let b2 = if chunk.len() > 2 { chunk[2] } else { 0 };

            let idx0 = (b0 >> 2) as usize;
            let idx1 = (((b0 & 0x03) << 4) | (b1 >> 4)) as usize;
            let idx2 = (((b1 & 0x0f) << 2) | (b2 >> 6)) as usize;
            let idx3 = (b2 & 0x3f) as usize;

            base64_str.push(CHARS[idx0] as char);
            base64_str.push(CHARS[idx1] as char);
            if chunk.len() > 1 {
                base64_str.push(CHARS[idx2] as char);
            } else {
                base64_str.push('=');
            }
            if chunk.len() > 2 {
                base64_str.push(CHARS[idx3] as char);
            } else {
                base64_str.push('=');
            }
        }

        Ok(base64_str)
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Failed to read audio task: {e}")))?
}

/// Permite actualizar la URL base del microservicio Go en tiempo de ejecución.
#[tauri::command]
pub fn set_microservice_url(url: String, state: State<'_, AppState>) -> DomainResult<String> {
    let new_client = Arc::new(GoMicroserviceClient::new(&url)?);
    let base = new_client.base_url().to_string();

    let mut guard = state.microservice.write().map_err(|e| {
        DomainError::MicroserviceError(format!("Microservice write lock error: {e}"))
    })?;

    *guard = new_client;
    let _ = state.settings_store.update_microservice_url(&base, &base);
    Ok(base)
}

/// Obtiene la configuración persistente de la aplicación (Workspaces recordados, ruta de `settings.json`, cookies, etc.).
#[tauri::command]
pub fn get_app_settings(state: State<'_, AppState>) -> DomainResult<AppSettings> {
    let current_url = state.microservice_client()?.base_url().to_string();
    Ok(state.settings_store.load(&current_url))
}

/// Elimina un Workspace de la lista de Workspaces recordados en `settings.json` (sin borrar sus archivos del disco).
#[tauri::command]
pub fn remove_saved_workspace(
    path: String,
    state: State<'_, AppState>,
) -> DomainResult<AppSettings> {
    let current_url = state.microservice_client()?.base_url().to_string();
    state.settings_store.remove_workspace(&path, &current_url)
}

/// Importa un archivo `cookies.txt` desde la interfaz gráfica hacia la carpeta compartida con el contenedor Docker (SDD 8.1).
#[tauri::command]
pub fn import_cookies_file(
    source_path: String,
    state: State<'_, AppState>,
) -> DomainResult<AppSettings> {
    let current_url = state.microservice_client()?.base_url().to_string();
    let settings = state
        .settings_store
        .import_cookies_file(&PathBuf::from(source_path.trim()), &current_url)?;

    // Sincronizar automáticamente hacia el workspace activo si existe
    if let Ok(ctx) = state.active_workspace() {
        let _ = state
            .settings_store
            .sync_cookies_to_workspace(&ctx.root_path);
    }

    Ok(settings)
}

/// Obtiene el historial reciente de descargas registradas en el Workspace.
#[tauri::command]
pub fn get_download_history(
    limit: Option<usize>,
    state: State<'_, AppState>,
) -> DomainResult<Vec<DownloadHistoryEntry>> {
    let ctx = state.active_workspace()?;
    ctx.store.get_download_history(limit.unwrap_or(50))
}

/// Elimina todo el historial de descargas registrado en SQLite del Workspace activo.
#[tauri::command]
pub fn clear_download_history(state: State<'_, AppState>) -> DomainResult<()> {
    let ctx = state.active_workspace()?;
    ctx.store.clear_download_history()
}

/// Guarda la preferencia de formato de audio predeterminado en `settings.json`.
#[tauri::command]
pub fn set_preferred_audio_format(
    format: String,
    state: State<'_, AppState>,
) -> DomainResult<AppSettings> {
    let current_url = state.microservice_client().map_or_else(
        |_| "http://127.0.0.1:8080".to_string(),
        |c| c.base_url().to_string(),
    );
    state
        .settings_store
        .update_preferred_format(&format, &current_url)
}

/// Adopta en la biblioteca SQLite un archivo de audio huérfano que ya existe físicamente en `/tracks`.
/// Si el título no se provee, consulta YouTube para enriquecer nombre, artista, duración y like sin bloquear la UI.
#[tauri::command]
pub async fn adopt_orphan_file(
    youtube_id: String,
    file_extension: String,
    title: Option<String>,
    artist: Option<String>,
    state: State<'_, AppState>,
) -> DomainResult<Track> {
    let ctx = state.active_workspace()?;
    let client = state.microservice_client().ok();
    let manager = state.workspace_manager.clone();
    let store = ctx.store.clone();
    let root_path = ctx.root_path.clone();

    tokio::task::spawn_blocking(move || {
        let (exists, size, file_path) =
            manager.track_file_status(&root_path, &youtube_id, &file_extension);

        if !exists {
            return Err(DomainError::ValidationError(format!(
                "Orphan file {youtube_id}.{file_extension} not found on disk"
            )));
        }

        let explicit_title = title.filter(|t| !t.trim().is_empty());
        let explicit_artist = artist.filter(|a| !a.trim().is_empty());

        let mut final_title = explicit_title.clone().unwrap_or_else(|| youtube_id.clone());
        let mut final_artist = explicit_artist
            .clone()
            .unwrap_or_else(|| "Local Audio".to_string());
        let mut final_duration = 0i64;
        let mut final_liked: Option<bool> = None;

        if let Some(client) = client {
            if youtube_id.trim().len() == 11 {
                if let Ok(preview) = client.preview_url(
                    &format!("https://www.youtube.com/watch?v={youtube_id}"),
                    None,
                    None,
                ) {
                    if let Some(item) = preview.items.into_iter().next() {
                        if !item.title.trim().is_empty() {
                            final_title = item.title;
                        }
                        if !item.artist.trim().is_empty() {
                            final_artist = item.artist;
                        }
                        if item.duration > 0 {
                            final_duration = item.duration;
                        }
                    }
                }
                if let Ok(sync_res) = client.sync_likes(std::slice::from_ref(&youtube_id), None) {
                    if let Some(liked_item) = sync_res.results.into_iter().next() {
                        if liked_item.synced {
                            final_liked = Some(liked_item.liked);
                        }
                    }
                }
            }
        }

        let is_yt = youtube_id.trim().len() == 11
            && youtube_id
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_');
        let origin = if is_yt { "youtube" } else { "local" };

        if final_duration == 0 || origin == "local" {
            let file_meta =
                crate::infrastructure::audio_metadata::extract_audio_metadata(&file_path);
            if explicit_title.is_none() && final_title == youtube_id {
                if let Some(t) = file_meta.title {
                    final_title = t;
                }
            }
            if explicit_artist.is_none() && final_artist == "Local Audio" {
                if let Some(a) = file_meta.artist {
                    final_artist = a;
                }
            }
            if final_duration == 0 && file_meta.duration > 0 {
                final_duration = file_meta.duration;
            }
        }

        if origin == "local" {
            let thumb_dest = root_path
                .join("thumbnails")
                .join(format!("{youtube_id}.jpg"));
            let _ = crate::infrastructure::audio_metadata::extract_embedded_thumbnail(
                &file_path,
                &thumb_dest,
            );
        }

        let new_track = NewTrack {
            youtube_id: youtube_id.clone(),
            title: final_title,
            artist: final_artist,
            duration: final_duration,
            published_at: None,
            file_extension,
            thumbnail_path: manager.resolve_thumbnail_path(&root_path, &youtube_id),
            synced: false,
            liked: final_liked,
            is_missing: false,
            file_size: size,
            origin: origin.to_string(),
        };

        track_usecases::register_or_update_track(&root_path, new_track, &manager, store.as_ref())
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Adopt orphan task failed: {e}")))?
}

/// Importa archivos de audio locales del sistema al workspace activo extrayendo duración y metadatos.
#[tauri::command]
pub async fn import_local_files(
    file_paths: Vec<String>,
    state: State<'_, AppState>,
) -> DomainResult<Vec<Track>> {
    let ctx = state.active_workspace()?;
    let manager = state.workspace_manager.clone();
    let store = ctx.store.clone();
    let root_path = ctx.root_path.clone();

    tokio::task::spawn_blocking(move || {
        use crate::infrastructure::audio_metadata::{
            extract_audio_metadata, extract_embedded_thumbnail, is_supported_audio_extension,
            resolve_unique_local_id, sanitize_local_track_id,
        };

        let tracks_dir = root_path.join("tracks");
        let thumbs_dir = root_path.join("thumbnails");
        std::fs::create_dir_all(&tracks_dir).map_err(|e| {
            DomainError::FilesystemError(format!("Failed to ensure tracks dir: {e}"))
        })?;
        std::fs::create_dir_all(&thumbs_dir).map_err(|e| {
            DomainError::FilesystemError(format!("Failed to ensure thumbnails dir: {e}"))
        })?;

        let mut imported = Vec::new();
        for raw_path in file_paths {
            let src_path = std::path::Path::new(raw_path.trim());
            if !src_path.is_file() {
                return Err(DomainError::ValidationError(format!(
                    "Audio file does not exist: {raw_path}"
                )));
            }

            let ext = src_path
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.trim().to_lowercase())
                .filter(|s| is_supported_audio_extension(s))
                .ok_or_else(|| {
                    DomainError::ValidationError(format!(
                        "Unsupported audio format for file: {raw_path}"
                    ))
                })?;

            let stem = src_path
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("local-track");
            let base_id = sanitize_local_track_id(stem);
            let local_id = resolve_unique_local_id(&tracks_dir, &base_id, &ext, |candidate| {
                store
                    .get_track_by_youtube_id(candidate)
                    .ok()
                    .flatten()
                    .is_some()
            });

            let dest_path = tracks_dir.join(format!("{local_id}.{ext}"));
            std::fs::copy(src_path, &dest_path).map_err(|e| {
                DomainError::FilesystemError(format!("Failed to copy local audio file: {e}"))
            })?;

            let meta = extract_audio_metadata(&dest_path);
            let thumb_dest = thumbs_dir.join(format!("{local_id}.jpg"));
            let _ = extract_embedded_thumbnail(&dest_path, &thumb_dest);

            let file_size = std::fs::metadata(&dest_path)
                .map(|m| i64::try_from(m.len()).unwrap_or(0))
                .unwrap_or(0);

            let new_track = NewTrack {
                youtube_id: local_id.clone(),
                title: meta.title.unwrap_or_else(|| stem.trim().to_string()),
                artist: meta.artist.unwrap_or_else(|| "Local Audio".to_string()),
                duration: meta.duration,
                published_at: None,
                file_extension: ext,
                thumbnail_path: manager.resolve_thumbnail_path(&root_path, &local_id),
                synced: false,
                liked: None,
                is_missing: false,
                file_size,
                origin: "local".to_string(),
            };

            let track = track_usecases::register_or_update_track(
                &root_path,
                new_track,
                &manager,
                store.as_ref(),
            )?;
            imported.push(track);
        }

        Ok(imported)
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Import local files task failed: {e}")))?
}

/// Consulta metadatos frescos desde YouTube (o desde el archivo de audio si es local) y actualiza la pista en SQLite.
#[tauri::command]
pub async fn refresh_track_metadata(
    youtube_id: String,
    state: State<'_, AppState>,
) -> DomainResult<Track> {
    let ctx = state.active_workspace()?;
    let manager = state.workspace_manager.clone();
    let store = ctx.store.clone();
    let root_path = ctx.root_path.clone();

    let existing = store
        .get_track_by_youtube_id(&youtube_id)?
        .ok_or_else(|| DomainError::TrackNotFound(youtube_id.clone()))?;

    if existing.origin == "local" {
        return tokio::task::spawn_blocking(move || {
            use crate::infrastructure::audio_metadata::{
                extract_audio_metadata, extract_embedded_thumbnail,
            };

            let (exists, size, file_path) = manager.track_file_status(
                &root_path,
                &existing.youtube_id,
                &existing.file_extension,
            );
            if !exists {
                return Err(DomainError::ValidationError(format!(
                    "Local audio file {}.{} not found on disk",
                    existing.youtube_id, existing.file_extension
                )));
            }

            let meta = extract_audio_metadata(&file_path);
            let thumb_dest = root_path
                .join("thumbnails")
                .join(format!("{}.jpg", existing.youtube_id));
            let _ = extract_embedded_thumbnail(&file_path, &thumb_dest);

            let updated = NewTrack {
                youtube_id: existing.youtube_id.clone(),
                title: meta.title.unwrap_or(existing.title),
                artist: meta.artist.unwrap_or(existing.artist),
                duration: if meta.duration > 0 {
                    meta.duration
                } else {
                    existing.duration
                },
                published_at: existing.published_at,
                file_extension: existing.file_extension,
                thumbnail_path: manager
                    .resolve_thumbnail_path(&root_path, &existing.youtube_id)
                    .or(existing.thumbnail_path),
                synced: existing.synced,
                liked: existing.liked,
                is_missing: false,
                file_size: if size > 0 { size } else { existing.file_size },
                origin: existing.origin,
            };

            track_usecases::register_or_update_track(&root_path, updated, &manager, store.as_ref())
        })
        .await
        .map_err(|e| {
            DomainError::MicroserviceError(format!("Refresh local metadata task failed: {e}"))
        })?;
    }

    let client = state.microservice_client()?;
    tokio::task::spawn_blocking(move || {
        let preview = client.preview_url(
            &format!("https://www.youtube.com/watch?v={youtube_id}"),
            None,
            None,
        )?;
        let item = preview.items.into_iter().next().ok_or_else(|| {
            DomainError::ValidationError(format!("No metadata found for {youtube_id} on YouTube"))
        })?;

        let updated = NewTrack {
            youtube_id: existing.youtube_id,
            title: if !item.title.trim().is_empty() {
                item.title
            } else {
                existing.title
            },
            artist: if !item.artist.trim().is_empty() {
                item.artist
            } else {
                existing.artist
            },
            duration: if item.duration > 0 {
                item.duration
            } else {
                existing.duration
            },
            published_at: existing.published_at,
            file_extension: existing.file_extension,
            thumbnail_path: existing.thumbnail_path,
            synced: existing.synced,
            liked: existing.liked,
            is_missing: existing.is_missing,
            file_size: existing.file_size,
            origin: existing.origin,
        };

        track_usecases::register_or_update_track(&root_path, updated, &manager, store.as_ref())
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Refresh metadata task failed: {e}")))?
}

/// Cierra la sesión OAuth 2.0 y borra el token guardado en el microservicio.
#[tauri::command]
pub async fn logout_oauth(state: State<'_, AppState>) -> DomainResult<()> {
    let client = state.microservice_client()?;
    tokio::task::spawn_blocking(move || client.logout_oauth())
        .await
        .map_err(|e| DomainError::MicroserviceError(format!("Logout task failed: {e}")))?
}

/// Califica un video directamente en YouTube ("like", "none", "dislike").
#[tauri::command]
pub async fn rate_video(
    youtube_id: String,
    rating: String,
    state: State<'_, AppState>,
) -> DomainResult<()> {
    let client = state.microservice_client()?;
    tokio::task::spawn_blocking(move || client.rate_video(&youtube_id, &rating))
        .await
        .map_err(|e| DomainError::MicroserviceError(format!("Rate video task failed: {e}")))?
}

/// Elimina un archivo físico huérfano de `/tracks`.
#[tauri::command]
pub async fn delete_orphan_file(
    youtube_id: String,
    file_extension: String,
    state: State<'_, AppState>,
) -> DomainResult<()> {
    let ctx = state.active_workspace()?;
    let root_path = ctx.root_path.clone();
    let manager = state.workspace_manager.clone();

    tokio::task::spawn_blocking(move || {
        manager.delete_physical_files(&root_path, &youtube_id, &file_extension)
    })
    .await
    .map_err(|e| DomainError::MicroserviceError(format!("Delete orphan task failed: {e}")))?
}

/// Consulta el estado de conexión OAuth 2.0 en `GET /api/oauth/status`.
#[tauri::command]
pub async fn get_oauth_status(state: State<'_, AppState>) -> DomainResult<OAuthStatusDto> {
    let client = state.microservice_client()?;
    tokio::task::spawn_blocking(move || client.get_oauth_status())
        .await
        .map_err(|e| DomainError::MicroserviceError(format!("OAuth status task failed: {e}")))?
}

/// Abre la pantalla de consentimiento de Google OAuth 2.0 en el navegador predeterminado del sistema operativo.
#[tauri::command]
pub fn open_oauth_login(state: State<'_, AppState>) -> DomainResult<String> {
    let base_url = state.microservice_client()?.base_url().to_string();
    let login_url = format!("{base_url}/api/oauth/login");

    open_url_in_system_browser(&login_url)?;
    Ok(login_url)
}

/// Abre una URL o URI externa (http/https, mailto) en la aplicación predeterminada del sistema operativo.
#[tauri::command]
pub fn open_external_url(url: String) -> DomainResult<()> {
    if !url.starts_with("https://") && !url.starts_with("http://") && !url.starts_with("mailto:") {
        return Err(DomainError::ValidationError(
            "Solo se permiten URLs http, https y mailto".into(),
        ));
    }
    open_url_in_system_browser(&url)?;
    Ok(())
}

fn open_url_in_system_browser(url: &str) -> DomainResult<()> {
    #[cfg(target_os = "linux")]
    let status = std::process::Command::new("xdg-open").arg(url).spawn();

    #[cfg(target_os = "windows")]
    let status = std::process::Command::new("cmd")
        .args(["/C", "start", "", url])
        .spawn();

    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(url).spawn();

    status
        .map(|_| ())
        .map_err(|e| DomainError::MicroserviceError(format!("Failed to open browser: {e}")))
}

/// Registra una entrada en el archivo físico `<workspace>/logs/app.log` con rotación por tamaño límite.
#[tauri::command]
pub fn append_log_entry(entry: LogEntryPayload, state: State<'_, AppState>) -> DomainResult<()> {
    let Ok(ctx) = state.active_workspace() else {
        return Ok(());
    };

    let mut line = format!(
        "[{}] [{}]",
        entry.formatted_time,
        entry.level.to_uppercase()
    );
    if let Some(ctx_name) = &entry.context {
        if !ctx_name.is_empty() {
            line.push_str(&format!(" [{}]", ctx_name));
        }
    }
    line.push_str(&format!(" {}", entry.title));
    if let Some(desc) = &entry.description {
        if !desc.is_empty() {
            line.push_str(&format!(" - {}", desc));
        }
    }
    if let Some(det) = &entry.details {
        if !det.is_empty() {
            line.push_str(&format!(" | Details: {}", det));
        }
    }

    state
        .workspace_manager
        .append_log_entry(&ctx.root_path, &line)
}

/// Limpia el archivo de logs `<workspace>/logs/app.log` y sus rotaciones.
#[tauri::command]
pub fn clear_log_file(state: State<'_, AppState>) -> DomainResult<()> {
    let Ok(ctx) = state.active_workspace() else {
        return Ok(());
    };
    state.workspace_manager.clear_log_file(&ctx.root_path)
}

/// Abre la carpeta física `/logs` del workspace en el explorador de archivos nativo del sistema operativo.
#[tauri::command]
pub fn open_logs_folder(state: State<'_, AppState>) -> DomainResult<String> {
    let ctx = state.active_workspace()?;
    let logs_dir = ctx.root_path.join("logs");
    if !logs_dir.exists() {
        let _ = std::fs::create_dir_all(&logs_dir);
    }
    let path_str = logs_dir.to_string_lossy().to_string();
    open_url_in_system_browser(&path_str)?;
    Ok(path_str)
}
