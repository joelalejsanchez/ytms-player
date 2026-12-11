use crate::domain::entities::{Playlist, PlaylistWithTracks};
use crate::domain::errors::{DomainError, DomainResult};
use crate::domain::ports::PlaylistRepository;

/// Crea una nueva playlist local o asociada a un `youtube_playlist_id` (SDD 4.2).
pub fn create_playlist(
    title: &str,
    youtube_playlist_id: Option<&str>,
    playlist_repo: &dyn PlaylistRepository,
) -> DomainResult<Playlist> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err(DomainError::ValidationError(
            "Playlist title cannot be empty".to_string(),
        ));
    }
    playlist_repo.create_playlist(trimmed, youtube_playlist_id)
}

/// Actualiza el título y/o el `youtube_playlist_id` de una playlist existente.
pub fn update_playlist_metadata(
    playlist_id: i64,
    title: &str,
    youtube_playlist_id: Option<&str>,
    playlist_repo: &dyn PlaylistRepository,
) -> DomainResult<Playlist> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err(DomainError::ValidationError(
            "El título de la playlist no puede estar vacío".to_string(),
        ));
    }

    let normalized_yt_id = youtube_playlist_id.map(str::trim).filter(|s| !s.is_empty());

    if let Some(yt_id) = normalized_yt_id {
        if yt_id.contains('/')
            || yt_id.contains('\\')
            || yt_id.contains("..")
            || yt_id.contains('\0')
            || yt_id.chars().any(char::is_whitespace)
        {
            return Err(DomainError::ValidationError(
                "El ID de playlist de YouTube contiene caracteres inválidos".to_string(),
            ));
        }
    }

    playlist_repo.update_playlist_metadata(playlist_id, trimmed, normalized_yt_id)
}

/// Lista todas las playlists registradas en el workspace activo.
pub fn list_playlists(playlist_repo: &dyn PlaylistRepository) -> DomainResult<Vec<Playlist>> {
    playlist_repo.get_all_playlists()
}

/// Obtiene una playlist junto con todos los tracks asociados a ella (SDD 4.3).
pub fn get_playlist_with_tracks(
    playlist_id: i64,
    playlist_repo: &dyn PlaylistRepository,
) -> DomainResult<PlaylistWithTracks> {
    playlist_repo.get_playlist_with_tracks(playlist_id)
}

/// Asocia un track existente a una playlist manteniendo integridad referencial (SDD 4.3 y 4.4).
pub fn add_track_to_playlist(
    playlist_id: i64,
    track_id: i64,
    playlist_repo: &dyn PlaylistRepository,
) -> DomainResult<()> {
    playlist_repo.add_track_to_playlist(playlist_id, track_id)
}

/// Desvincula un track de una playlist.
pub fn remove_track_from_playlist(
    playlist_id: i64,
    track_id: i64,
    playlist_repo: &dyn PlaylistRepository,
) -> DomainResult<()> {
    playlist_repo.remove_track_from_playlist(playlist_id, track_id)
}

/// Elimina una playlist (con `ON DELETE CASCADE` sobre `playlist_tracks`).
pub fn delete_playlist(
    playlist_id: i64,
    playlist_repo: &dyn PlaylistRepository,
) -> DomainResult<()> {
    playlist_repo.delete_playlist(playlist_id)
}

/// Sincroniza en bulk una lista de youtube_ids con una playlist, vinculando los existentes y opcionalmente desvinculando los eliminados.
pub fn sync_playlist_tracks(
    playlist_id: i64,
    current_youtube_ids: &[String],
    unlink_removed: bool,
    playlist_repo: &dyn PlaylistRepository,
) -> DomainResult<usize> {
    playlist_repo.sync_playlist_tracks(playlist_id, current_youtube_ids, unlink_removed)
}

/// Obtiene un mapa de track_id -> [playlist_id, ...] para todas las asociaciones de playlists.
pub fn get_playlist_track_map(
    playlist_repo: &dyn PlaylistRepository,
) -> DomainResult<std::collections::HashMap<i64, Vec<i64>>> {
    playlist_repo.get_playlist_track_map()
}
