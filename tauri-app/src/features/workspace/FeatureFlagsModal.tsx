import { Bug, Heart, KeyRound, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import React, { useRef } from "react";
import { CustomSelect, type SelectOption } from "@/components/ui/CustomSelect";
import { Button } from "@/components/ui/Primitives";
import { useModalA11y } from "@/hooks/useModalA11y";
import { cn } from "@/lib/utils";
import {
  type FeatureLogLevel,
  useFeatureFlagsStore,
} from "@/stores/useFeatureFlagsStore";

interface FeatureFlagsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const LOG_LEVEL_OPTIONS: SelectOption<FeatureLogLevel>[] = [
  { value: "error", label: "Error" },
  { value: "warn", label: "Warn" },
  { value: "info", label: "Info" },
];

interface ToggleSwitchProps {
  checked: boolean;
  onChange: () => void;
  label: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked, onChange, label }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    onClick={onChange}
    className={cn(
      "relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
      checked ? "border-primary bg-primary" : "border-border bg-muted",
    )}
  >
    <span
      className={cn(
        "pointer-events-none block h-4 w-4 rounded-full bg-white shadow-xs transition-transform",
        checked ? "translate-x-5" : "translate-x-1",
      )}
    />
  </button>
);

export const FeatureFlagsModal: React.FC<FeatureFlagsModalProps> = React.memo(
  ({ isOpen, onClose }) => {
    const likes = useFeatureFlagsStore((s) => s.likes);
    const youtubeAccount = useFeatureFlagsStore((s) => s.youtubeAccount);
    const logs = useFeatureFlagsStore((s) => s.logs);
    const logLevel = useFeatureFlagsStore((s) => s.logLevel);
    const toggleFlag = useFeatureFlagsStore((s) => s.toggleFlag);
    const setLogLevel = useFeatureFlagsStore((s) => s.setLogLevel);
    const resetDefaults = useFeatureFlagsStore((s) => s.resetDefaults);

    const modalRef = useRef<HTMLDivElement>(null);

    useModalA11y({
      isOpen,
      onClose,
      containerRef: modalRef,
    });

    if (!isOpen) return null;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="feature-flags-modal-title"
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
        onClick={onClose}
      >
        <div
          ref={modalRef}
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          className="flex w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl outline-none"
        >
          {/* Cabecera */}
          <header className="flex items-center justify-between border-b border-border px-5 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <SlidersHorizontal className="h-4 w-4" />
              </div>
              <div>
                <h2
                  id="feature-flags-modal-title"
                  className="text-sm font-semibold text-foreground"
                >
                  Feature Flags
                </h2>
                <p className="text-xs text-muted-foreground">
                  Activa o desactiva módulos opcionales y herramientas de diagnóstico
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Cerrar panel de Feature Flags"
              className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-muted hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          </header>

          {/* Lista plana de flags con switches a la derecha */}
          <div className="divide-y divide-border px-5">
            {/* Flag: Likes */}
            <div className="flex items-center justify-between gap-4 py-3.5">
              <div className="flex min-w-0 items-start gap-3">
                <Heart className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">Likes</p>
                  <p className="text-xs text-muted-foreground">
                    Muestra botones y contadores de favoritos (locales en color
                    primario)
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={likes}
                onChange={() => toggleFlag("likes")}
                label="Activar Likes"
              />
            </div>

            {/* Flag: Cuenta de YouTube */}
            <div className="flex items-center justify-between gap-4 py-3.5">
              <div className="flex min-w-0 items-start gap-3">
                <KeyRound className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">
                    Cuenta de YouTube
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Habilita OAuth, cookies y sincronización remota de likes con YouTube
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={youtubeAccount}
                onChange={() => toggleFlag("youtubeAccount")}
                label="Activar Cuenta de YouTube"
              />
            </div>

            {/* Flag: Logs */}
            <div className="flex items-center justify-between gap-4 py-3.5">
              <div className="flex min-w-0 items-start gap-3">
                <Bug className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground">Logs</p>
                  <p className="text-xs text-muted-foreground">
                    Muestra el panel de diagnóstico e indicador de errores
                    (desarrollador)
                  </p>
                </div>
              </div>
              <ToggleSwitch
                checked={logs}
                onChange={() => toggleFlag("logs")}
                label="Activar Logs"
              />
            </div>

            {/* Selector: log-level */}
            <div className="flex items-center justify-between gap-4 py-3.5">
              <div className="min-w-0 pl-7">
                <p className="text-sm font-medium text-foreground">log-level</p>
                <p className="text-xs text-muted-foreground">
                  Nivel máximo de detalle registrado y mostrado por el sistema de logs
                </p>
              </div>
              <div className="w-32 shrink-0">
                <CustomSelect<FeatureLogLevel>
                  value={logLevel}
                  onChange={setLogLevel}
                  options={LOG_LEVEL_OPTIONS}
                  ariaLabel="Nivel de logs"
                />
              </div>
            </div>
          </div>

          {/* Pie */}
          <footer className="flex items-center justify-between border-t border-border bg-muted/20 px-5 py-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetDefaults}
              className="gap-1.5 text-xs text-muted-foreground"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Restablecer
            </Button>
            <Button type="button" variant="primary" size="sm" onClick={onClose}>
              Cerrar
            </Button>
          </footer>
        </div>
      </div>
    );
  },
);

FeatureFlagsModal.displayName = "FeatureFlagsModal";
