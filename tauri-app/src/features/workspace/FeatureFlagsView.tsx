import {
  ArrowLeft,
  Bug,
  Heart,
  KeyRound,
  RotateCcw,
  SlidersHorizontal,
} from "lucide-react";
import React from "react";
import { CustomSelect, type SelectOption } from "@/components/ui/CustomSelect";
import { Button } from "@/components/ui/Primitives";
import { cn } from "@/lib/utils";
import {
  type FeatureLogLevel,
  useFeatureFlagsStore,
} from "@/stores/useFeatureFlagsStore";

interface FeatureFlagsViewProps {
  onBack: () => void;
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

export const FeatureFlagsView: React.FC<FeatureFlagsViewProps> = React.memo(
  ({ onBack }) => {
    const likes = useFeatureFlagsStore((s) => s.likes);
    const youtubeAccount = useFeatureFlagsStore((s) => s.youtubeAccount);
    const logs = useFeatureFlagsStore((s) => s.logs);
    const logLevel = useFeatureFlagsStore((s) => s.logLevel);
    const toggleFlag = useFeatureFlagsStore((s) => s.toggleFlag);
    const setLogLevel = useFeatureFlagsStore((s) => s.setLogLevel);
    const resetDefaults = useFeatureFlagsStore((s) => s.resetDefaults);

    return (
      <section
        aria-labelledby="feature-flags-screen-title"
        className="flex h-full flex-col gap-6 overflow-y-auto pr-1"
      >
        {/* Cabecera de pantalla */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={onBack}
              className="gap-1.5"
              aria-label="Volver a Configuración"
            >
              <ArrowLeft className="h-4 w-4" />
              Volver
            </Button>
            <div className="h-6 w-px bg-border" aria-hidden="true" />
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="feature-flags-screen-title"
                className="text-lg font-bold tracking-tight text-foreground"
              >
                Feature Flags
              </h2>
              <p className="text-xs text-muted-foreground">
                Activa o desactiva módulos opcionales y herramientas de diagnóstico
              </p>
            </div>
          </div>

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
        </header>

        {/* Contenedor de flags */}
        <div className="mx-auto w-full max-w-3xl rounded-2xl border border-border bg-card shadow-2xs">
          <div className="divide-y divide-border px-5">
            {/* Flag: Likes */}
            <div className="flex items-center justify-between gap-4 py-4">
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
            <div className="flex items-center justify-between gap-4 py-4">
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
            <div className="flex items-center justify-between gap-4 py-4">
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
            <div className="flex items-center justify-between gap-4 py-4">
              <div className="min-w-0 pl-7">
                <p className="text-sm font-medium text-foreground">log-level</p>
                <p className="text-xs text-muted-foreground">
                  Nivel máximo de detalle registrado y mostrado por el sistema de logs
                </p>
              </div>
              <div className="w-36 shrink-0">
                <CustomSelect<FeatureLogLevel>
                  value={logLevel}
                  onChange={setLogLevel}
                  options={LOG_LEVEL_OPTIONS}
                  ariaLabel="Nivel de logs"
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  },
);

FeatureFlagsView.displayName = "FeatureFlagsView";
