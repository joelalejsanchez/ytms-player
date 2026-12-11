import { beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { formatBytes, formatDuration, formatHumanDuration } from "@/lib/utils";
import { PersistentPlayer } from "@/components/PersistentPlayer";
import { DownloadsView } from "@/features/downloads/DownloadsView";
import { PlaylistImportModal } from "@/features/downloads/PlaylistImportModal";
import { HomeView } from "@/features/home/HomeView";
import { TrackRow } from "@/features/library/TrackRow";
import { TrackInfoModal } from "@/features/library/TrackInfoModal";
import { LibraryView } from "@/features/library/LibraryView";
import { PlaylistsView } from "@/features/playlists/PlaylistsView";
import { PlaylistInfoModal } from "@/features/playlists/PlaylistInfoModal";
import { Sidebar } from "@/components/Sidebar";
import { WorkspaceSettingsView } from "@/features/workspace/WorkspaceSettingsView";
import { CollapsibleSection } from "@/components/ui/CollapsibleSection";
import { NowPlayingView } from "@/features/visualizer/components/NowPlayingView";
import { useFeatureFlagsStore } from "@/stores/useFeatureFlagsStore";
import { useLibraryStore } from "@/stores/useLibraryStore";
import { useLogStore } from "@/stores/useLogStore";
import {
  downloadFormSchema,
  extractYoutubePlaylistId,
  extractYoutubeVideoId,
  playlistFormSchema,
  playlistMetadataFormSchema,
  progressEventSchema,
  trackMetadataFormSchema,
  workspaceConfigSchema,
  youtubeUrlSchema,
} from "@/schemas/validation";
import { tauriApi } from "@/services/tauriIpc";
import { buildTaskKey, useDownloadStore } from "@/stores/useDownloadStore";
import { usePlayerStore } from "@/stores/usePlayerStore";
import { useThemeStore } from "@/stores/useThemeStore";
import { sortToastsByPriority, toast, useToastStore } from "@/stores/useToastStore";
import { ToastContainer } from "@/components/ui/ToastContainer";
import { ConfirmationModal } from "@/components/ui/ConfirmationModal";
import { ActionMenu } from "@/components/ui/ActionMenu";
import { useMediaSession } from "@/hooks/useMediaSession";
import { usePlayerControlTooltips } from "@/hooks/usePlayerControlTooltips";
import {
  getAllVisualizers,
  getVisualizer,
  registerVisualizer,
  useCoverDominantColor,
  useVisualizerStore,
  visualizerRegistry,
} from "@/features/visualizer";
import type { Playlist, Track } from "@/types/models";

const sampleTrack: Track = {
  id: 1,
  youtube_id: "dQw4w9WgXcQ",
  title: "Never Gonna Give You Up",
  artist: "Rick Astley",
  duration: 213,
  published_at: "2009-10-25",
  file_extension: "mp3",
  thumbnail_path: "/workspace/thumbnails/dQw4w9WgXcQ.jpg",
  audio_path: "/workspace/tracks/dQw4w9WgXcQ.mp3",
  synced: true,
  liked: true,
  is_missing: false,
  file_size: 3456789,
  created_at: "2026-11-13T10:00:00Z",
};

const missingTrack: Track = {
  ...sampleTrack,
  id: 2,
  youtube_id: "abc123xyz89",
  title: "Missing Track",
  is_missing: true,
};

describe("Zod Schemas Validation", () => {
  it("validates YouTube video and playlist URLs", () => {
    expect(
      youtubeUrlSchema.safeParse("https://www.youtube.com/watch?v=dQw4w9WgXcQ").success,
    ).toBe(true);
    expect(youtubeUrlSchema.safeParse("https://youtu.be/dQw4w9WgXcQ").success).toBe(
      true,
    );
    expect(
      youtubeUrlSchema.safeParse(
        "https://www.youtube.com/playlist?list=PL1234567890ABCDEF",
      ).success,
    ).toBe(true);
    expect(
      youtubeUrlSchema.safeParse("https://evil.com/watch?v=dQw4w9WgXcQ").success,
    ).toBe(false);
  });

  it("validates download form, playlist form and SSE progress events", () => {
    const dl = downloadFormSchema.safeParse({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      audioFormat: "m4a",
      forceOverwrite: false,
      asyncMode: true,
      targetPlaylistId: 42,
      skipPlaylist: false,
    });
    expect(dl.success).toBe(true);
    if (dl.success) {
      expect(dl.data.targetPlaylistId).toBe(42);
      expect(dl.data.skipPlaylist).toBe(false);
    }

    const pl = playlistFormSchema.safeParse({
      title: "Synthwave Mix",
      youtubePlaylistId: "PL1234567890ABCDEF",
    });
    expect(pl.success).toBe(true);

    const ws = workspaceConfigSchema.safeParse({
      rootPath: "/home/user/workspace/../etc",
      microserviceUrl: "http://127.0.0.1:8080",
    });
    expect(ws.success).toBe(false);

    const sse = progressEventSchema.safeParse({
      task_id: "task-001",
      youtube_id: "dQw4w9WgXcQ",
      status: "downloading",
      progress: 65.4,
      speed: "2.5 MiB/s",
      eta: "00:00:18",
    });
    expect(sse.success).toBe(true);
  });
});

describe("usePlayerStore", () => {
  beforeEach(() => {
    usePlayerStore.getState().clearQueue();
  });

  it("plays a valid track and refuses to play missing tracks", () => {
    usePlayerStore.getState().playTrack(missingTrack);
    expect(usePlayerStore.getState().currentTrack).toBeNull();

    usePlayerStore.getState().playTrack(sampleTrack);
    expect(usePlayerStore.getState().currentTrack?.youtube_id).toBe("dQw4w9WgXcQ");
    expect(usePlayerStore.getState().isPlaying).toBe(true);
  });

  it("toggles play/pause, volume and repeat mode", () => {
    usePlayerStore.getState().playTrack(sampleTrack);
    usePlayerStore.getState().togglePlayPause();
    expect(usePlayerStore.getState().isPlaying).toBe(false);

    usePlayerStore.getState().setVolume(0.4);
    expect(usePlayerStore.getState().volume).toBe(0.4);

    usePlayerStore.getState().cycleRepeatMode();
    expect(usePlayerStore.getState().repeatMode).toBe("all");
  });

  it("blocks seekTo while track is loading and unlocks when loaded", () => {
    usePlayerStore.getState().playTrack(sampleTrack);
    expect(usePlayerStore.getState().isLoadingTrack).toBe(true);

    // Intentar buscar mientras carga debe ser ignorado
    usePlayerStore.getState().seekTo(80);
    expect(usePlayerStore.getState().seekTarget).toBeNull();
    expect(usePlayerStore.getState().currentTime).toBe(0);

    // Al finalizar carga se desbloquea
    usePlayerStore.getState().setIsLoadingTrack(false);
    usePlayerStore.getState().seekTo(80);
    expect(usePlayerStore.getState().seekTarget).toBe(80);
    expect(usePlayerStore.getState().currentTime).toBe(80);
  });

  it("preserves shuffle mode when playing a new playlist queue", () => {
    const track2: Track = { ...sampleTrack, id: 3, youtube_id: "track_2" };
    const track3: Track = { ...sampleTrack, id: 4, youtube_id: "track_3" };
    const track4: Track = { ...sampleTrack, id: 5, youtube_id: "track_4" };

    usePlayerStore.setState({ isShuffle: true });
    usePlayerStore.getState().playTrack(track2, [sampleTrack, track2, track3, track4]);

    const state = usePlayerStore.getState();
    expect(state.currentTrack?.youtube_id).toBe("track_2");
    expect(state.currentIndex).toBe(0);
    expect(state.queue[0].youtube_id).toBe("track_2");
    expect(state.queue.length).toBe(4);
    expect(state.isShuffle).toBe(true);
  });

  it("tracks activePlaylistId when playing a playlist queue and resets when playing individual queue", () => {
    usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack], 42);
    expect(usePlayerStore.getState().activePlaylistId).toBe(42);

    // Reproducir cola sin playlistId debe reiniciar activePlaylistId a null
    usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack]);
    expect(usePlayerStore.getState().activePlaylistId).toBeNull();
  });
});

describe("useDownloadStore & Utility Helpers", () => {
  it("upserts SSE progress events and clears completed tasks", () => {
    const store = useDownloadStore.getState();
    store.upsertProgressEvent({
      task_id: "task-001",
      youtube_id: "dQw4w9WgXcQ",
      status: "completed",
      progress: 100,
    });

    const key = buildTaskKey("task-001", "dQw4w9WgXcQ");
    expect(useDownloadStore.getState().tasks[key]?.progress).toBe(100);

    useDownloadStore.getState().clearCompletedTasks();
    expect(useDownloadStore.getState().tasks[key]).toBeUndefined();
  });

  it("updates precached playlist item with worker task event without duplicating entries", () => {
    const store = useDownloadStore.getState();
    // 1. Precarga desde modal de playlist
    store.upsertProgressEvent({
      task_id: "PL123456789",
      youtube_id: "track_abc123",
      status: "queued",
      progress: 0,
      metadata: {
        youtube_id: "track_abc123",
        title: "Test Song",
        artist: "Test Artist",
        duration: 180,
        file_extension: "mp3",
        thumbnail_path: "",
        audio_path: "",
        file_size: 0,
        playlist_id: "PL123456789",
        playlist_title: "My Rock Playlist",
      },
    });

    const precachedKey = buildTaskKey("PL123456789", "track_abc123");
    expect(useDownloadStore.getState().tasks[precachedKey]?.status).toBe("queued");

    // 2. Llega evento de descarga del worker con task_id generado
    store.upsertProgressEvent({
      task_id: "task-999",
      youtube_id: "track_abc123",
      status: "completed",
      progress: 100,
    });

    const activeTasks = Object.values(useDownloadStore.getState().tasks);
    const matching = activeTasks.filter((t) => t.youtube_id === "track_abc123");
    expect(matching.length).toBe(1);
    expect(matching[0]?.status).toBe("completed");
    expect(matching[0]?.progress).toBe(100);
    expect(matching[0]?.metadata?.playlist_id).toBe("PL123456789");
    expect(matching[0]?.metadata?.title).toBe("Test Song");

    useDownloadStore.getState().clearCompletedTasks();
  });

  it("preserves advanced status when startDownloadTask resolves after SSE events", async () => {
    const store = useDownloadStore.getState();
    vi.spyOn(tauriApi, "startDownload").mockResolvedValueOnce({
      task_id: "task-race-1",
      status: "queued",
      content_type: "video",
      youtube_id: "race_track_1",
      items: [],
    });

    // 1. Simular que SSE emite "processing" antes o durante la resolución
    store.upsertProgressEvent({
      task_id: "task-race-1",
      youtube_id: "race_track_1",
      status: "processing",
      progress: 95,
    });

    // 2. Ejecutar startDownloadTask (que devuelve status: "queued")
    await store.startDownloadTask({
      url: "https://www.youtube.com/watch?v=race_track_1",
      audio_format: "mp3",
      force_overwrite: false,
      async_mode: true,
    });

    // 3. Verificar que no se degradó de "processing" a "queued"
    const key = buildTaskKey("task-race-1", "race_track_1");
    const task = useDownloadStore.getState().tasks[key];
    expect(task?.status).toBe("processing");
    expect(task?.progress).toBe(95);

    useDownloadStore.getState().clearAllTasks();
  });

  it("formats duration and byte sizes accurately", () => {
    expect(formatDuration(213)).toBe("03:33");
    expect(formatDuration(3665)).toBe("1:01:05");
    expect(formatBytes(1024 * 1024 * 3.5)).toBe("3.5 MB");
    expect(formatHumanDuration(0)).toBe("0 min");
    expect(formatHumanDuration(45 * 60)).toBe("45 min");
    expect(formatHumanDuration(3600 * 2 + 60 * 15)).toBe("2h 15m");
    expect(formatHumanDuration(86400 + 3600 * 3 + 60 * 5)).toBe("1d 3h 5m");
  });

  it("filters songs under 7 minutes (420 seconds) by default for playlist imports", () => {
    const previewItems = [
      { youtube_id: "short_1", title: "Single 1", artist: "Artist", duration: 180 },
      { youtube_id: "long_mix", title: "1 Hour DJ Mix", artist: "DJ", duration: 3600 },
      {
        youtube_id: "edge_case",
        title: "7 Min Exact",
        artist: "Artist",
        duration: 420,
      },
      { youtube_id: "short_2", title: "Single 2", artist: "Artist", duration: 419 },
    ];

    const defaultSelected = new Set(
      previewItems.filter((i) => (i.duration || 0) < 420).map((i) => i.youtube_id),
    );

    expect(defaultSelected.has("short_1")).toBe(true);
    expect(defaultSelected.has("short_2")).toBe(true);
    expect(defaultSelected.has("long_mix")).toBe(false);
    expect(defaultSelected.has("edge_case")).toBe(false);
    expect(defaultSelected.size).toBe(2);
  });
});

describe("useThemeStore", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.className = "";
  });

  it("initializes with default light mode and blue color family", () => {
    useThemeStore.getState().initTheme();
    const state = useThemeStore.getState();
    expect(state.mode).toBe("light");
    expect(state.colorFamily).toBe("blue");
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("blue")).toBe(true);
  });

  it("switches theme mode and color family dynamically injecting classes on root", () => {
    const store = useThemeStore.getState();

    store.setMode("dark");
    expect(useThemeStore.getState().mode).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(document.documentElement.classList.contains("light")).toBe(false);

    store.setColorFamily("teal");
    expect(useThemeStore.getState().colorFamily).toBe("teal");
    expect(document.documentElement.classList.contains("teal")).toBe(true);
    expect(document.documentElement.classList.contains("blue")).toBe(false);

    store.setColorFamily("ember");
    expect(useThemeStore.getState().colorFamily).toBe("ember");
    expect(document.documentElement.classList.contains("ember")).toBe(true);
    expect(document.documentElement.classList.contains("teal")).toBe(false);
    expect(document.documentElement.classList.contains("blue")).toBe(false);

    store.setColorFamily("midnight");
    expect(useThemeStore.getState().colorFamily).toBe("midnight");
    expect(document.documentElement.classList.contains("midnight")).toBe(true);
    expect(document.documentElement.classList.contains("ember")).toBe(false);

    store.setColorFamily("amber");
    expect(useThemeStore.getState().colorFamily).toBe("amber");
    expect(document.documentElement.classList.contains("amber")).toBe(true);
    expect(document.documentElement.classList.contains("midnight")).toBe(false);

    store.toggleMode();
    expect(useThemeStore.getState().mode).toBe("light");
    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(document.documentElement.classList.contains("dark")).toBe(false);
    expect(document.documentElement.classList.contains("amber")).toBe(true);

    store.setMode("system");
    expect(useThemeStore.getState().mode).toBe("system");
    // Resolved mode injects either light or dark depending on matchMedia
    expect(
      document.documentElement.classList.contains("light") ||
        document.documentElement.classList.contains("dark"),
    ).toBe(true);
  });
});

describe("useToastStore and toast API", () => {
  beforeEach(() => {
    useToastStore.getState().clear();
  });

  it("adds, displays and dismisses toasts cleanly", () => {
    const id = toast.info("Probando info", "Detalle de prueba");
    expect(useToastStore.getState().toasts).toHaveLength(1);
    expect(useToastStore.getState().toasts[0].title).toBe("Probando info");
    expect(useToastStore.getState().toasts[0].variant).toBe("info");

    toast.warning("Alerta de prueba");
    toast.error("Error crítico");
    expect(useToastStore.getState().toasts).toHaveLength(3);

    toast.dismiss(id);
    expect(useToastStore.getState().toasts).toHaveLength(2);
    expect(useToastStore.getState().toasts.some((t) => t.id === id)).toBe(false);

    useToastStore.getState().clear();
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it("renders ToastContainer with solid bg-card background and accessible role", () => {
    toast.info("Descarga completa", "Pista guardada correctamente");
    const { getByRole, getByText } = render(React.createElement(ToastContainer));
    const alert = getByRole("alert");
    expect(alert).toBeInTheDocument();
    expect(alert.className).toContain("bg-card");
    expect(getByText("Descarga completa")).toBeInTheDocument();
    expect(getByText("Pista guardada correctamente")).toBeInTheDocument();
  });

  it("renders stacked cards with perimeter timer and suppresses circular countdown clock", () => {
    toast.info("Toast Uno", "Primer mensaje");
    toast.warning("Toast Dos", "Segundo mensaje");
    const { container, getAllByRole } = render(React.createElement(ToastContainer));

    // Debe renderizar ambas alertas
    const alerts = getAllByRole("alert");
    expect(alerts).toHaveLength(2);

    // 1. Supresión del reloj circular previo: ningún elemento debe tener id toast-clock-grad
    expect(container.querySelector('[id^="toast-clock-grad-"]')).toBeNull();

    // 2. Temporizador perimetral animado: debe existir <rect> con toast-perimeter
    const perimeterRects = container.querySelectorAll("rect[pathLength='100']");
    expect(perimeterRects.length).toBe(2);

    // 3. Tarjeta superior al frente (Toast Dos) y previa detrás con escala reducida
    const frontCard = alerts[1]; // Último añadido
    const backCard = alerts[0];
    expect(frontCard.style.transform).toContain("scale(1)");
    expect(backCard.style.transform).toContain("scale(0.94)");

    // 4. Al pasar el cursor (hover), la pila se expande
    const hoverContainer = container.querySelector(".pointer-events-auto");
    expect(hoverContainer).not.toBeNull();
    if (hoverContainer) {
      fireEvent.mouseEnter(hoverContainer);
      expect(backCard.style.transform).toContain("scale(1)");

      fireEvent.mouseLeave(hoverContainer);
      expect(backCard.style.transform).toContain("scale(0.94)");
    }
  });

  it("enforces strict visual limit of 3 visible cards, shows +N badge, and prioritizes by severity", () => {
    // Agregamos 5 toasts: 4 informativos y 1 de error crítico
    toast.info("Descarga 1", "Pista 1");
    toast.info("Descarga 2", "Pista 2");
    toast.info("Descarga 3", "Pista 3");
    toast.info("Descarga 4", "Pista 4");
    const errorId = toast.error("Fallo crítico", "Error en red");

    // En memoria el store debe retener los 5 toasts sin descartarlos prematuramente
    expect(useToastStore.getState().toasts).toHaveLength(5);

    const { getAllByRole, getByText } = render(React.createElement(ToastContainer));

    // Tope visual estricto: solo 3 tarjetas físicas en el DOM
    const visibleAlerts = getAllByRole("alert");
    expect(visibleAlerts).toHaveLength(3);

    // Priorización por severidad: la tarjeta de error debe situarse al frente (scale 1)
    const frontAlert = visibleAlerts[visibleAlerts.length - 1];
    expect(frontAlert).toHaveTextContent("Fallo crítico");
    expect(frontAlert.style.transform).toContain("scale(1)");

    // Badge numérico indicador (+2 más esperando en la cola)
    expect(getByText("+2 más")).toBeInTheDocument();

    // Drenaje secuencial: al descartar el error, el siguiente toast pasa al frente y el badge decrece a +1
    act(() => {
      toast.dismiss(errorId);
    });
    expect(useToastStore.getState().toasts).toHaveLength(4);
  });

  it("renders contextual action button, defaults duration to 7000ms, and executes callbacks on click", () => {
    let actionExecuted = false;
    let dismissCallbackExecuted = false;

    const id = toast.success("Descarga completada", "Canción lista en biblioteca", {
      action: {
        label: "Ver en biblioteca",
        onClick: () => {
          actionExecuted = true;
        },
      },
      onDismissCallback: () => {
        dismissCallbackExecuted = true;
      },
    });

    const toastItem = useToastStore.getState().toasts.find((t) => t.id === id);
    expect(toastItem).toBeDefined();
    expect(toastItem?.duration).toBe(7000);
    expect(toastItem?.action?.label).toBe("Ver en biblioteca");

    const { getByText } = render(React.createElement(ToastContainer));
    const actionBtn = getByText("Ver en biblioteca");
    expect(actionBtn).toBeInTheDocument();
    expect(actionBtn.tagName).toBe("BUTTON");

    // Al hacer clic en el botón de acción: ejecuta onClick, onDismissCallback y remueve el toast
    act(() => {
      fireEvent.click(actionBtn);
    });

    expect(actionExecuted).toBe(true);
    expect(dismissCallbackExecuted).toBe(true);
    expect(useToastStore.getState().toasts.some((t) => t.id === id)).toBe(false);
  });

  it("executes onDismissCallback when toast is dismissed manually", () => {
    let dismissCallbackCount = 0;
    const id = toast.info("Notificación con callback", "Detalle", {
      onDismissCallback: () => {
        dismissCallbackCount++;
      },
    });

    expect(useToastStore.getState().toasts).toHaveLength(1);
    act(() => {
      toast.dismiss(id);
    });

    expect(dismissCallbackCount).toBe(1);
    expect(useToastStore.getState().toasts).toHaveLength(0);
  });

  it("sorts toasts by severity (error > warning > success > info) and then FIFO", () => {
    const list = [
      {
        id: "1",
        title: "Info 1",
        variant: "info" as const,
        duration: 3000,
        createdAt: 100,
      },
      {
        id: "2",
        title: "Success 1",
        variant: "success" as const,
        duration: 3000,
        createdAt: 200,
      },
      {
        id: "3",
        title: "Error 1",
        variant: "error" as const,
        duration: 3000,
        createdAt: 300,
      },
      {
        id: "4",
        title: "Warning 1",
        variant: "warning" as const,
        duration: 3000,
        createdAt: 400,
      },
      {
        id: "5",
        title: "Error 2",
        variant: "error" as const,
        duration: 3000,
        createdAt: 150,
      },
    ];

    const sorted = [...list].sort(sortToastsByPriority);
    // Errores primero ordenados por createdAt (150 antes de 300)
    expect(sorted[0].id).toBe("5"); // Error 2 (t=150)
    expect(sorted[1].id).toBe("3"); // Error 1 (t=300)
    expect(sorted[2].id).toBe("4"); // Warning 1
    expect(sorted[3].id).toBe("2"); // Success 1
    expect(sorted[4].id).toBe("1"); // Info 1
  });
});

describe("usePlayerStore - queue preservation and corrupted tracks", () => {
  const trackA: Track = { ...sampleTrack, id: 10, youtube_id: "track_A", title: "A" };
  const trackB: Track = { ...sampleTrack, id: 20, youtube_id: "track_B", title: "B" };
  const trackC: Track = { ...sampleTrack, id: 30, youtube_id: "track_C", title: "C" };

  beforeEach(() => {
    usePlayerStore.getState().clearQueue();
  });

  it("preserves currently playing track and updates queue according to Spotify standard in shuffle mode", () => {
    const store = usePlayerStore.getState();
    store.playTrack(trackB, [trackA, trackB, trackC]);
    if (!store.isShuffle) {
      store.toggleShuffle();
    }
    expect(usePlayerStore.getState().isShuffle).toBe(true);

    // Reproducir todos con filtro [trackA, trackB, trackC]
    usePlayerStore.getState().setQueuePreservingCurrent([trackA, trackB, trackC]);
    const updated = usePlayerStore.getState();
    // Canción actual debe mantenerse en la posición #0 en shuffle
    expect(updated.queue[0].youtube_id).toBe("track_B");
    expect(updated.currentIndex).toBe(0);
    expect(updated.queue).toHaveLength(3);
  });

  it("preserves currently playing track and places index in order when shuffle is off", () => {
    const store = usePlayerStore.getState();
    if (store.isShuffle) {
      store.toggleShuffle();
    }
    expect(usePlayerStore.getState().isShuffle).toBe(false);

    store.playTrack(trackB, [trackA, trackB, trackC]);
    usePlayerStore.getState().setQueuePreservingCurrent([trackA, trackB, trackC]);
    const updated = usePlayerStore.getState();
    expect(updated.currentIndex).toBe(1);
    expect(updated.queue[1].youtube_id).toBe("track_B");
  });

  it("marks and unmarks corrupted tracks", () => {
    const store = usePlayerStore.getState();
    expect(store.corruptedTrackIds).toEqual([]);

    store.markTrackCorrupted("corrupt_1");
    expect(usePlayerStore.getState().corruptedTrackIds).toContain("corrupt_1");

    store.markTrackCorrupted("corrupt_1"); // idempotente
    expect(usePlayerStore.getState().corruptedTrackIds).toHaveLength(1);

    store.clearCorruptedTrack("corrupt_1");
    expect(usePlayerStore.getState().corruptedTrackIds).toHaveLength(0);
  });

  it("does not leave isLoadingTrack stuck on true when playing the already active track", () => {
    const store = usePlayerStore.getState();
    store.playTrack(trackA, [trackA, trackB]);
    expect(usePlayerStore.getState().isLoadingTrack).toBe(true);

    // Simular que el audio ya terminó de cargar
    store.setIsLoadingTrack(false);
    expect(usePlayerStore.getState().isLoadingTrack).toBe(false);

    // Re-invocar playTrack sobre la misma canción
    usePlayerStore.getState().playTrack(trackA);
    // No debe ponerse en true si es la misma canción ya cargada
    expect(usePlayerStore.getState().isLoadingTrack).toBe(false);
  });

  it("restores original normal queue and sets correct index when toggling shuffle off", () => {
    const store = usePlayerStore.getState();
    // Iniciar con lista ordenada A, B, C
    store.playTrack(trackA, [trackA, trackB, trackC]);
    // Activar shuffle
    if (!usePlayerStore.getState().isShuffle) {
      store.toggleShuffle();
    }
    expect(usePlayerStore.getState().isShuffle).toBe(true);

    // Desactivar shuffle: debe volver al orden normal [A, B, C]
    store.toggleShuffle();
    const state = usePlayerStore.getState();
    expect(state.isShuffle).toBe(false);
    expect(state.queue.map((t) => t.youtube_id)).toEqual([
      "track_A",
      "track_B",
      "track_C",
    ]);
    expect(state.currentIndex).toBe(0);
  });

  it("toggles and sets Now Playing expansion state", () => {
    const store = usePlayerStore.getState();
    expect(store.isNowPlayingExpanded).toBe(false);

    store.setNowPlayingExpanded(true);
    expect(usePlayerStore.getState().isNowPlayingExpanded).toBe(true);

    store.toggleNowPlayingExpanded();
    expect(usePlayerStore.getState().isNowPlayingExpanded).toBe(false);
  });

  it("updates track metadata reactively on currentTrack and queue", () => {
    const store = usePlayerStore.getState();
    store.playTrack(sampleTrack, [sampleTrack]);
    expect(usePlayerStore.getState().currentTrack?.liked).toBe(true);

    store.updateTrackMetadata({ youtube_id: sampleTrack.youtube_id, liked: false });
    expect(usePlayerStore.getState().currentTrack?.liked).toBe(false);
    expect(usePlayerStore.getState().queue[0].liked).toBe(false);
  });

  it("protects boundaries and avoids freezing isLoadingTrack on playNext", () => {
    const store = usePlayerStore.getState();
    usePlayerStore.setState({ repeatMode: "off" });
    store.playTrack(sampleTrack, [sampleTrack]);
    store.setIsLoadingTrack(false);
    store.setCurrentTime(45);

    // 1. Con repeatMode "off" y cola de 1 pista, playNext debe ser no-op y no desincronizar
    expect(usePlayerStore.getState().repeatMode).toBe("off");
    store.playNext();
    expect(usePlayerStore.getState().isPlaying).toBe(true);
    expect(usePlayerStore.getState().currentTime).toBe(45);
    expect(usePlayerStore.getState().isLoadingTrack).toBe(false);

    // 2. Con repeatMode "one", playNext debe reiniciar a tiempo 0 sin dejar isLoadingTrack en true
    usePlayerStore.setState({ repeatMode: "one" });
    store.playNext();
    expect(usePlayerStore.getState().currentTime).toBe(0);
    expect(usePlayerStore.getState().seekTarget).toBe(0);
    expect(usePlayerStore.getState().isLoadingTrack).toBe(false);

    // 3. Con cola de varias pistas en repeatMode "all", playNext al final de la cola debe envolver al inicio
    usePlayerStore.setState({ repeatMode: "all" });
    store.playTrack(trackC, [trackA, trackB, trackC]);
    store.setIsLoadingTrack(false);
    expect(usePlayerStore.getState().currentIndex).toBe(2);

    store.playNext();
    expect(usePlayerStore.getState().currentIndex).toBe(0);
    expect(usePlayerStore.getState().currentTrack?.youtube_id).toBe("track_A");
    expect(usePlayerStore.getState().isLoadingTrack).toBe(true); // Nueva pista distinta
  });

  it("protects boundaries, rewinds when currentTime > 3s, and wraps on repeatMode all in playPrevious", () => {
    const store = usePlayerStore.getState();
    store.playTrack(trackA, [trackA, trackB, trackC]);
    store.setIsLoadingTrack(false);
    usePlayerStore.setState({ repeatMode: "off" });

    // 1. En la primera pista con tiempo <= 3s y repeatMode "off", playPrevious debe ser no-op
    store.setCurrentTime(2);
    store.playPrevious();
    expect(usePlayerStore.getState().currentIndex).toBe(0);
    expect(usePlayerStore.getState().currentTime).toBe(2);
    expect(usePlayerStore.getState().isLoadingTrack).toBe(false);

    // 2. En la primera pista con tiempo > 3s, playPrevious debe reiniciar a 0 sin cambiar índice ni congelar
    store.setCurrentTime(15);
    store.playPrevious();
    expect(usePlayerStore.getState().currentIndex).toBe(0);
    expect(usePlayerStore.getState().currentTime).toBe(0);
    expect(usePlayerStore.getState().seekTarget).toBe(0);
    expect(usePlayerStore.getState().isLoadingTrack).toBe(false);

    // 3. En la primera pista con repeatMode "all" y tiempo <= 3s, playPrevious envuelve a la última pista
    usePlayerStore.setState({ repeatMode: "all" });
    store.setCurrentTime(1);
    store.playPrevious();
    expect(usePlayerStore.getState().currentIndex).toBe(2);
    expect(usePlayerStore.getState().currentTrack?.youtube_id).toBe("track_C");
    expect(usePlayerStore.getState().isLoadingTrack).toBe(true);

    // 4. En pista intermedia, playPrevious retrocede a la anterior
    store.playPrevious();
    expect(usePlayerStore.getState().currentIndex).toBe(1);
    expect(usePlayerStore.getState().currentTrack?.youtube_id).toBe("track_B");
  });
});

describe("Visualizer API and Registry", () => {
  it("initializes with all 6 built-in visualizer modules", () => {
    const vinyl = getVisualizer("vinyl");
    expect(vinyl).toBeDefined();
    expect(vinyl?.metadata.id).toBe("vinyl");
    expect(vinyl?.metadata.name).toContain("Vinilo");

    const spectrum = getVisualizer("spectrum");
    expect(spectrum).toBeDefined();
    expect(spectrum?.metadata.id).toBe("spectrum");

    const ambientAura = getVisualizer("ambient-aura");
    expect(ambientAura).toBeDefined();
    expect(ambientAura?.metadata.id).toBe("ambient-aura");

    const coverWaves = getVisualizer("cover-waves");
    expect(coverWaves).toBeDefined();
    expect(coverWaves?.metadata.id).toBe("cover-waves");

    const physicalCase = getVisualizer("physical-case");
    expect(physicalCase).toBeDefined();
    expect(physicalCase?.metadata.id).toBe("physical-case");
    expect(physicalCase?.metadata.name).toContain("Estuche");

    const staticDisc = getVisualizer("static-disc");
    expect(staticDisc).toBeDefined();
    expect(staticDisc?.metadata.id).toBe("static-disc");
    expect(staticDisc?.metadata.name).toContain("Estático");

    expect(getAllVisualizers().length).toBe(6);
  });

  it("allows registering and unregistering custom visualizer modules (Export API)", () => {
    const DummyComponent = () => null;

    registerVisualizer({
      metadata: {
        id: "custom-neon-wave",
        name: "Onda Neón Personalizada",
        description: "Visualizador de prueba creado mediante la API pública",
        version: "1.0.0",
      },
      Component: DummyComponent,
    });

    const registered = getVisualizer("custom-neon-wave");
    expect(registered).toBeDefined();
    expect(registered?.metadata.name).toBe("Onda Neón Personalizada");

    visualizerRegistry.unregister("custom-neon-wave");
    expect(getVisualizer("custom-neon-wave")).toBeUndefined();
  });

  it("manages active visualizer selection and persistence in useVisualizerStore", () => {
    const store = useVisualizerStore.getState();
    expect(store.activeVisualizerId).toBe("vinyl");

    store.setActiveVisualizer("custom_mode");
    expect(useVisualizerStore.getState().activeVisualizerId).toBe("custom_mode");
    expect(window.localStorage.getItem("ytms_active_visualizer")).toBe("custom_mode");

    // Restaurar a vinyl
    store.setActiveVisualizer("vinyl");
  });

  it("handles null and empty image URLs gracefully in useCoverDominantColor", () => {
    const { result } = renderHook(() => useCoverDominantColor(null));
    expect(result.current).toBeNull();

    const { result: emptyResult } = renderHook(() => useCoverDominantColor(""));
    expect(emptyResult.current).toBeNull();
  });
});

describe("Error Logs and Diagnostics Subsystem (useLogStore & logger)", () => {
  it("records logs with timestamps and formats text export accurately", async () => {
    useFeatureFlagsStore.setState({ logLevel: "info" });
    const { useLogStore, logger, formatLogTimestamp } =
      await import("@/stores/useLogStore");
    const store = useLogStore.getState();
    store.clearLogs();
    expect(useLogStore.getState().logs).toHaveLength(0);

    // Formateador de fecha
    const ts = formatLogTimestamp(new Date("2026-11-16T12:00:00"));
    expect(ts).toBe("2026-11-16 12:00:00");

    // Registro mediante logger global
    logger.error(
      "Fallo de conexión",
      "El microservicio Go rechazó la petición",
      "streaming",
    );
    logger.warn("Poco espacio en disco", "Quedan menos de 500 MB", "system");
    logger.info("Sincronización iniciada", "Verificando integridad", "library");

    const currentLogs = useLogStore.getState().logs;
    expect(currentLogs).toHaveLength(3);
    expect(currentLogs[0].level).toBe("error");
    expect(currentLogs[0].context).toBe("streaming");
    expect(currentLogs[0].formattedTime).toMatch(
      /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
    );

    // Exportación de reporte
    const report = useLogStore.getState().exportLogsAsText();
    expect(report).toContain("REPORTE DE ERRORES Y DIAGNÓSTICO");
    expect(report).toContain("Fallo de conexión");
    expect(report).toContain("[ERROR]");
    expect(report).toContain("[streaming]");

    // Limpieza
    store.clearLogs();
    expect(useLogStore.getState().logs).toHaveLength(0);
  });

  it("automatically intercepts toast.error and toast.warning into useLogStore", async () => {
    useFeatureFlagsStore.setState({ logLevel: "warn" });
    const { useLogStore } = await import("@/stores/useLogStore");
    const { toast } = await import("@/stores/useToastStore");

    useLogStore.getState().clearLogs();

    toast.error("Error de descarga", "404 Video Unavailable");
    toast.warning("Aviso de red", "Conexión lenta detectada");

    const captured = useLogStore.getState().logs;
    expect(captured).toHaveLength(2);
    expect(captured[0].title).toBe("Error de descarga");
    expect(captured[0].level).toBe("error");
    expect(captured[0].context).toBe("toast");

    expect(captured[1].title).toBe("Aviso de red");
    expect(captured[1].level).toBe("warn");
    expect(captured[1].context).toBe("toast");

    useLogStore.getState().clearLogs();
  });

  describe("Playlists Sequential Navigation (PlaylistsView)", () => {
    const samplePlaylist = {
      id: 101,
      title: "Synthwave Vibes",
      youtube_playlist_id: "PL1234567890",
      cover_path: "/workspace/thumbnails/cover.jpg",
      track_count: 1,
      created_at: "2026-11-18T10:00:00Z",
    };

    const samplePlaylist2 = {
      id: 102,
      title: "Lo-Fi Study",
      youtube_playlist_id: null,
      cover_path: null,
      track_count: 0,
      created_at: "2026-11-18T11:00:00Z",
    };

    beforeEach(() => {
      useLibraryStore.setState({
        playlists: [samplePlaylist, samplePlaylist2],
        activePlaylist: null,
        tracks: [sampleTrack],
        playlistTrackMap: { [sampleTrack.id]: [101] },
      });
    });

    it("renders main view with full-width playlist grid and metadata when activePlaylist is null", () => {
      render(React.createElement(PlaylistsView));

      expect(screen.getByText("Tus Playlists")).toBeInTheDocument();
      expect(screen.getByText("Synthwave Vibes")).toBeInTheDocument();
      expect(screen.getByText("Lo-Fi Study")).toBeInTheDocument();
      expect(screen.getByTitle("Sincronizada con YouTube")).toBeInTheDocument();
      expect(screen.queryByText("PL1234567890")).not.toBeInTheDocument();
      expect(screen.getByTitle("Vista en cuadrícula")).toBeInTheDocument();
      expect(screen.getByTitle("Vista en lista")).toBeInTheDocument();
    });

    it("filters playlists via search query in main view", () => {
      render(React.createElement(PlaylistsView));

      const searchInput = screen.getByPlaceholderText("Buscar playlist...");
      fireEvent.change(searchInput, { target: { value: "Synth" } });

      expect(screen.getByText("Synthwave Vibes")).toBeInTheDocument();
      expect(screen.queryByText("Lo-Fi Study")).not.toBeInTheDocument();
    });

    it("switches view mode between grid and list", () => {
      render(React.createElement(PlaylistsView));

      const listBtn = screen.getByTitle("Vista en lista");
      fireEvent.click(listBtn);

      expect(screen.getByText("Synthwave Vibes")).toBeInTheDocument();
      expect(screen.getByText("Lo-Fi Study")).toBeInTheDocument();
    });

    it("renders sequential detail view with return button and breadcrumbs when a playlist is active", () => {
      useLibraryStore.setState({
        activePlaylist: {
          playlist: samplePlaylist,
          tracks: [sampleTrack],
        },
      });

      render(React.createElement(PlaylistsView));

      expect(screen.getByText("Volver a Playlists")).toBeInTheDocument();
      expect(screen.getByText("Playlists")).toBeInTheDocument();
      expect(
        screen.getByRole("heading", { level: 1, name: "Synthwave Vibes" }),
      ).toBeInTheDocument();
      expect(screen.getByText("Never Gonna Give You Up")).toBeInTheDocument();
      expect(screen.getByText("Rick Astley")).toBeInTheDocument();
      expect(screen.getByText("Reproducir Playlist")).toBeInTheDocument();
    });

    it("returns to main playlists list view when clicking 'Volver a Playlists'", () => {
      useLibraryStore.setState({
        activePlaylist: {
          playlist: samplePlaylist,
          tracks: [sampleTrack],
        },
      });

      render(React.createElement(PlaylistsView));

      const backButton = screen.getByText("Volver a Playlists");
      fireEvent.click(backButton);

      expect(useLibraryStore.getState().activePlaylist).toBeNull();
    });
  });

  describe("HomeView Playlists Quick Play & Active State", () => {
    const pl1 = {
      id: 1,
      title: "Rock Classics",
      youtube_playlist_id: null,
      cover_path: null,
      track_count: 1,
      created_at: "2026-11-18T10:00:00Z",
    };
    const pl2 = {
      id: 2,
      title: "Best of 80s",
      youtube_playlist_id: null,
      cover_path: null,
      track_count: 1,
      created_at: "2026-11-18T10:00:00Z",
    };
    const plEmpty = {
      id: 3,
      title: "Empty Playlist",
      youtube_playlist_id: null,
      cover_path: null,
      track_count: 0,
      created_at: "2026-11-18T10:00:00Z",
    };

    beforeEach(() => {
      useLibraryStore.setState({
        playlists: [pl1, pl2, plEmpty],
        tracks: [sampleTrack],
        playlistTrackMap: { [sampleTrack.id]: [1, 2] },
      });
      usePlayerStore.getState().clearQueue();
    });

    it("does not falsely activate multiple playlist cards sharing the same track", () => {
      // Reproducir playlist 1
      usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack], 1);

      const onNavigate = vi.fn();
      render(React.createElement(HomeView, { onNavigate }));

      // Solo pl1 debe tener título 'Pausar playlist'
      const pl1Btn = screen.getByTitle("Pausar playlist");
      expect(pl1Btn).toBeInTheDocument();

      // pl2 NO debe tener 'Pausar playlist' sino 'Reproducir "Best of 80s"'
      const pl2Btn = screen.getByTitle('Reproducir "Best of 80s"');
      expect(pl2Btn).toBeInTheDocument();
    });

    it("switches playback to selected playlist instead of pausing when clicking another playlist sharing the track", () => {
      // Iniciar reproduciendo playlist 1
      usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack], 1);

      const onNavigate = vi.fn();
      render(React.createElement(HomeView, { onNavigate }));

      // Clic en Quick Play de playlist 2
      const pl2Btn = screen.getByTitle('Reproducir "Best of 80s"');
      fireEvent.click(pl2Btn);

      // Debe conmutar activePlaylistId a 2 en lugar de pausar
      expect(usePlayerStore.getState().activePlaylistId).toBe(2);
      expect(usePlayerStore.getState().isPlaying).toBe(true);
    });

    it("renders disabled Quick Play button with feedback for empty playlists without screen jump", () => {
      const onNavigate = vi.fn();
      render(React.createElement(HomeView, { onNavigate }));

      const emptyBtn = screen.getByTitle("Esta playlist no tiene canciones");
      expect(emptyBtn).toBeInTheDocument();

      fireEvent.click(emptyBtn);
      // No debe redirigir a playlists
      expect(onNavigate).not.toHaveBeenCalled();
    });

    it("aligns playlist title and duration horizontally on first line and song count on second line", () => {
      const onNavigate = vi.fn();
      render(React.createElement(HomeView, { onNavigate }));

      // Buscar tarjeta de playlist 1 ("Rock Classics")
      const titleEl = screen.getByTitle("Rock Classics");
      expect(titleEl).toBeInTheDocument();

      // El contenedor padre debe tener flex items-baseline justify-between y contener la duración
      const headerRow = titleEl.closest("div");
      expect(headerRow).not.toBeNull();
      expect(headerRow?.className).toContain("flex");
      expect(headerRow?.className).toContain("items-baseline");
      expect(headerRow?.className).toContain("justify-between");

      // La duración acumulada debe estar en la misma fila horizontal
      const durationSpan = headerRow?.querySelector("span");
      expect(durationSpan).not.toBeNull();
      expect(durationSpan?.textContent).toBe(formatHumanDuration(sampleTrack.duration));

      // El conteo de canciones debe ubicarse como elemento hermano inmediatamente después
      const countEl = headerRow?.nextElementSibling;
      expect(countEl).not.toBeNull();
      expect(countEl?.tagName.toLowerCase()).toBe("p");
      expect(countEl?.textContent).toContain("1 canción");
    });
  });

  describe("Instant Seek & Volume Thumbs (PersistentPlayer & NowPlayingView)", () => {
    beforeEach(() => {
      usePlayerStore.getState().clearQueue();
    });

    it("renders PersistentPlayer seek bar and volume indicator thumbs with transition-none for instant positioning", () => {
      usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack]);
      const { container } = render(React.createElement(PersistentPlayer));

      const thumbs = Array.from(container.querySelectorAll("div")).filter(
        (el) =>
          el.classList.contains("-translate-x-1/2") &&
          el.classList.contains("rounded-full") &&
          el.classList.contains("shadow-md") &&
          el.classList.contains("pointer-events-none"),
      );
      expect(thumbs.length).toBeGreaterThanOrEqual(2);
      for (const thumb of thumbs) {
        expect(thumb.className).toContain("transition-none");
        expect(thumb.className).not.toContain("transition-all");
      }
    });

    it("renders NowPlayingView seek bar and volume thumbs with transition-none", () => {
      usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack]);
      usePlayerStore.setState({ isNowPlayingExpanded: true });
      const { container } = render(React.createElement(NowPlayingView));

      // Buscar thumbs de seek y volume en la barra inferior de controles
      const thumbs = Array.from(container.querySelectorAll("div")).filter(
        (el) =>
          el.classList.contains("-translate-x-1/2") &&
          el.classList.contains("rounded-full") &&
          el.classList.contains("shadow-md") &&
          el.classList.contains("pointer-events-none"),
      );
      expect(thumbs.length).toBeGreaterThanOrEqual(2);
      for (const thumb of thumbs) {
        expect(thumb.className).toContain("transition-none");
        expect(thumb.className).not.toContain("transition-all");
      }
    });

    it("renders NowPlayingView volume controls responsively without disappearing on compact screens, providing vertical floating popover", () => {
      usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack]);
      usePlayerStore.setState({ isNowPlayingExpanded: true, volume: 0.6 });
      const { getByLabelText, queryByRole, getByRole } = render(
        React.createElement(NowPlayingView),
      );

      // 1. Control de volumen en modo compacto presente (nunca desaparece)
      const compactVolumeBtn = getByLabelText("Ajustar volumen");
      expect(compactVolumeBtn).toBeInTheDocument();
      expect(compactVolumeBtn).toHaveAttribute("aria-haspopup", "dialog");

      // 2. Control de volumen en modo escritorio también presente
      const desktopSlider = getByLabelText("Control de volumen");
      expect(desktopSlider).toBeInTheDocument();

      // 3. Abrir popover vertical en compacto
      const volumeContainer = compactVolumeBtn.closest(".relative");
      expect(volumeContainer).not.toBeNull();
      fireEvent.mouseEnter(volumeContainer!);

      const volumePopover = getByRole("dialog", {
        name: "Ajuste de volumen vertical flotante",
      });
      expect(volumePopover).toBeInTheDocument();

      // 4. Slider vertical accesible
      const verticalSlider = getByLabelText("Control de volumen vertical");
      expect(verticalSlider).toBeInTheDocument();

      // 5. Ajuste con rueda del ratón
      fireEvent.wheel(volumeContainer!, { deltaY: -100 });
      expect(usePlayerStore.getState().volume).toBe(0.65);

      // 6. Cerrar con Escape
      fireEvent.keyDown(window, { key: "Escape" });
      expect(
        queryByRole("dialog", { name: "Ajuste de volumen vertical flotante" }),
      ).toBeNull();
    });
  });

  describe("Responsive PlayerBar (PersistentPlayer)", () => {
    beforeEach(() => {
      usePlayerStore.getState().clearQueue();
    });

    it("renders both stacked progress bar for compact mode and centered progress bar for desktop", () => {
      usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack]);
      render(React.createElement(PersistentPlayer));

      const compactProgress = screen.getByLabelText("Progreso compacto de la canción");
      const desktopProgress = screen.getByLabelText("Progreso de la canción");

      expect(compactProgress).toBeInTheDocument();
      expect(desktopProgress).toBeInTheDocument();

      // Verificar que el contenedor compacto usa lg:hidden y el desktop usa hidden lg:flex
      const compactContainer = compactProgress.closest(".lg\\:hidden");
      expect(compactContainer).not.toBeNull();

      const desktopContainer = desktopProgress.closest(".hidden.lg\\:flex");
      expect(desktopContainer).not.toBeNull();
    });

    it("provides unified vertical floating volume popover on hover/click and wheel scroll in both compact and desktop layouts", () => {
      usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack]);
      usePlayerStore.getState().setVolume(0.5);
      render(React.createElement(PersistentPlayer));

      // Botones trigger de volumen flotante unificado en ambas vistas (compacta y escritorio)
      const volumeBtns = screen.getAllByLabelText("Ajustar volumen");
      expect(volumeBtns.length).toBeGreaterThanOrEqual(2);

      const compactVolumeBtn = volumeBtns[0];
      expect(compactVolumeBtn).toBeInTheDocument();
      expect(compactVolumeBtn).toHaveAttribute("aria-haspopup", "dialog");

      // Inicialmente el popover de volumen vertical flotante no está abierto
      expect(
        screen.queryByRole("dialog", { name: "Ajuste de volumen vertical flotante" }),
      ).toBeNull();

      // Probar ajuste directo con rueda del ratón (Scroll Wheel)
      const volumeContainer = compactVolumeBtn.closest(".relative");
      expect(volumeContainer).not.toBeNull();
      fireEvent.wheel(volumeContainer!, { deltaY: -100 }); // scroll up -> sube volumen +0.05
      expect(usePlayerStore.getState().volume).toBe(0.55);

      // Al acercar el ratón (hover / mouseEnter) al contenedor de volumen, se muestra el popover vertical flotante
      fireEvent.mouseEnter(volumeContainer!);

      const volumePopover = screen.getByRole("dialog", {
        name: "Ajuste de volumen vertical flotante",
      });
      expect(volumePopover).toBeInTheDocument();

      // Dentro del popover se encuentra el slider de volumen vertical
      const verticalSlider = screen.getByLabelText("Control de volumen vertical");
      expect(verticalSlider).toBeInTheDocument();

      // Cerrar con Escape
      fireEvent.keyDown(window, { key: "Escape" });
      expect(
        screen.queryByRole("dialog", { name: "Ajuste de volumen vertical flotante" }),
      ).toBeNull();
    });

    it("prioritizes essential playback controls and applies responsive visibility to secondary controls", () => {
      const sampleTrack2: Track = {
        ...sampleTrack,
        id: 2,
        youtube_id: "dQw4w9WgXc2",
        title: "Track 2",
      };
      const sampleTrack3: Track = {
        ...sampleTrack,
        id: 3,
        youtube_id: "dQw4w9WgXc3",
        title: "Track 3",
      };
      usePlayerStore
        .getState()
        .playTrack(sampleTrack2, [sampleTrack, sampleTrack2, sampleTrack3]);
      usePlayerStore.setState({ isLoadingTrack: false, isPlaying: true });
      render(React.createElement(PersistentPlayer));

      // Controles esenciales: Play/Pause, Anterior, Siguiente siempre presentes en ambos layouts
      const playPauseBtns = screen.getAllByLabelText("Pausar");
      const prevBtns = screen.getAllByTitle("Anterior");
      const nextBtns = screen.getAllByTitle("Siguiente");

      expect(playPauseBtns.length).toBeGreaterThanOrEqual(2);
      expect(prevBtns.length).toBeGreaterThanOrEqual(2);
      expect(nextBtns.length).toBeGreaterThanOrEqual(2);

      // Controles secundarios (Repeat y Shuffle) en layout compacto tienen clases responsivas para pantallas pequeñas
      const repeatBtns = screen.getAllByTitle(/^Modo repetición:/);
      const shuffleBtns = screen.getAllByTitle(/^Modo aleatorio:/);

      expect(repeatBtns[0].className).toContain("hidden");
      expect(repeatBtns[0].className).toContain("sm:inline-flex");
      expect(shuffleBtns[0].className).toContain("hidden");
      expect(shuffleBtns[0].className).toContain("sm:inline-flex");
    });

    it("renders queue button in player bar and automatically closes queue popover on outside clicks or Escape", () => {
      usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack]);
      const { container } = render(React.createElement(PersistentPlayer));

      // Botón de cola visible en vista de reproductor (en layout compacto y de escritorio)
      const queueBtns = screen.getAllByTitle("Mostrar cola de reproducción");
      expect(queueBtns.length).toBeGreaterThanOrEqual(2);

      // Abrir cola de reproducción mediante el primer botón
      fireEvent.click(queueBtns[0]);
      expect(screen.getByText(/Cola de Reproducción/i)).toBeInTheDocument();

      // Clic externo fuera del contenedor de la cola
      fireEvent.mouseDown(container);
      expect(screen.queryByText(/Cola de Reproducción/i)).toBeNull();

      // Volver a abrir y verificar cierre con Escape
      fireEvent.click(queueBtns[0]);
      expect(screen.getByText(/Cola de Reproducción/i)).toBeInTheDocument();
      fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByText(/Cola de Reproducción/i)).toBeNull();
    });

    it("disables SkipForward and SkipBack conditionally based on queue position and repeatMode", () => {
      // 1. Cola de 1 sola pista, repeatMode off, currentTime <= 3s -> ambos deshabilitados con tooltips dinámicos explicativos
      usePlayerStore.getState().playTrack(sampleTrack, [sampleTrack]);
      usePlayerStore.setState({ repeatMode: "off", currentTime: 0 });
      const { rerender } = render(React.createElement(PersistentPlayer));

      const nextBtns = screen.getAllByTitle("Fin de la cola");
      const prevBtns = screen.getAllByTitle("Inicio de la cola");

      for (const btn of nextBtns) {
        expect(btn).toBeDisabled();
      }
      for (const btn of prevBtns) {
        expect(btn).toBeDisabled();
      }

      // 2. Misma pista pero currentTime > 3s -> SkipBack habilitado para reiniciar pista, SkipForward deshabilitado
      usePlayerStore.setState({ currentTime: 10 });
      rerender(React.createElement(PersistentPlayer));

      for (const btn of screen.getAllByTitle("Fin de la cola")) {
        expect(btn).toBeDisabled();
      }
      for (const btn of screen.getAllByTitle("Reiniciar canción")) {
        expect(btn).not.toBeDisabled();
      }

      // 3. Activar repeatMode "all" -> ambos habilitados con tooltips estándar
      usePlayerStore.setState({ repeatMode: "all", currentTime: 0 });
      rerender(React.createElement(PersistentPlayer));

      for (const btn of screen.getAllByTitle("Siguiente")) {
        expect(btn).not.toBeDisabled();
      }
      for (const btn of screen.getAllByTitle("Anterior")) {
        expect(btn).not.toBeDisabled();
      }
    });
  });

  describe("Track Origin Discrimination & Local Tracks Likes Handling (TrackRow & useLibraryStore)", () => {
    it("renders local tracks with 'Local' badge and local favorite tooltip without YouTube watch link", () => {
      useFeatureFlagsStore.setState({ likes: true, youtubeAccount: false });
      const localTrack: Track = {
        ...sampleTrack,
        id: 99,
        youtube_id: "local_rec_01",
        title: "Audio Grabación Local",
        artist: "Artista Local",
        origin: "local",
        liked: true,
        synced: false,
      };

      const { container } = render(
        React.createElement(TrackRow, {
          track: localTrack,
          isCurrent: false,
          isPlaying: false,
          playlists: [],
          onPlay: vi.fn(),
          onEnqueue: vi.fn(),
          onToggleLike: vi.fn(),
          onDelete: vi.fn(),
          onTogglePlaylist: vi.fn(),
        }),
      );

      expect(screen.getByText("Local")).toBeInTheDocument();
      expect(screen.getByTitle("Me gusta (Guardado local)")).toBeInTheDocument();
      const heartIcon = container.querySelector("svg.lucide-heart");
      expect(heartIcon?.getAttribute("class")).toContain("fill-primary");
      expect(heartIcon?.getAttribute("class")).toContain("text-primary");
    });

    it("renders synced tracks with red filled heart when liked and red border when not liked", () => {
      useFeatureFlagsStore.setState({ likes: true, youtubeAccount: true });
      const syncedTrack: Track = {
        ...sampleTrack,
        id: 101,
        youtube_id: "yt_synced_01",
        origin: "youtube",
        liked: false,
        synced: true,
      };

      const { container, rerender } = render(
        React.createElement(TrackRow, {
          track: syncedTrack,
          isCurrent: false,
          isPlaying: false,
          playlists: [],
          onPlay: vi.fn(),
          onEnqueue: vi.fn(),
          onToggleLike: vi.fn(),
          onDelete: vi.fn(),
          onTogglePlaylist: vi.fn(),
        }),
      );

      // Borde rojo si está sincronizado sin like
      let heartIcon = container.querySelector("svg.lucide-heart");
      expect(heartIcon?.getAttribute("class")).toContain("text-rose-500");
      expect(heartIcon?.getAttribute("class")).not.toContain(
        "fill-rose-500 text-rose-500",
      );

      // Rellenado rojo si está sincronizado con like
      rerender(
        React.createElement(TrackRow, {
          track: { ...syncedTrack, liked: true },
          isCurrent: false,
          isPlaying: false,
          playlists: [],
          onPlay: vi.fn(),
          onEnqueue: vi.fn(),
          onToggleLike: vi.fn(),
          onDelete: vi.fn(),
          onTogglePlaylist: vi.fn(),
        }),
      );

      heartIcon = container.querySelector("svg.lucide-heart");
      expect(heartIcon?.getAttribute("class")).toContain("fill-rose-500");
      expect(heartIcon?.getAttribute("class")).toContain("text-rose-500");
    });

    it("manages local track likes optimistically in useLibraryStore without YouTube error toast", async () => {
      const localTrack: Track = {
        ...sampleTrack,
        id: 100,
        youtube_id: "my_local_track_02",
        title: "Mi pista local",
        artist: "Desconocido",
        origin: "local",
        liked: false,
        synced: false,
      };

      useLibraryStore.setState({
        tracks: [localTrack],
        syncStatusByTrack: {},
      });

      // Simular respuesta de tauriApi.toggleTrackLike para pista local
      vi.spyOn(tauriApi, "toggleTrackLike").mockResolvedValueOnce({
        ...localTrack,
        liked: true,
        synced: false,
      });

      await useLibraryStore.getState().toggleLike("my_local_track_02", true);

      const updated = useLibraryStore
        .getState()
        .tracks.find((t) => t.youtube_id === "my_local_track_02");
      expect(updated?.liked).toBe(true);
      expect(
        useLibraryStore.getState().syncStatusByTrack["my_local_track_02"]?.status,
      ).toBe("local");
    });
  });

  describe("Instant Playback on Track Double Click (TrackRow & PlaylistsView)", () => {
    it("triggers onPlay when double clicking on the row container or title", () => {
      const onPlay = vi.fn();
      const { container } = render(
        React.createElement(TrackRow, {
          track: sampleTrack,
          isCurrent: false,
          isPlaying: false,
          playlists: [],
          onPlay,
          onEnqueue: vi.fn(),
          onToggleLike: vi.fn(),
          onDelete: vi.fn(),
          onTogglePlaylist: vi.fn(),
        }),
      );

      const titleElement = screen.getByText(sampleTrack.title);
      fireEvent.doubleClick(titleElement);
      expect(onPlay).toHaveBeenCalledTimes(1);
      expect(onPlay).toHaveBeenCalledWith(sampleTrack);

      const rowContainer = container.firstElementChild as HTMLElement;
      fireEvent.doubleClick(rowContainer);
      expect(onPlay).toHaveBeenCalledTimes(2);
    });

    it("does not trigger onPlay when double clicking interactive action controls (like, enqueue, playlist menu, action menu)", () => {
      useFeatureFlagsStore.setState({ likes: true, youtubeAccount: true });
      const onPlay = vi.fn();
      const onToggleLike = vi.fn();
      const onEnqueue = vi.fn();

      render(
        React.createElement(TrackRow, {
          track: sampleTrack,
          isCurrent: false,
          isPlaying: false,
          playlists: [],
          onPlay,
          onEnqueue,
          onToggleLike,
          onDelete: vi.fn(),
          onTogglePlaylist: vi.fn(),
        }),
      );

      const likeBtn = screen.getByTitle("Me gusta (Sincronizado con YouTube)");
      fireEvent.doubleClick(likeBtn);
      expect(onPlay).not.toHaveBeenCalled();

      const enqueueBtn = screen.getByTitle("Añadir a la cola");
      fireEvent.doubleClick(enqueueBtn);
      expect(onPlay).not.toHaveBeenCalled();

      const bookmarkBtn = screen.getByTitle("Añadir a playlist");
      fireEvent.doubleClick(bookmarkBtn);
      expect(onPlay).not.toHaveBeenCalled();

      const actionMenuBtn = screen.getByTitle("Opciones de la canción");
      fireEvent.doubleClick(actionMenuBtn);
      expect(onPlay).not.toHaveBeenCalled();
    });

    it("does not trigger onPlay on double click when track is missing", () => {
      const onPlay = vi.fn();
      const missingTrack: Track = {
        ...sampleTrack,
        is_missing: true,
      };

      render(
        React.createElement(TrackRow, {
          track: missingTrack,
          isCurrent: false,
          isPlaying: false,
          playlists: [],
          onPlay,
          onEnqueue: vi.fn(),
          onToggleLike: vi.fn(),
          onDelete: vi.fn(),
          onTogglePlaylist: vi.fn(),
        }),
      );

      const titleElement = screen.getByText(missingTrack.title);
      fireEvent.doubleClick(titleElement);
      expect(onPlay).not.toHaveBeenCalled();
    });
  });

  describe("useMediaSession native OS integration", () => {
    function MediaSessionTestComponent({
      audioRef,
    }: {
      audioRef: React.RefObject<HTMLAudioElement | null>;
    }) {
      useMediaSession(audioRef);
      return null;
    }

    beforeEach(() => {
      usePlayerStore.getState().clearQueue();
      usePlayerStore.setState({
        currentTrack: null,
        isPlaying: false,
        isLoadingTrack: false,
        currentTime: 0,
        duration: 100,
        seekTarget: null,
      });
      if ("mediaSession" in navigator) {
        navigator.mediaSession.metadata = null;
        navigator.mediaSession.playbackState = "none";
      }
    });

    it("publishes track metadata and fallback artwork to navigator.mediaSession", () => {
      const audioRef = { current: document.createElement("audio") };
      const { unmount } = render(
        React.createElement(MediaSessionTestComponent, { audioRef }),
      );

      // Sin pista activa: metadata es null y playbackState es none
      expect(navigator.mediaSession.metadata).toBeNull();
      expect(navigator.mediaSession.playbackState).toBe("none");

      // Establecemos pista sin thumbnail_path (debe usar fallback SVG)
      act(() => {
        usePlayerStore.setState({
          currentTrack: { ...sampleTrack, thumbnail_path: null },
          isPlaying: true,
          duration: 213,
          currentTime: 10,
        });
      });

      expect(navigator.mediaSession.metadata).not.toBeNull();
      expect(navigator.mediaSession.metadata?.title).toBe(sampleTrack.title);
      expect(navigator.mediaSession.metadata?.artist).toBe(sampleTrack.artist);
      expect(navigator.mediaSession.metadata?.artwork[0].src).toContain(
        "data:image/svg+xml",
      );
      expect(navigator.mediaSession.playbackState).toBe("playing");

      // Establecemos pista con thumbnail_path (debe usar resoluciones del cover)
      act(() => {
        usePlayerStore.setState({
          currentTrack: {
            ...sampleTrack,
            thumbnail_path: "/workspace/thumbnails/cover.jpg",
          },
        });
      });
      expect(navigator.mediaSession.metadata?.artwork[0].src).toContain("cover.jpg");

      unmount();
    });

    it("executes registered action handlers and respects conditional navigation blocking", () => {
      const audioEl = document.createElement("audio");
      const audioRef = { current: audioEl };
      render(React.createElement(MediaSessionTestComponent, { audioRef }));

      const handlers = (
        navigator.mediaSession as unknown as {
          _handlers: Map<string, (details?: unknown) => void>;
        }
      )._handlers;
      expect(handlers.has("play")).toBe(true);
      expect(handlers.has("pause")).toBe(true);
      expect(handlers.has("previoustrack")).toBe(true);
      expect(handlers.has("nexttrack")).toBe(true);
      expect(handlers.has("seekto")).toBe(true);

      // Play / Pause
      act(() => {
        handlers.get("play")!();
      });
      expect(usePlayerStore.getState().isPlaying).toBe(true);

      act(() => {
        handlers.get("pause")!();
      });
      expect(usePlayerStore.getState().isPlaying).toBe(false);

      // SeekTo
      act(() => {
        handlers.get("seekto")!({ seekTime: 45 });
      });
      expect(usePlayerStore.getState().seekTarget).toBe(45);

      // Previous track con currentTime > 3: reinicia a 0
      audioEl.currentTime = 5;
      act(() => {
        handlers.get("previoustrack")!();
      });
      expect(audioEl.currentTime).toBe(0);
      expect(usePlayerStore.getState().currentTime).toBe(0);
    });
  });

  describe("playPlaylist complete queue synchronization and integrity", () => {
    const track1: Track = {
      ...sampleTrack,
      id: 101,
      youtube_id: "yt_101",
      title: "Tema 1",
    };
    const track2: Track = {
      ...sampleTrack,
      id: 102,
      youtube_id: "yt_102",
      title: "Tema 2",
    };
    const track3: Track = {
      ...sampleTrack,
      id: 103,
      youtube_id: "yt_103",
      title: "Tema 3",
    };

    beforeEach(() => {
      usePlayerStore.getState().clearQueue();
      useToastStore.getState().clear();
      usePlayerStore.setState({
        currentTrack: null,
        isPlaying: false,
        activePlaylistId: null,
        isShuffle: false,
      });
    });

    it("displays info toast and does nothing when playlist has no playable tracks", () => {
      usePlayerStore.getState().playPlaylist([], 99);
      expect(usePlayerStore.getState().queue).toHaveLength(0);
      expect(useToastStore.getState().toasts).toHaveLength(1);
      expect(useToastStore.getState().toasts[0].title).toBe("Playlist sin canciones");
    });

    it("toggles play/pause when the queue is already complete and matches the playlist", () => {
      // Configuramos cola completa de 3 temas ya activa
      usePlayerStore.setState({
        queue: [track1, track2, track3],
        activePlaylistId: 77,
        isPlaying: false,
        currentTrack: track1,
      });

      usePlayerStore.getState().playPlaylist([track1, track2, track3], 77);
      // Solo debe alternar reproducción
      expect(usePlayerStore.getState().isPlaying).toBe(true);
      expect(usePlayerStore.getState().queue).toHaveLength(3);
      // No debe emitir toast de cola sincronizada
      expect(useToastStore.getState().toasts).toHaveLength(0);

      usePlayerStore.getState().playPlaylist([track1, track2, track3], 77);
      expect(usePlayerStore.getState().isPlaying).toBe(false);
    });

    it("populates missing tracks preserving currentTrack and emits feedback toast when queue is truncated", () => {
      // Sesión restaurada con solo 1 tema en cola de una playlist de 3
      usePlayerStore.setState({
        queue: [track2],
        activePlaylistId: 77,
        isPlaying: false,
        currentTrack: track2,
      });

      usePlayerStore.getState().playPlaylist([track1, track2, track3], 77);

      // Debe preservar track2 como activo e iniciar reproducción
      expect(usePlayerStore.getState().currentTrack?.youtube_id).toBe("yt_102");
      expect(usePlayerStore.getState().isPlaying).toBe(true);

      // La cola debe estar completa con los 3 temas
      expect(usePlayerStore.getState().queue).toHaveLength(3);
      expect(usePlayerStore.getState().currentIndex).toBe(1); // track2 está en índice 1

      // Debe emitir toast de sincronización
      const toasts = useToastStore.getState().toasts;
      expect(toasts.some((t) => t.title === "Cola sincronizada")).toBe(true);
    });

    it("preserves shuffle mode placing currentTrack at index 0 when completing truncated queue", () => {
      usePlayerStore.setState({
        queue: [track2],
        activePlaylistId: 77,
        isPlaying: false,
        currentTrack: track2,
        isShuffle: true,
      });

      usePlayerStore.getState().playPlaylist([track1, track2, track3], 77);

      expect(usePlayerStore.getState().queue).toHaveLength(3);
      expect(usePlayerStore.getState().queue[0].youtube_id).toBe("yt_102");
      expect(usePlayerStore.getState().currentIndex).toBe(0);
      expect(usePlayerStore.getState().originalQueue).toHaveLength(3);
    });

    it("switches cleanly starting from first track when currentTrack does not belong to playlist", () => {
      const otherTrack: Track = {
        ...sampleTrack,
        id: 999,
        youtube_id: "other_yt",
        title: "Otro",
      };
      usePlayerStore.setState({
        queue: [otherTrack],
        activePlaylistId: 55,
        isPlaying: true,
        currentTrack: otherTrack,
      });

      usePlayerStore.getState().playPlaylist([track1, track2, track3], 77);

      // Debe arrancar desde track1 de la nueva playlist
      expect(usePlayerStore.getState().currentTrack?.youtube_id).toBe("yt_101");
      expect(usePlayerStore.getState().activePlaylistId).toBe(77);
      expect(usePlayerStore.getState().queue).toHaveLength(3);
    });

    it("performs full Fisher-Yates random draw and preserves originalQueue when shuffle is active", () => {
      usePlayerStore.setState({
        currentTrack: null,
        queue: [],
        activePlaylistId: null,
        isPlaying: false,
        isShuffle: true,
      });

      // Simular random determinista para invertir orden: j siempre 0
      const randomSpy = vi.spyOn(Math, "random").mockReturnValue(0);

      usePlayerStore.getState().playPlaylist([track1, track2, track3], 88);

      randomSpy.mockRestore();

      const state = usePlayerStore.getState();
      expect(state.isPlaying).toBe(true);
      expect(state.activePlaylistId).toBe(88);
      expect(state.currentIndex).toBe(0);
      expect(state.queue).toHaveLength(3);
      // currentTrack debe coincidir exactamente con queue[0]
      expect(state.currentTrack?.youtube_id).toBe(state.queue[0].youtube_id);
      // originalQueue debe retener el orden canónico intacto
      expect(state.originalQueue.map((t) => t.youtube_id)).toEqual([
        "yt_101",
        "yt_102",
        "yt_103",
      ]);

      // Al desactivar shuffle, debe restaurarse la cola canónica manteniendo la pista activa
      state.toggleShuffle();
      const unshifted = usePlayerStore.getState();
      expect(unshifted.isShuffle).toBe(false);
      expect(unshifted.queue.map((t) => t.youtube_id)).toEqual([
        "yt_101",
        "yt_102",
        "yt_103",
      ]);
      expect(unshifted.queue[unshifted.currentIndex].youtube_id).toBe(
        state.currentTrack?.youtube_id,
      );
    });

    it("supports null playlistId from Library and emits contextual toast messages", () => {
      // Lista vacía sin playlistId especificado
      usePlayerStore.getState().playPlaylist([], null);
      expect(useToastStore.getState().toasts[0].title).toBe("Sin canciones");
      useToastStore.getState().clear();

      // Reproducción exitosa con playlistId = null
      usePlayerStore.getState().playPlaylist([track1, track2], null);
      const state = usePlayerStore.getState();
      expect(state.isPlaying).toBe(true);
      expect(state.activePlaylistId).toBeNull();
      expect(state.queue).toHaveLength(2);
    });

    it("keeps activePlaylistId null for preloaded single track until hydratePersistedPlaylist restores full playlist queue", () => {
      usePlayerStore.setState({
        currentTrack: track2,
        queue: [track2],
        originalQueue: [track2],
        currentIndex: 0,
        isPlaying: false,
        isShuffle: false,
        activePlaylistId: null,
        persistedPlaylistId: 42,
      });

      expect(usePlayerStore.getState().activePlaylistId).toBeNull();

      usePlayerStore.getState().hydratePersistedPlaylist([track1, track2, track3], 42);

      const state = usePlayerStore.getState();
      expect(state.activePlaylistId).toBe(42);
      expect(state.persistedPlaylistId).toBeNull();
      expect(state.isPlaying).toBe(false);
      expect(state.currentTrack?.youtube_id).toBe(track2.youtube_id);
      expect(state.queue).toHaveLength(3);
      expect(state.currentIndex).toBe(1);
    });

    it("clears persistedPlaylistId if preloaded track no longer belongs to that playlist", () => {
      usePlayerStore.setState({
        currentTrack: track3,
        queue: [track3],
        originalQueue: [track3],
        currentIndex: 0,
        isPlaying: false,
        activePlaylistId: null,
        persistedPlaylistId: 42,
      });

      usePlayerStore.getState().hydratePersistedPlaylist([track1, track2], 42);

      const state = usePlayerStore.getState();
      expect(state.activePlaylistId).toBeNull();
      expect(state.persistedPlaylistId).toBeNull();
      expect(state.queue).toHaveLength(1);
    });
  });

  describe("usePlayerControlTooltips dynamic tooltips and control states", () => {
    it("returns empty queue feedback when there is no currentTrack", () => {
      usePlayerStore.setState({
        currentTrack: null,
        queue: [],
        currentIndex: -1,
        isPlaying: false,
        isLoadingTrack: false,
      });

      const { result } = renderHook(() => usePlayerControlTooltips());
      expect(result.current.isNextDisabled).toBe(true);
      expect(result.current.isPreviousDisabled).toBe(true);
      expect(result.current.nextTooltip).toBe("Cola vacía");
      expect(result.current.previousTooltip).toBe("Cola vacía");
      expect(result.current.playPauseTooltip).toBe("Sin canciones en cola");
    });

    it("displays loading feedback on playPauseTooltip when loading track", () => {
      usePlayerStore.setState({
        currentTrack: sampleTrack,
        isLoadingTrack: true,
      });

      const { result } = renderHook(() => usePlayerControlTooltips());
      expect(result.current.playPauseTooltip).toBe("Cargando pista...");
    });

    it("displays Pausar when playing and Reanudar when paused with currentTime > 0", () => {
      usePlayerStore.setState({
        currentTrack: sampleTrack,
        isLoadingTrack: false,
        isPlaying: true,
        currentTime: 42,
      });

      const { result: playingRes } = renderHook(() => usePlayerControlTooltips());
      expect(playingRes.current.playPauseTooltip).toBe("Pausar");

      act(() => {
        usePlayerStore.setState({ isPlaying: false });
      });

      const { result: pausedRes } = renderHook(() => usePlayerControlTooltips());
      expect(pausedRes.current.playPauseTooltip).toBe("Reanudar");
    });

    it("computes accurate tooltips for repeat and shuffle modes", () => {
      usePlayerStore.setState({ repeatMode: "off", isShuffle: false });
      const { result: rOff } = renderHook(() => usePlayerControlTooltips());
      expect(rOff.current.repeatTooltip).toBe("Modo repetición: Desactivado");
      expect(rOff.current.shuffleTooltip).toBe("Modo aleatorio: Desactivado");

      act(() => {
        usePlayerStore.setState({ repeatMode: "one", isShuffle: true });
      });
      const { result: rOne } = renderHook(() => usePlayerControlTooltips());
      expect(rOne.current.repeatTooltip).toBe("Modo repetición: Una canción");
      expect(rOne.current.shuffleTooltip).toBe("Modo aleatorio: Activado");

      act(() => {
        usePlayerStore.setState({ repeatMode: "all" });
      });
      const { result: rAll } = renderHook(() => usePlayerControlTooltips());
      expect(rAll.current.repeatTooltip).toBe("Modo repetición: Todas");
    });
  });

  describe("Modal and Dialog A11y & Focus Management (useModalA11y & ConfirmationModal)", () => {
    it("locks body scroll and provides complete WAI-ARIA alertdialog semantics", () => {
      let cancelled = false;
      let confirmed = false;

      const { unmount, getByRole, getByText } = render(
        React.createElement(ConfirmationModal, {
          isOpen: true,
          title: "Eliminar lista",
          description: "¿Deseas eliminar permanentemente esta playlist?",
          confirmLabel: "Eliminar",
          cancelLabel: "Cancelar",
          tone: "danger",
          onConfirm: () => {
            confirmed = true;
          },
          onCancel: () => {
            cancelled = true;
          },
        }),
      );

      // 1. Bloqueo de scroll activo en body
      expect(document.body.style.overflow).toBe("hidden");

      // 2. Semántica ARIA
      const dialog = getByRole("alertdialog");
      expect(dialog).toBeInTheDocument();
      expect(dialog.getAttribute("aria-modal")).toBe("true");
      expect(dialog.getAttribute("aria-labelledby")).toBe("confirmation-modal-title");
      expect(dialog.getAttribute("aria-describedby")).toBe(
        "confirmation-modal-description",
      );
      expect(getByText("Eliminar lista")).toHaveAttribute(
        "id",
        "confirmation-modal-title",
      );
      expect(
        getByText("¿Deseas eliminar permanentemente esta playlist?"),
      ).toHaveAttribute("id", "confirmation-modal-description");

      // 3. Descarte por tecla Escape
      fireEvent.keyDown(window, { key: "Escape" });
      expect(cancelled).toBe(true);
      expect(confirmed).toBe(false);

      // 4. Liberación de scroll al desmontar
      unmount();
      expect(document.body.style.overflow).toBe("");
    });

    it("ActionMenu renders with semantic menu roles and closes on Escape", () => {
      let optionClicked = false;
      const { getByRole, queryByRole } = render(
        React.createElement(ActionMenu, {
          items: [
            {
              label: "Opción 1",
              onClick: () => {
                optionClicked = true;
              },
            },
          ],
        }),
      );

      const triggerBtn = getByRole("button");
      expect(triggerBtn.getAttribute("aria-haspopup")).toBe("menu");
      expect(triggerBtn.getAttribute("aria-expanded")).toBe("false");

      // Abrir menú
      fireEvent.click(triggerBtn);
      expect(triggerBtn.getAttribute("aria-expanded")).toBe("true");
      const menu = getByRole("menu");
      expect(menu).toBeInTheDocument();

      // Cerrar con Escape
      fireEvent.keyDown(document, { key: "Escape" });
      expect(queryByRole("menu")).toBeNull();
      expect(optionClicked).toBe(false);
    });
  });

  describe("DownloadsView Modernization & Controls", () => {
    it("renders 2-state pill toggle for YouTube Mix URLs, suppresses obsolete force_overwrite checkbox and provides direct clean history button", async () => {
      useLibraryStore.setState({
        downloadHistory: [
          {
            id: 1,
            task_id: "task_1",
            url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            youtube_id: "dQw4w9WgXcQ",
            title: "Test Track",
            status: "completed",
            audio_format: "mp3",
            created_at: "2026-11-20T00:00:00Z",
          },
        ],
      });

      const { getByPlaceholderText, getByRole, getByText, queryByText } = render(
        React.createElement(DownloadsView),
      );

      // 1. Verificar que el checkbox obsoleto de 'Forzar re-descarga' ya no existe en el DOM
      expect(
        queryByText("Forzar re-descarga si el archivo ya existe en el Workspace"),
      ).toBeNull();

      // 2. Botón directo de limpiar historial
      const clearBtn = getByText("Limpiar historial");
      expect(clearBtn).toBeInTheDocument();
      expect(clearBtn.tagName).toBe("SPAN"); // Está dentro del Button

      // 3. Introducir URL de YouTube Mix
      const input = getByPlaceholderText("URL de Video/Playlist/Mix");
      fireEvent.change(input, {
        target: {
          value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=RDdQw4w9WgXcQ",
        },
      });

      // Debe aparecer el selector segmentado de 2 estados con estilos info
      const soloBtn = getByRole("radio", { name: /Descargar solo una canción/i });
      const mixBtn = getByRole("radio", { name: /Descargar lista completa/i });
      expect(soloBtn).toBeInTheDocument();
      expect(mixBtn).toBeInTheDocument();

      // En playlists y mixes ninguno está preseleccionado por defecto
      expect(soloBtn.getAttribute("aria-checked")).toBe("false");
      expect(mixBtn.getAttribute("aria-checked")).toBe("false");

      // Seleccionar solo una canción
      fireEvent.click(soloBtn);
      expect(soloBtn.getAttribute("aria-checked")).toBe("true");
      expect(mixBtn.getAttribute("aria-checked")).toBe("false");

      // Alternar al estado lista completa
      fireEvent.click(mixBtn);
      expect(mixBtn.getAttribute("aria-checked")).toBe("true");
      expect(soloBtn.getAttribute("aria-checked")).toBe("false");
    });

    it("supports integrated search mode, displays search results with reactive badges and assisted 1-click download", async () => {
      useLibraryStore.setState({
        tracks: [
          {
            id: 1,
            youtube_id: "in_library_id",
            title: "Already Downloaded Song",
            artist: "Local Artist",
            duration: 180,
            published_at: null,
            file_extension: "mp3",
            thumbnail_path: null,
            audio_path: "/tracks/in_library_id.mp3",
            synced: true,
            liked: null,
            is_missing: false,
            file_size: 1000,
            created_at: "2026-11-20T00:00:00Z",
          },
        ],
      });

      const searchSpy = vi.spyOn(tauriApi, "searchTracks").mockResolvedValue([
        {
          youtube_id: "in_library_id",
          title: "Already Downloaded Song",
          artist: "Local Artist",
          duration: 180,
          thumbnail_url: "https://i.ytimg.com/vi/in_library_id/hqdefault.jpg",
        },
        {
          youtube_id: "new_track_id",
          title: "Brand New Track",
          artist: "Famous Singer",
          duration: 215,
          thumbnail_url: "https://i.ytimg.com/vi/new_track_id/hqdefault.jpg",
        },
      ]);

      const { getByRole, getByPlaceholderText, findByText, getByText } = render(
        React.createElement(DownloadsView),
      );

      // 1. Selector de modo debe estar presente
      const searchTab = getByRole("tab", { name: /Búsqueda Asistida/i });
      const urlTab = getByRole("tab", { name: /Descarga por Enlace/i });
      expect(searchTab).toBeInTheDocument();
      expect(urlTab).toBeInTheDocument();

      // 2. Cambiar a modo Búsqueda Asistida
      fireEvent.click(searchTab);
      expect(searchTab.getAttribute("aria-selected")).toBe("true");

      // 3. Escribir término de búsqueda y buscar
      const searchInput = getByPlaceholderText(
        "Buscar canciones o artistas en YouTube...",
      );
      expect(searchInput).toBeInTheDocument();

      fireEvent.change(searchInput, { target: { value: "Rick Astley" } });
      const searchButton = getByRole("button", { name: /^Buscar$/i });
      fireEvent.click(searchButton);

      expect(searchSpy).toHaveBeenCalledWith("Rick Astley");

      // 4. Verificar que se renderizan los resultados
      const inLibraryItem = await findByText("Already Downloaded Song");
      const newItem = await findByText("Brand New Track");
      expect(inLibraryItem).toBeInTheDocument();
      expect(newItem).toBeInTheDocument();

      // 5. Verificar que el item que ya está en biblioteca tiene el badge "En biblioteca"
      expect(getByText("En biblioteca")).toBeInTheDocument();

      // 6. Verificar botón de Descargar en el item nuevo
      const downloadButtons = getByRole("button", { name: /Descargar/i });
      expect(downloadButtons).toBeInTheDocument();

      searchSpy.mockRestore();
    });

    it("renders items progressively in batches of 50 in PlaylistImportModal, supports load more, load all and instant filter", async () => {
      const mockItems = Array.from({ length: 120 }, (_, idx) => ({
        youtube_id: `yt_track_${idx + 1}`,
        title: idx === 105 ? "Special Song Filter Target" : `Song Track ${idx + 1}`,
        artist: idx === 105 ? "Target Artist" : `Artist ${idx + 1}`,
        duration: 200,
        thumbnail_url: "",
      }));

      const previewSpy = vi
        .spyOn(tauriApi, "previewPlaylistUrl")
        .mockImplementation(async (_url, start = 1, end = 50) => {
          const s = (start ?? 1) - 1;
          const e = (end ?? 50) >= 9999 ? mockItems.length : (end ?? 50);
          const sliced = mockItems.slice(s, e);
          const hasMore = e < mockItems.length;
          return {
            target_id: "PL_mock_123",
            playlist_title: "Massive Test Playlist",
            content_type: "playlist",
            items: sliced,
            has_more: hasMore,
            start_index: start ?? 1,
            end_index: s + sliced.length,
            total_tracks: 120,
          };
        });

      const {
        getByText,
        queryByText,
        getByRole,
        queryByRole,
        getByPlaceholderText,
        getByLabelText,
      } = render(
        React.createElement(PlaylistImportModal, {
          isOpen: true,
          onClose: vi.fn(),
          url: "https://www.youtube.com/playlist?list=PL_mock_123",
          audioFormat: "mp3",
          onSuccess: vi.fn().mockResolvedValue(undefined),
        }),
      );

      // 1. Esperar que cargue la lista
      const title = await screen.findByText(/Massive Test Playlist/i);
      expect(title).toBeInTheDocument();

      // 2. Solo las primeras 50 canciones deben estar en el DOM y en memoria inicialmente
      expect(getByText("Song Track 1")).toBeInTheDocument();
      expect(getByText("Song Track 50")).toBeInTheDocument();
      expect(queryByText("Song Track 51")).toBeNull();
      expect(queryByText("Song Track 100")).toBeNull();
      expect(
        getByText(
          (_, el) =>
            el?.tagName.toLowerCase() === "span" &&
            (el?.textContent?.includes("Mostrando 50 de 120 canciones en total") ??
              false),
        ),
      ).toBeInTheDocument();
      expect(getByText(/\(42% cargado\)/i)).toBeInTheDocument();
      // Verificación de rango: solo se seleccionan las 50 cargadas inicialmente, NO las 120
      expect(
        getByText(
          (_, el) =>
            el?.tagName.toLowerCase() === "span" &&
            (el?.textContent?.includes("50 de 50 cargadas seleccionadas") ?? false),
        ),
      ).toBeInTheDocument();
      expect(getByText(/\(de 120 en total en la playlist\)/i)).toBeInTheDocument();

      // 3. Botones de Cargar 50 más y Cargar todas
      const loadMoreBtn = getByRole("button", { name: /Cargar 50 más/i });
      const loadAllBtn = getByRole("button", { name: /Cargar todas \(120\)/i });
      expect(loadMoreBtn).toBeInTheDocument();
      expect(loadAllBtn).toBeInTheDocument();

      // 4. Clic en Cargar 50 más -> consulta remota del siguiente bloque de 50 (51..100)
      await act(async () => {
        fireEvent.click(loadMoreBtn);
      });
      expect(getByText("Song Track 51")).toBeInTheDocument();
      expect(getByText("Song Track 100")).toBeInTheDocument();
      expect(queryByText("Song Track 101")).toBeNull();
      expect(
        getByText(
          (_, el) =>
            el?.tagName.toLowerCase() === "span" &&
            (el?.textContent?.includes("Mostrando 100 de 120 canciones en total") ??
              false),
        ),
      ).toBeInTheDocument();
      expect(getByText(/\(83% cargado\)/i)).toBeInTheDocument();
      expect(
        getByText(
          (_, el) =>
            el?.tagName.toLowerCase() === "span" &&
            (el?.textContent?.includes("100 de 100 cargadas seleccionadas") ?? false),
        ),
      ).toBeInTheDocument();

      // 5. Clic en Cargar todas -> consulta remota del remanente por demanda
      await act(async () => {
        fireEvent.click(loadAllBtn);
      });
      expect(getByText("Song Track 101")).toBeInTheDocument();
      expect(getByText("Song Track 120")).toBeInTheDocument();
      expect(queryByRole("button", { name: /Cargar.*más/i })).toBeNull();
      expect(
        getByText(
          (_, el) =>
            el?.tagName.toLowerCase() === "span" &&
            (el?.textContent?.includes("Mostrando 120 de 120 canciones en total") ??
              false),
        ),
      ).toBeInTheDocument();
      expect(getByText(/\(100% cargado\)/i)).toBeInTheDocument();
      expect(
        getByText(
          (_, el) =>
            el?.tagName.toLowerCase() === "span" &&
            (el?.textContent?.includes("120 de 120 cargadas seleccionadas") ?? false),
        ),
      ).toBeInTheDocument();

      // 6. Probar deselección y selección sobre rango cargado
      const noneBtn = getByRole("button", { name: /Ninguna/i });
      fireEvent.click(noneBtn);
      expect(
        getByText(
          (_, el) =>
            el?.tagName.toLowerCase() === "span" &&
            (el?.textContent?.includes("0 de 120 cargadas seleccionadas") ?? false),
        ),
      ).toBeInTheDocument();

      const allBtn = getByRole("button", { name: /Todas/i });
      fireEvent.click(allBtn);
      expect(
        getByText(
          (_, el) =>
            el?.tagName.toLowerCase() === "span" &&
            (el?.textContent?.includes("120 de 120 cargadas seleccionadas") ?? false),
        ),
      ).toBeInTheDocument();

      // 6. Probar filtro interno por búsqueda
      const searchInput = getByPlaceholderText(
        "Filtrar canciones por título, artista o ID...",
      );
      fireEvent.change(searchInput, {
        target: { value: "Special Song Filter Target" },
      });
      expect(getByText("Special Song Filter Target")).toBeInTheDocument();
      expect(queryByText("Song Track 1")).toBeNull();
      expect(
        getByText(
          (_, el) =>
            el?.tagName.toLowerCase() === "span" &&
            (el?.textContent?.includes("Mostrando 1 de 120 canciones en total") ??
              false),
        ),
      ).toBeInTheDocument();
      expect(getByText(/106\./)).toBeInTheDocument(); // Mantiene índice original 106

      // 7. Limpiar filtro
      const clearBtn = getByLabelText("Limpiar filtro de previsualización");
      fireEvent.click(clearBtn);
      expect(getByText("Song Track 1")).toBeInTheDocument();

      // 8. Flujo Stepper de 2 pasos: Navegación visual y destino existente por defecto
      const backBtn = getByRole("button", { name: /Atrás/i });
      expect(backBtn).toBeDisabled();

      const nextBtn = getByRole("button", { name: /Siguiente/i });
      expect(nextBtn).toBeEnabled();

      // Avanzar al Paso 2
      fireEvent.click(nextBtn);
      expect(
        getByText(/Paso 2 de 2: Configura el destino y opciones de sincronización/i),
      ).toBeInTheDocument();
      expect(getByText(/Resumen de la Importación:/i)).toBeInTheDocument();

      // Verificar que el destino por defecto sea 'existing' (Agregar a playlist existente)
      const existingRadio = getByRole("radio", {
        name: /Agregar a una playlist existente \(Predeterminado\)/i,
      });
      expect(existingRadio).toBeChecked();

      // Botón Atrás ahora habilitado en Paso 2
      expect(backBtn).toBeEnabled();

      // Regresar al Paso 1 conservando la selección de 120 canciones intacta
      fireEvent.click(backBtn);
      expect(
        getByText(/Paso 1 de 2: Revisa y selecciona las canciones a descargar/i),
      ).toBeInTheDocument();
      expect(getByText("Song Track 1")).toBeInTheDocument();
      expect(backBtn).toBeDisabled();

      previewSpy.mockRestore();
    });

    it("does not save target_id as youtube_playlist_id when preview content_type is video", async () => {
      const previewSpy = vi.spyOn(tauriApi, "previewPlaylistUrl").mockResolvedValue({
        target_id: "F4i3O7T488I",
        playlist_title: "",
        content_type: "video",
        items: [
          {
            youtube_id: "F4i3O7T488I",
            title: "Single Video Track",
            artist: "Rayos Laser",
            duration: 246,
          },
        ],
        has_more: false,
        start_index: 1,
        end_index: 1,
        total_tracks: 1,
      });

      const createPlaylistSpy = vi.spyOn(tauriApi, "createPlaylist").mockResolvedValue({
        id: 77,
        title: "Mi Lista Local",
        youtube_playlist_id: null,
        created_at: "2026-12-10T00:00:00Z",
        track_count: 0,
        cover_path: null,
      });
      const syncSpy = vi.spyOn(tauriApi, "syncPlaylistTracks").mockResolvedValue(1);
      const downloadSpy = vi
        .spyOn(tauriApi, "startDownload")
        .mockResolvedValue({} as never);

      const { getByRole, getByPlaceholderText } = render(
        React.createElement(PlaylistImportModal, {
          isOpen: true,
          onClose: vi.fn(),
          url: "https://www.youtube.com/watch?v=F4i3O7T488I",
          audioFormat: "mp3",
          onSuccess: vi.fn().mockResolvedValue(undefined),
        }),
      );

      await screen.findByText("Single Video Track");

      fireEvent.click(getByRole("button", { name: /Siguiente/i }));

      const newRadio = getByRole("radio", { name: /Crear nueva playlist/i });
      fireEvent.click(newRadio);

      const titleInput = getByPlaceholderText(/Nombre de la nueva playlist/i);
      fireEvent.change(titleInput, { target: { value: "Mi Lista Local" } });

      const confirmBtn = getByRole("button", {
        name: /Descargar 1 cargadas y Sincronizar/i,
      });
      await act(async () => {
        fireEvent.click(confirmBtn);
      });

      expect(createPlaylistSpy).toHaveBeenCalledWith("Mi Lista Local", undefined);

      previewSpy.mockRestore();
      createPlaylistSpy.mockRestore();
      syncSpy.mockRestore();
      downloadSpy.mockRestore();
    });
  });

  describe("Personalization Collapsible Sections (WorkspaceSettingsView & CollapsibleSection)", () => {
    it("renders CollapsibleSection closed by default with accessible semantics and toggles on click", () => {
      const toggleFn = vi.fn();
      const { getByRole, getByText } = render(
        React.createElement(
          CollapsibleSection,
          {
            title: "Test Section",
            subtitle: "Subtitle text",
            isOpen: false,
            onToggle: toggleFn,
            preview: React.createElement("span", null, "Preview Badge"),
          },
          React.createElement("div", null, "Inner Secret Content"),
        ),
      );

      const trigger = getByRole("button", { name: /Test Section/i });
      expect(trigger).toHaveAttribute("aria-expanded", "false");
      expect(getByText("Preview Badge")).toBeInTheDocument();

      fireEvent.click(trigger);
      expect(toggleFn).toHaveBeenCalledTimes(1);
    });

    it("renders Personalization sections in WorkspaceSettingsView collapsed by default and allows toggling them", () => {
      const { getByRole } = render(React.createElement(WorkspaceSettingsView, null));

      // Verificar que los 3 botones de las secciones colapsables existan y estén colapsados por defecto (aria-expanded === false)
      const paletteTrigger = getByRole("button", { name: /Paleta de Colores/i });
      const themeTrigger = getByRole("button", { name: /Apariencia/i });
      const vizTrigger = getByRole("button", {
        name: /Visualizador de Reproducción/i,
      });

      expect(paletteTrigger).toHaveAttribute("aria-expanded", "false");
      expect(themeTrigger).toHaveAttribute("aria-expanded", "false");
      expect(vizTrigger).toHaveAttribute("aria-expanded", "false");

      // Abrir Paleta de Colores al hacer clic
      fireEvent.click(paletteTrigger);
      expect(paletteTrigger).toHaveAttribute("aria-expanded", "true");

      // Abrir Apariencia al hacer clic
      fireEvent.click(themeTrigger);
      expect(themeTrigger).toHaveAttribute("aria-expanded", "true");

      // Abrir Visualizador al hacer clic
      fireEvent.click(vizTrigger);
      expect(vizTrigger).toHaveAttribute("aria-expanded", "true");
    });
  });

  describe("Playlist Quick Sync and 3-Row Card Layout (HomeView, PlaylistsView, DownloadsView)", () => {
    const linkedPlaylist = {
      id: 10,
      title: "YouTube Pop Hits",
      youtube_playlist_id: "PL1234567890",
      cover_path: null,
      track_count: 2,
      created_at: "2026-11-20T10:00:00Z",
    };
    const localPlaylist = {
      id: 20,
      title: "My Local Mixtape",
      youtube_playlist_id: null,
      cover_path: null,
      track_count: 1,
      created_at: "2026-11-20T10:00:00Z",
    };

    beforeEach(() => {
      useLibraryStore.setState({
        playlists: [linkedPlaylist, localPlaylist],
        tracks: [sampleTrack],
        playlistTrackMap: { [sampleTrack.id]: [10, 20] },
      });
      useDownloadStore.setState({
        pendingPlaylistUrl: null,
        tasks: {},
      });
    });

    it("renders HomeView cards with 3-row layout: Row 1 origin badge & ActionMenu, Row 2 title & duration, Row 3 track count", () => {
      const onNavigate = vi.fn();
      render(React.createElement(HomeView, { onNavigate }));

      // Verificar insignia de origen YouTube y Local
      expect(screen.getByTitle("Sincronizada con YouTube")).toBeInTheDocument();
      expect(screen.getByTitle("Playlist local")).toBeInTheDocument();

      // Verificar que el menú de opciones permita sincronizar la vinculada
      const titleEl = screen.getByTitle("YouTube Pop Hits");
      const card = titleEl.closest(".group");
      expect(card).not.toBeNull();

      // Abrir ActionMenu dentro de la card vinculada
      const actionMenuBtn = card?.querySelector("button[title='Opciones de playlist']");
      expect(actionMenuBtn).not.toBeNull();
      fireEvent.click(actionMenuBtn!);

      // La opción 'Sincronizar / Redescargar' debe estar presente
      const syncOption = screen.getByRole("menuitem", {
        name: /Sincronizar \/ Redescargar/i,
      });
      expect(syncOption).toBeInTheDocument();

      // Al hacer clic, debe guardar pendingPlaylistUrl y navegar a downloads
      fireEvent.click(syncOption);
      expect(useDownloadStore.getState().pendingPlaylistUrl).toBe(
        "https://www.youtube.com/playlist?list=PL1234567890",
      );
      expect(onNavigate).toHaveBeenCalledWith("downloads");
    });

    it("renders PlaylistsView cards with 3-row layout and syncs to downloads on demand", () => {
      const onNavigate = vi.fn();
      render(React.createElement(PlaylistsView, { onNavigate }));

      // Verificar insignias
      expect(screen.getByTitle("Sincronizada con YouTube")).toBeInTheDocument();
      expect(screen.getByTitle("Playlist local")).toBeInTheDocument();

      const titleEl = screen.getByTitle("YouTube Pop Hits");
      const card = titleEl.closest(".group");
      const actionMenuBtn = card?.querySelector("button[title='Opciones de playlist']");
      expect(actionMenuBtn).not.toBeNull();
      fireEvent.click(actionMenuBtn!);

      const syncOption = screen.getByRole("menuitem", {
        name: /Sincronizar \/ Redescargar/i,
      });
      expect(syncOption).toBeInTheDocument();

      fireEvent.click(syncOption);
      expect(useDownloadStore.getState().pendingPlaylistUrl).toBe(
        "https://www.youtube.com/playlist?list=PL1234567890",
      );
      expect(onNavigate).toHaveBeenCalledWith("downloads");
    });

    it("DownloadsView consumes pendingPlaylistUrl and opens PlaylistImportModal with prefilled URL", () => {
      useDownloadStore.setState({
        pendingPlaylistUrl: "https://www.youtube.com/playlist?list=PL1234567890",
      });

      render(React.createElement(DownloadsView));

      // Debe haber consumido pendingPlaylistUrl (puesto a null)
      expect(useDownloadStore.getState().pendingPlaylistUrl).toBeNull();

      // El input de URL en DownloadsView debe tener la URL precargada
      const input = screen.getByPlaceholderText(
        /URL de Video\/Playlist\/Mix/i,
      ) as HTMLInputElement;
      expect(input.value).toBe("https://www.youtube.com/playlist?list=PL1234567890");

      // El modal de importación de playlist debe haberse abierto
      expect(
        screen.getByText("Previsualización e Importación de Lista"),
      ).toBeInTheDocument();
    });
  });

  describe("Downloads UI Enhancements & Playlist Card States", () => {
    beforeEach(() => {
      useLibraryStore.setState({
        playlists: [
          {
            id: 1,
            title: "Rock Hits",
            youtube_playlist_id: null,
            cover_path: null,
            track_count: 1,
            created_at: "2026-11-20T00:00:00Z",
          },
        ],
        tracks: [sampleTrack],
        playlistTrackMap: { [sampleTrack.id]: [1] },
        activePlaylist: null,
      });
      usePlayerStore.getState().clearQueue();
    });

    it("URL form disables download button when empty, auto-selects single song for video URL, and requires explicit option for playlist", () => {
      const { getByPlaceholderText, getByRole } = render(
        React.createElement(DownloadsView),
      );

      const input = getByPlaceholderText("URL de Video/Playlist/Mix");
      const downloadBtn = getByRole("button", { name: /Descargar/i });
      const soloBtn = getByRole("radio", { name: /Descargar solo una canción/i });
      const listBtn = getByRole("radio", { name: /Descargar lista completa/i });

      // 1. Estado inicial vacío: ambos desactivados y botón deshabilitado
      expect(downloadBtn).toBeDisabled();
      expect(soloBtn).toBeDisabled();
      expect(listBtn).toBeDisabled();

      // 2. Video individual: solo la canción se activa y autoselecciona, lista queda desactivada, botón habilitado
      fireEvent.change(input, {
        target: { value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
      });
      expect(soloBtn).not.toBeDisabled();
      expect(soloBtn.getAttribute("aria-checked")).toBe("true");
      expect(listBtn).toBeDisabled();
      expect(downloadBtn).not.toBeDisabled();

      // 3. Playlist URL: ambos se activan, ninguno preseleccionado, botón deshabilitado hasta elegir
      fireEvent.change(input, {
        target: { value: "https://www.youtube.com/playlist?list=PL1234567890" },
      });
      expect(soloBtn).not.toBeDisabled();
      expect(listBtn).not.not.toBeDisabled();
      expect(soloBtn.getAttribute("aria-checked")).toBe("false");
      expect(listBtn.getAttribute("aria-checked")).toBe("false");
      expect(downloadBtn).toBeDisabled();

      // Seleccionar lista completa habilita el botón y cambia a icono/título Importar Playlist
      fireEvent.click(listBtn);
      expect(listBtn.getAttribute("aria-checked")).toBe("true");
      expect(downloadBtn).not.toBeDisabled();
    });

    it("assisted search allows selecting destination playlist and creating a new one", async () => {
      const { getByRole, getByText, findByText } = render(
        React.createElement(DownloadsView),
      );

      // Cambiar a pestaña Búsqueda Asistida
      const searchTab = getByRole("tab", { name: /Búsqueda Asistida/i });
      fireEvent.click(searchTab);

      // El selector de destino de playlist debe estar presente con 'Solo a Biblioteca' por defecto
      expect(getByText("Solo a Biblioteca (sin lista)")).toBeInTheDocument();

      // Abrir selector de destino y elegir '+ Crear nueva playlist...'
      fireEvent.click(getByText("Solo a Biblioteca (sin lista)"));
      const newOption = await findByText("+ Crear nueva playlist...");
      fireEvent.click(newOption);

      // Debe abrirse el modal para crear nueva playlist
      expect(getByText("Crear nueva playlist")).toBeInTheDocument();
    });

    it("applies border-primary to playlist card when currently playing and does not navigate to detail view on play click", async () => {
      const getDetailsSpy = vi.spyOn(tauriApi, "getPlaylistDetails").mockResolvedValue({
        playlist: {
          id: 1,
          title: "Rock Hits",
          youtube_playlist_id: null,
          cover_path: null,
          track_count: 1,
          created_at: "2026-11-20T00:00:00Z",
        },
        tracks: [sampleTrack],
      });

      const { getByTitle } = render(React.createElement(PlaylistsView));

      // Buscar tarjeta
      const titleEl = getByTitle("Rock Hits");
      const card = titleEl.closest(".group");
      expect(card).not.toBeNull();

      // Al no estar reproduciendo, tiene border-border y no la clase exacta border-primary
      expect(card?.classList.contains("border-primary")).toBe(false);
      expect(card?.classList.contains("border-border")).toBe(true);

      // Clic en el botón Quick Play de la tarjeta
      const playBtn = getByTitle('Reproducir "Rock Hits"');
      fireEvent.click(playBtn);

      // Debe haber solicitado detalles para reproducir
      expect(getDetailsSpy).toHaveBeenCalledWith(1);

      // NO debe haber mutado activePlaylist en el store (no navega a vista de detalles)
      expect(useLibraryStore.getState().activePlaylist).toBeNull();

      // Al activarse la reproducción de esta playlist, la card adquiere la clase border-primary
      act(() => {
        usePlayerStore.setState({ activePlaylistId: 1, isPlaying: true });
      });
      expect(card?.classList.contains("border-primary")).toBe(true);

      getDetailsSpy.mockRestore();
    });
  });

  describe("Sidebar Diagnostics Relocation & Error Badge", () => {
    it("removes direct bug button from sidebar and renders reactive error badge on Configuración button when errors exist", () => {
      useFeatureFlagsStore.setState({ logs: true });
      useLogStore.setState({
        logs: [],
      });

      const onSelectTab = vi.fn();
      const { getByRole, queryByRole } = render(
        React.createElement(Sidebar, {
          activeTab: "home",
          onSelectTab,
        }),
      );

      // No debe existir el botón 'Logs de errores' en el sidebar
      expect(queryByRole("button", { name: /Logs de errores/i })).toBeNull();

      // Botón de Configuración presente sin badge de error
      const configBtn = getByRole("button", { name: /^Configuración$/i });
      expect(configBtn).toBeInTheDocument();
      expect(configBtn.textContent).not.toContain("1");

      // Introducir un log de nivel error
      act(() => {
        useLogStore.setState({
          logs: [
            {
              id: "err_1",
              timestamp: 1700000000000,
              formattedTime: "2026-11-20 10:00:00",
              level: "error",
              title: "Test Fatal Error",
              context: "Network",
            },
          ],
        });
      });

      // El botón de Configuración ahora refleja el badge de error
      expect(configBtn.textContent).toContain("1");

      // Al hacer clic, navega a la pestaña de workspace (Configuración)
      fireEvent.click(configBtn);
      expect(onSelectTab).toHaveBeenCalledWith("workspace");
    });

    it("renders logo hover microinteraction toggling between AppLogo and sidebar collapse/expand icons", () => {
      localStorage.removeItem("yt_sidebar_collapsed");
      const onSelectTab = vi.fn();
      const { getByRole } = render(
        React.createElement(Sidebar, {
          activeTab: "home",
          onSelectTab,
        }),
      );

      // Estado inicial expandido: botón con aria-label 'Contraer barra lateral'
      const toggleBtn = getByRole("button", { name: /Contraer barra lateral/i });
      expect(toggleBtn).toBeInTheDocument();
      expect(toggleBtn.classList.contains("group/logo")).toBe(true);

      // Contiene AppLogo y el icono de cierre (PanelLeftClose) para el hover
      const svgElements = toggleBtn.querySelectorAll("svg");
      expect(svgElements.length).toBe(2);

      // Hacer clic para colapsar
      fireEvent.click(toggleBtn);
      expect(localStorage.getItem("yt_sidebar_collapsed")).toBe("true");

      // Ahora el botón debe tener aria-label 'Expandir barra lateral' y renderizar PanelLeftOpen
      const expandBtn = getByRole("button", { name: /Expandir barra lateral/i });
      expect(expandBtn).toBeInTheDocument();
      const svgsAfterCollapse = expandBtn.querySelectorAll("svg");
      expect(svgsAfterCollapse.length).toBe(2);

      // Volver a expandir
      fireEvent.click(expandBtn);
      expect(localStorage.getItem("yt_sidebar_collapsed")).toBe("false");
      expect(
        getByRole("button", { name: /Contraer barra lateral/i }),
      ).toBeInTheDocument();
    });
  });

  describe("LibraryView Select Widths Stabilization", () => {
    it("renders format and sort filters with stabilized fixed widths and fixed ASC/DESC button", () => {
      const { getByRole } = render(React.createElement(LibraryView));

      // Combobox de formato
      const formatTrigger = getByRole("combobox", { name: /Filtrar por formato/i });
      expect(formatTrigger).toBeInTheDocument();
      expect(formatTrigger.classList.contains("w-full")).toBe(true);
      const formatContainer = formatTrigger.parentElement;
      expect(formatContainer?.classList.contains("w-40")).toBe(true);
      expect(formatContainer?.classList.contains("shrink-0")).toBe(true);

      // Combobox de ordenamiento
      const sortTrigger = getByRole("combobox", { name: /Ordenar por/i });
      expect(sortTrigger).toBeInTheDocument();
      expect(sortTrigger.classList.contains("w-full")).toBe(true);
      const sortContainer = sortTrigger.parentElement;
      expect(sortContainer?.classList.contains("w-44")).toBe(true);
      expect(sortContainer?.classList.contains("shrink-0")).toBe(true);

      // Botón de alternancia ASC/DESC
      const sortOrderBtn = getByRole("button", { name: /^DESC$/i });
      expect(sortOrderBtn).toBeInTheDocument();
      expect(sortOrderBtn.title).toContain("Orden: Descendente");
      expect(sortOrderBtn.classList.contains("w-[72px]")).toBe(true);
      expect(sortOrderBtn.classList.contains("shrink-0")).toBe(true);
      expect(sortOrderBtn.textContent).toContain("DESC");

      // Alternar a ASC
      fireEvent.click(sortOrderBtn);
      expect(sortOrderBtn.title).toContain("Orden: Ascendente");
      expect(sortOrderBtn.textContent).toContain("ASC");
    });
  });

  describe("ActionMenu Extended Options & Modals (TrackInfoModal & PlaylistInfoModal)", () => {
    const mockTrack: Track = {
      id: 1,
      youtube_id: "test_yt_123",
      title: "Bohemian Rhapsody",
      artist: "Queen",
      duration: 354,
      published_at: "1975-10-31",
      file_extension: "mp3",
      thumbnail_path: "/path/to/thumb.jpg",
      audio_path: "/workspace/tracks/test_yt_123.mp3",
      synced: true,
      liked: true,
      is_missing: false,
      file_size: 8500000,
      created_at: "2026-11-20 04:00:00",
      origin: "youtube",
    };

    const mockPlaylist: Playlist = {
      id: 10,
      title: "Classic Rock Hits",
      youtube_playlist_id: "PL_ROCK_123",
      cover_path: "/workspace/thumbnails/pl_10.jpg",
      track_count: 1,
      created_at: "2026-11-20 03:00:00",
    };

    it("renders TrackInfoModal with complete technical metadata and copies fields", async () => {
      const onClose = vi.fn();
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, {
        clipboard: { writeText: writeTextMock },
      });

      const { getByRole, getByText } = render(
        React.createElement(TrackInfoModal, {
          track: mockTrack,
          isOpen: true,
          onClose,
        }),
      );

      expect(getByText("Bohemian Rhapsody")).toBeInTheDocument();
      expect(getByText("Queen")).toBeInTheDocument();
      expect(getByText("8.1 MB")).toBeInTheDocument();
      expect(getByText("/workspace/tracks/test_yt_123.mp3")).toBeInTheDocument();
      expect(
        getByText("https://www.youtube.com/watch?v=test_yt_123"),
      ).toBeInTheDocument();

      // Botón copiar enlace de YouTube
      const copyBtn = getByRole("button", { name: /Copiar enlace/i });
      fireEvent.click(copyBtn);
      expect(writeTextMock).toHaveBeenCalledWith(
        "https://www.youtube.com/watch?v=test_yt_123",
      );

      // Cerrar modal
      const closeBtn = getByRole("button", { name: /^Cerrar$/i });
      fireEvent.click(closeBtn);
      expect(onClose).toHaveBeenCalled();
    });

    it("renders PlaylistInfoModal with computed duration, disk size and copies playlist URL", async () => {
      const onClose = vi.fn();
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, {
        clipboard: { writeText: writeTextMock },
      });

      const { getByRole, getByText } = render(
        React.createElement(PlaylistInfoModal, {
          playlist: mockPlaylist,
          tracks: [mockTrack],
          isOpen: true,
          onClose,
        }),
      );

      expect(getByText("Classic Rock Hits")).toBeInTheDocument();
      expect(getByText("1 canción")).toBeInTheDocument();
      expect(getByText("8.1 MB")).toBeInTheDocument();
      expect(
        getByText("https://www.youtube.com/playlist?list=PL_ROCK_123"),
      ).toBeInTheDocument();

      const copyPlBtn = getByRole("button", { name: /Copiar enlace/i });
      fireEvent.click(copyPlBtn);
      expect(writeTextMock).toHaveBeenCalledWith(
        "https://www.youtube.com/playlist?list=PL_ROCK_123",
      );
    });

    it("TrackRow renders 'Información de la pista' and 'Copiar enlace de YouTube' in ActionMenu", async () => {
      const onShowInfo = vi.fn();
      const writeTextMock = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, {
        clipboard: { writeText: writeTextMock },
      });

      const { getByRole, getByTitle } = render(
        React.createElement(TrackRow, {
          track: mockTrack,
          isCurrent: false,
          isPlaying: false,
          playlists: [],
          onPlay: vi.fn(),
          onEnqueue: vi.fn(),
          onToggleLike: vi.fn(),
          onDelete: vi.fn(),
          onTogglePlaylist: vi.fn(),
          onShowInfo,
        }),
      );

      const actionMenuTrigger = getByTitle("Opciones de la canción");
      fireEvent.click(actionMenuTrigger);

      // Debe contener la opción de información de la pista
      const infoItem = getByRole("menuitem", { name: /Información de la pista/i });
      expect(infoItem).toBeInTheDocument();
      fireEvent.click(infoItem);
      expect(onShowInfo).toHaveBeenCalledWith(mockTrack);
    });
  });

  describe("Feature Flags System (useFeatureFlagsStore & WorkspaceSettingsView)", () => {
    beforeEach(() => {
      useFeatureFlagsStore.getState().resetDefaults();
      useLogStore.getState().clearLogs();
    });

    it("defaults likes, youtubeAccount and logs to false and logLevel to error", () => {
      const state = useFeatureFlagsStore.getState();
      expect(state.likes).toBe(false);
      expect(state.youtubeAccount).toBe(false);
      expect(state.logs).toBe(false);
      expect(state.logLevel).toBe("error");
    });

    it("opens FeatureFlagsView screen (not modal) on double-clicking version badge in WorkspaceSettingsView and toggles sections", () => {
      const { getAllByTitle, getByRole, queryByRole, queryByText, getByText } = render(
        React.createElement(WorkspaceSettingsView, null),
      );

      // Por defecto Cuenta de YouTube y Error Logs están ocultos
      expect(queryByText("Cuenta de YouTube")).toBeNull();
      expect(queryByText("Diagnóstico y Registro de Errores (Error Logs)")).toBeNull();

      // Doble clic en el badge de versión navega a la pantalla de Feature Flags (sin modal)
      const versionBadges = getAllByTitle("Doble clic para abrir Feature Flags");
      fireEvent.doubleClick(versionBadges[0]);

      expect(queryByRole("dialog")).toBeNull();
      expect(getByRole("heading", { name: /Feature Flags/i })).toBeInTheDocument();

      // Activar switches de Cuenta de YouTube y Logs
      const ytSwitch = getByRole("switch", { name: /Activar Cuenta de YouTube/i });
      const logsSwitch = getByRole("switch", { name: /Activar Logs/i });
      expect(ytSwitch).toHaveAttribute("aria-checked", "false");
      expect(logsSwitch).toHaveAttribute("aria-checked", "false");

      fireEvent.click(ytSwitch);
      fireEvent.click(logsSwitch);

      expect(ytSwitch).toHaveAttribute("aria-checked", "true");
      expect(logsSwitch).toHaveAttribute("aria-checked", "true");

      // Volver a Configuración y verificar que ahora ambas secciones son visibles
      fireEvent.click(getByRole("button", { name: /Volver a Configuración/i }));
      expect(getByText("Cuenta de YouTube")).toBeInTheDocument();
      expect(
        getByText("Diagnóstico y Registro de Errores (Error Logs)"),
      ).toBeInTheDocument();
    });

    it("enforces log-level threshold in useLogStore", () => {
      useFeatureFlagsStore.getState().setLogLevel("error");
      useLogStore.getState().addLog({ level: "info", title: "Info ignored" });
      useLogStore.getState().addLog({ level: "warn", title: "Warn ignored" });
      useLogStore.getState().addLog({ level: "error", title: "Error kept" });
      expect(useLogStore.getState().logs).toHaveLength(1);
      expect(useLogStore.getState().logs[0].level).toBe("error");

      useLogStore.getState().clearLogs();
      useFeatureFlagsStore.getState().setLogLevel("warn");
      useLogStore.getState().addLog({ level: "info", title: "Info still ignored" });
      useLogStore.getState().addLog({ level: "warn", title: "Warn kept" });
      useLogStore.getState().addLog({ level: "error", title: "Error kept" });
      expect(useLogStore.getState().logs).toHaveLength(2);
    });

    it("hides like button in TrackRow when likes flag is disabled and shows primary color when enabled locally", () => {
      const mockTrack: Track = {
        id: 200,
        youtube_id: "ff_track_01",
        title: "Flagged Track",
        artist: "Flagged Artist",
        duration: 180,
        audio_path: "/music/ff_track_01.mp3",
        thumbnail_path: "/music/ff_track_01.jpg",
        file_extension: "mp3",
        file_size: 1024,
        liked: true,
        synced: true,
        origin: "youtube",
        is_missing: false,
        published_at: null,
        created_at: "2026-12-10T00:00:00Z",
      };

      const { container, rerender } = render(
        React.createElement(TrackRow, {
          track: mockTrack,
          isCurrent: false,
          isPlaying: false,
          playlists: [],
          onPlay: vi.fn(),
          onEnqueue: vi.fn(),
          onToggleLike: vi.fn(),
          onDelete: vi.fn(),
          onTogglePlaylist: vi.fn(),
        }),
      );

      // likes=false por defecto -> no debe renderizar el corazón
      expect(container.querySelector("svg.lucide-heart")).toBeNull();

      // Activar likes con youtubeAccount=false -> corazón en color primary (sync local)
      act(() => {
        useFeatureFlagsStore.getState().setFlag("likes", true);
      });
      rerender(
        React.createElement(TrackRow, {
          track: mockTrack,
          isCurrent: false,
          isPlaying: false,
          playlists: [],
          onPlay: vi.fn(),
          onEnqueue: vi.fn(),
          onToggleLike: vi.fn(),
          onDelete: vi.fn(),
          onTogglePlaylist: vi.fn(),
        }),
      );
      const heart = container.querySelector("svg.lucide-heart");
      expect(heart).not.toBeNull();
      expect(heart?.getAttribute("class")).toContain("fill-primary");
      expect(heart?.getAttribute("class")).toContain("text-primary");
    });
  });

  describe("Metadata Editing for Tracks and Playlists (TrackInfoModal, PlaylistInfoModal & Stores)", () => {
    it("extracts YouTube video and playlist IDs from pasted URLs and validates metadata schemas", () => {
      expect(
        extractYoutubeVideoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s"),
      ).toBe("dQw4w9WgXcQ");
      expect(extractYoutubeVideoId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
      expect(extractYoutubeVideoId("local_track_123")).toBe("local_track_123");

      expect(
        extractYoutubePlaylistId(
          "https://www.youtube.com/playlist?list=PL1234567890abcdef",
        ),
      ).toBe("PL1234567890abcdef");
      expect(extractYoutubePlaylistId("PLrawPlaylistId99")).toBe("PLrawPlaylistId99");

      expect(
        trackMetadataFormSchema.safeParse({
          title: "Canción",
          artist: "Artista",
          youtubeId: "../bad/id",
        }).success,
      ).toBe(false);

      expect(
        playlistMetadataFormSchema.safeParse({
          title: "Mi Playlist",
          youtubePlaylistId: "PLvalid_123456",
        }).success,
      ).toBe(true);
    });

    it("edits track title, artist and youtube_id in TrackInfoModal and syncs library and player stores", async () => {
      const initialTrack: Track = {
        id: 301,
        youtube_id: "oldTrackId1",
        title: "Old Title",
        artist: "Old Artist",
        duration: 210,
        audio_path: "/ws/tracks/oldTrackId1.mp3",
        thumbnail_path: "/ws/thumbnails/oldTrackId1.jpg",
        file_extension: "mp3",
        file_size: 4096,
        liked: false,
        synced: true,
        origin: "youtube",
        is_missing: false,
        published_at: null,
        created_at: "2026-12-10T00:00:00Z",
      };

      const updatedTrack: Track = {
        ...initialTrack,
        youtube_id: "dQw4w9WgXcQ",
        title: "Fixed Title",
        artist: "Fixed Artist",
        audio_path: "/ws/tracks/dQw4w9WgXcQ.mp3",
        thumbnail_path: "/ws/thumbnails/dQw4w9WgXcQ.jpg",
        synced: false,
      };

      useLibraryStore.setState({ tracks: [initialTrack], missingTracks: [] });
      usePlayerStore.setState({
        currentTrack: initialTrack,
        queue: [initialTrack],
        originalQueue: [initialTrack],
        currentIndex: 0,
      });

      const spy = vi
        .spyOn(tauriApi, "updateTrackMetadata")
        .mockResolvedValueOnce(updatedTrack);
      const refreshPlaylistsSpy = vi
        .spyOn(tauriApi, "getPlaylists")
        .mockResolvedValueOnce([]);
      const refreshMapSpy = vi
        .spyOn(tauriApi, "getPlaylistTrackMap")
        .mockResolvedValueOnce({});

      const { getByRole, getByLabelText, getByText } = render(
        React.createElement(TrackInfoModal, {
          track: initialTrack,
          isOpen: true,
          onClose: vi.fn(),
        }),
      );

      fireEvent.click(getByRole("button", { name: /Editar metadatos/i }));

      fireEvent.change(getByLabelText(/Nombre \/ Título/i), {
        target: { value: "Fixed Title" },
      });
      fireEvent.change(getByLabelText(/Artista/i), {
        target: { value: "Fixed Artist" },
      });
      fireEvent.change(getByLabelText(/ID de la canción/i), {
        target: { value: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
      });

      fireEvent.click(getByRole("button", { name: /Guardar cambios/i }));

      await waitFor(() => {
        expect(spy).toHaveBeenCalledWith(
          301,
          "dQw4w9WgXcQ",
          "Fixed Title",
          "Fixed Artist",
        );
      });

      await waitFor(() => {
        expect(getByText("Fixed Title")).toBeInTheDocument();
      });

      expect(useLibraryStore.getState().tracks[0].youtube_id).toBe("dQw4w9WgXcQ");
      expect(usePlayerStore.getState().currentTrack?.youtube_id).toBe("dQw4w9WgXcQ");
      expect(usePlayerStore.getState().currentTrack?.title).toBe("Fixed Title");

      spy.mockRestore();
      refreshPlaylistsSpy.mockRestore();
      refreshMapSpy.mockRestore();
    });

    it("edits playlist title and youtube_playlist_id in PlaylistInfoModal and updates store", async () => {
      const initialPlaylist: Playlist = {
        id: 401,
        title: "Playlist Erronea",
        youtube_playlist_id: "PLwrongId000",
        cover_path: null,
        track_count: 2,
        created_at: "2026-12-10T00:00:00Z",
      };

      const updatedPlaylist: Playlist = {
        ...initialPlaylist,
        title: "Playlist Corregida",
        youtube_playlist_id: "PLcorrectId999",
      };

      useLibraryStore.setState({
        playlists: [initialPlaylist],
        activePlaylist: { playlist: initialPlaylist, tracks: [] },
      });

      const spy = vi
        .spyOn(tauriApi, "updatePlaylistMetadata")
        .mockResolvedValueOnce(updatedPlaylist);

      const { getByRole, getByLabelText, getByText } = render(
        React.createElement(PlaylistInfoModal, {
          playlist: initialPlaylist,
          tracks: [],
          isOpen: true,
          onClose: vi.fn(),
        }),
      );

      fireEvent.click(getByRole("button", { name: /Editar metadatos/i }));

      fireEvent.change(getByLabelText(/Nombre de la playlist/i), {
        target: { value: "Playlist Corregida" },
      });
      fireEvent.change(getByLabelText(/ID de playlist de YouTube/i), {
        target: {
          value: "https://www.youtube.com/playlist?list=PLcorrectId999",
        },
      });

      fireEvent.click(getByRole("button", { name: /Guardar cambios/i }));

      await waitFor(() => {
        expect(spy).toHaveBeenCalledWith(401, "Playlist Corregida", "PLcorrectId999");
      });

      await waitFor(() => {
        expect(getByText("Playlist Corregida")).toBeInTheDocument();
      });

      expect(useLibraryStore.getState().playlists[0].youtube_playlist_id).toBe(
        "PLcorrectId999",
      );
      expect(
        useLibraryStore.getState().activePlaylist?.playlist.youtube_playlist_id,
      ).toBe("PLcorrectId999");

      spy.mockRestore();
    });
  });
});
