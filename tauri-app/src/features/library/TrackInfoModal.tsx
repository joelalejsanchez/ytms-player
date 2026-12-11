import {
  Calendar,
  Check,
  Clock,
  Copy,
  FileAudio,
  FolderOpen,
  HardDrive,
  Heart,
  Loader2,
  Music,
  Pencil,
  Save,
  X,
  Youtube,
} from "lucide-react";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Button, Input } from "@/components/ui/Primitives";
import { useModalA11y } from "@/hooks/useModalA11y";
import {
  formatBytes,
  formatDuration,
  formatHumanDuration,
  toAssetUrl,
} from "@/lib/utils";
import { extractYoutubeVideoId, trackMetadataFormSchema } from "@/schemas/validation";
import { useFeatureFlagsStore } from "@/stores/useFeatureFlagsStore";
import { useLibraryStore } from "@/stores/useLibraryStore";
import { toast } from "@/stores/useToastStore";
import type { Track } from "@/types/models";

export interface TrackInfoModalProps {
  track: Track | null;
  isOpen: boolean;
  onClose: () => void;
}

export const TrackInfoModal: React.FC<TrackInfoModalProps> = ({
  track,
  isOpen,
  onClose,
}) => {
  const modalRef = useRef<HTMLDivElement>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const likesEnabled = useFeatureFlagsStore((s) => s.likes);
  const updateTrackMetadata = useLibraryStore((s) => s.updateTrackMetadata);
  const [displayTrack, setDisplayTrack] = useState<Track | null>(track);

  const [isEditing, setIsEditing] = useState(false);
  const [titleInput, setTitleInput] = useState("");
  const [artistInput, setArtistInput] = useState("");
  const [youtubeIdInput, setYoutubeIdInput] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setDisplayTrack(track);
  }, [track]);

  const liveTrack = displayTrack;

  useEffect(() => {
    if (!isOpen || !liveTrack) {
      setIsEditing(false);
      setFormError(null);
      return;
    }
    setTitleInput(liveTrack.title);
    setArtistInput(liveTrack.artist);
    setYoutubeIdInput(liveTrack.youtube_id);
    setFormError(null);
  }, [isOpen, liveTrack]);

  useModalA11y({
    isOpen,
    onClose,
    containerRef: modalRef,
    closeOnEscape: true,
  });

  const handleCopy = useCallback(async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      toast.success("Copiado al portapapeles", `${label} copiado exitosamente`);
      setTimeout(() => setCopiedField(null), 2000);
    } catch (err) {
      console.error("Error al copiar al portapapeles:", err);
    }
  }, []);

  const handleStartEdit = useCallback(() => {
    if (!liveTrack) return;
    setTitleInput(liveTrack.title);
    setArtistInput(liveTrack.artist);
    setYoutubeIdInput(liveTrack.youtube_id);
    setFormError(null);
    setIsEditing(true);
  }, [liveTrack]);

  const handleCancelEdit = useCallback(() => {
    if (liveTrack) {
      setTitleInput(liveTrack.title);
      setArtistInput(liveTrack.artist);
      setYoutubeIdInput(liveTrack.youtube_id);
    }
    setFormError(null);
    setIsEditing(false);
  }, [liveTrack]);

  const handleSave = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!liveTrack || isSaving) return;

      const normalizedYoutubeId = extractYoutubeVideoId(youtubeIdInput);
      const parsed = trackMetadataFormSchema.safeParse({
        title: titleInput,
        artist: artistInput,
        youtubeId: normalizedYoutubeId,
      });

      if (!parsed.success) {
        setFormError(parsed.error.issues[0]?.message ?? "Datos inválidos");
        return;
      }

      setIsSaving(true);
      setFormError(null);
      try {
        const updated = await updateTrackMetadata(
          liveTrack.id,
          parsed.data.youtubeId,
          parsed.data.title,
          parsed.data.artist,
        );
        setDisplayTrack(updated);
        setIsEditing(false);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : typeof err === "object" && err !== null && "message" in err
              ? String((err as { message: unknown }).message)
              : "No se pudieron guardar los metadatos";
        setFormError(message);
      } finally {
        setIsSaving(false);
      }
    },
    [liveTrack, isSaving, youtubeIdInput, titleInput, artistInput, updateTrackMetadata],
  );

  if (!isOpen || !liveTrack) return null;

  const thumbUrl = toAssetUrl(liveTrack.thumbnail_path);
  const isLocal = liveTrack.origin === "local";
  const youtubeUrl =
    !isLocal && liveTrack.youtube_id
      ? `https://www.youtube.com/watch?v=${liveTrack.youtube_id}`
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="track-info-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 select-none"
    >
      <div
        className="fixed inset-0 bg-background/80 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      <div
        ref={modalRef}
        className="relative z-10 w-full max-w-lg rounded-2xl border border-border bg-card p-6 shadow-2xl animate-in fade-in-0 zoom-in-95 duration-150 flex flex-col gap-5 max-h-[90vh] overflow-y-auto"
      >
        {/* Cabecera */}
        <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-border bg-muted">
              {thumbUrl ? (
                <img
                  src={thumbUrl}
                  alt={liveTrack.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                  <Music className="h-6 w-6" />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <h2
                id="track-info-title"
                className="text-base font-bold text-foreground truncate"
                title={liveTrack.title}
              >
                {liveTrack.title}
              </h2>
              <p
                className="text-xs text-muted-foreground truncate"
                title={liveTrack.artist}
              >
                {liveTrack.artist}
              </p>
              <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                <Badge
                  tone={isLocal ? "default" : "info"}
                  className="text-[10px] uppercase font-semibold"
                >
                  {isLocal ? "Local" : "YouTube"}
                </Badge>
                <Badge tone="default" className="text-[10px] uppercase font-mono">
                  {liveTrack.file_extension.toUpperCase()}
                </Badge>
                {liveTrack.is_missing && (
                  <Badge tone="warning" className="text-[10px]">
                    Extraviado
                  </Badge>
                )}
              </div>
            </div>
          </div>

          <Button
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="h-8 w-8 rounded-lg text-muted-foreground hover:text-foreground shrink-0"
            title="Cerrar ventana"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        {isEditing ? (
          <form onSubmit={(e) => void handleSave(e)} className="flex flex-col gap-4">
            <div className="space-y-1.5">
              <label
                htmlFor="track-meta-title"
                className="text-xs font-medium text-foreground"
              >
                Nombre / Título
              </label>
              <Input
                id="track-meta-title"
                value={titleInput}
                onChange={(e) => setTitleInput(e.target.value)}
                placeholder="Título de la canción"
                disabled={isSaving}
                autoFocus
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="track-meta-artist"
                className="text-xs font-medium text-foreground"
              >
                Artista
              </label>
              <Input
                id="track-meta-artist"
                value={artistInput}
                onChange={(e) => setArtistInput(e.target.value)}
                placeholder="Artista o canal"
                disabled={isSaving}
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="track-meta-youtube-id"
                className="text-xs font-medium text-foreground"
              >
                ID de la canción ({isLocal ? "Local" : "YouTube"})
              </label>
              <Input
                id="track-meta-youtube-id"
                value={youtubeIdInput}
                onChange={(e) => setYoutubeIdInput(e.target.value)}
                onBlur={() => setYoutubeIdInput((prev) => extractYoutubeVideoId(prev))}
                placeholder="Ej. dQw4w9WgXcQ o URL de YouTube"
                className="font-mono text-xs"
                disabled={isSaving}
              />
              <p className="text-[11px] text-muted-foreground">
                Si modificas el ID, los archivos de audio y miniatura en disco se
                renombrarán automáticamente. También puedes pegar una URL de YouTube.
              </p>
            </div>

            {formError && (
              <p
                role="alert"
                className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                {formError}
              </p>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleCancelEdit}
                disabled={isSaving}
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={isSaving}
                className="gap-1.5"
              >
                {isSaving ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                Guardar cambios
              </Button>
            </div>
          </form>
        ) : (
          <>
            {/* Grilla de Metadatos Técnicos */}
            <div className="grid grid-cols-2 gap-3 text-xs">
              {/* Duración */}
              <div className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-muted/30 p-3">
                <Clock className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Duración
                  </p>
                  <p className="font-semibold text-foreground">
                    {formatDuration(liveTrack.duration)}{" "}
                    <span className="text-[11px] text-muted-foreground font-normal">
                      ({formatHumanDuration(liveTrack.duration)})
                    </span>
                  </p>
                </div>
              </div>

              {/* Tamaño de archivo */}
              <div className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-muted/30 p-3">
                <HardDrive className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Tamaño en disco
                  </p>
                  <p className="font-semibold text-foreground font-mono">
                    {formatBytes(liveTrack.file_size)}
                  </p>
                </div>
              </div>

              {/* Formato y códec */}
              <div className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-muted/30 p-3">
                <FileAudio className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Formato / Códec
                  </p>
                  <p className="font-semibold text-foreground uppercase font-mono">
                    .{liveTrack.file_extension}
                  </p>
                </div>
              </div>

              {/* Estado de Me gusta */}
              {likesEnabled && (
                <div className="flex items-start gap-2.5 rounded-xl border border-border/60 bg-muted/30 p-3">
                  <Heart className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-muted-foreground">
                      Favorito
                    </p>
                    <p className="font-semibold text-foreground">
                      {liveTrack.liked ? "Me gusta guardado" : "Sin Me gusta"}
                    </p>
                  </div>
                </div>
              )}

              {/* Fecha de registro */}
              <div className="col-span-2 flex items-start gap-2.5 rounded-xl border border-border/60 bg-muted/30 p-3">
                <Calendar className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-medium text-muted-foreground">
                    Fecha de descarga / registro
                  </p>
                  <p className="font-semibold text-foreground font-mono">
                    {liveTrack.created_at}
                  </p>
                </div>
              </div>
            </div>

            {/* Ruta de archivo físico */}
            <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/30 p-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 font-medium text-muted-foreground text-[11px]">
                  <FolderOpen className="h-3.5 w-3.5 text-primary" />
                  Ruta física en disco
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => handleCopy(liveTrack.audio_path, "Ruta de archivo")}
                  className="h-6 px-2 text-[10px] gap-1"
                  title="Copiar ruta al portapapeles"
                >
                  {copiedField === "Ruta de archivo" ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-500" />
                      <span className="text-emerald-500">Copiada</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" />
                      <span>Copiar</span>
                    </>
                  )}
                </Button>
              </div>
              <p
                className="font-mono text-[11px] text-foreground bg-background/60 p-2 rounded-lg border border-border/40 break-all select-all"
                title={liveTrack.audio_path}
              >
                {liveTrack.audio_path}
              </p>
            </div>

            {/* Enlace y datos de YouTube si aplica */}
            {youtubeUrl && (
              <div className="space-y-1.5 rounded-xl border border-border/60 bg-muted/30 p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 font-medium text-muted-foreground text-[11px]">
                    <Youtube className="h-3.5 w-3.5 text-red-500" />
                    Enlace de YouTube ({liveTrack.youtube_id})
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleCopy(youtubeUrl, "Enlace de YouTube")}
                    className="h-6 px-2 text-[10px] gap-1"
                    title="Copiar enlace al portapapeles"
                  >
                    {copiedField === "Enlace de YouTube" ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-500" />
                        <span className="text-emerald-500">Copiado</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
                        <span>Copiar enlace</span>
                      </>
                    )}
                  </Button>
                </div>
                <p
                  className="font-mono text-[11px] text-primary/90 bg-background/60 p-2 rounded-lg border border-border/40 break-all select-all"
                  title={youtubeUrl}
                >
                  {youtubeUrl}
                </p>
              </div>
            )}

            {/* Pie de modal */}
            <div className="flex items-center justify-between gap-2 pt-2 border-t border-border">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleStartEdit}
                className="gap-1.5"
              >
                <Pencil className="h-3.5 w-3.5" />
                Editar metadatos
              </Button>
              <Button variant="secondary" size="sm" onClick={onClose}>
                Cerrar
              </Button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
