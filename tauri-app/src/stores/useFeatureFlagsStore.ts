import { create } from "zustand";

export type FeatureLogLevel = "error" | "warn" | "info";

export const LOG_LEVEL_PRIORITY: Record<FeatureLogLevel, number> = {
  error: 0,
  warn: 1,
  info: 2,
};

export function isLogLevelAllowed(
  entryLevel: FeatureLogLevel,
  maxLevel: FeatureLogLevel,
): boolean {
  return LOG_LEVEL_PRIORITY[entryLevel] <= LOG_LEVEL_PRIORITY[maxLevel];
}

export interface FeatureFlagsData {
  likes: boolean;
  youtubeAccount: boolean;
  logs: boolean;
  logLevel: FeatureLogLevel;
}

export interface FeatureFlagsState extends FeatureFlagsData {
  setFlag: (key: "likes" | "youtubeAccount" | "logs", value: boolean) => void;
  toggleFlag: (key: "likes" | "youtubeAccount" | "logs") => void;
  setLogLevel: (level: FeatureLogLevel) => void;
  resetDefaults: () => void;
}

const STORAGE_KEY = "ytms_feature_flags";

export const DEFAULT_FEATURE_FLAGS: FeatureFlagsData = {
  likes: false,
  youtubeAccount: false,
  logs: false,
  logLevel: "error",
};

function isValidLogLevel(value: unknown): value is FeatureLogLevel {
  return value === "error" || value === "warn" || value === "info";
}

function loadPersistedFlags(): FeatureFlagsData {
  if (typeof window === "undefined" || !window.localStorage) {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_FEATURE_FLAGS };
    const parsed = JSON.parse(raw) as Partial<FeatureFlagsData>;
    return {
      likes:
        typeof parsed.likes === "boolean" ? parsed.likes : DEFAULT_FEATURE_FLAGS.likes,
      youtubeAccount:
        typeof parsed.youtubeAccount === "boolean"
          ? parsed.youtubeAccount
          : DEFAULT_FEATURE_FLAGS.youtubeAccount,
      logs: typeof parsed.logs === "boolean" ? parsed.logs : DEFAULT_FEATURE_FLAGS.logs,
      logLevel: isValidLogLevel(parsed.logLevel)
        ? parsed.logLevel
        : DEFAULT_FEATURE_FLAGS.logLevel,
    };
  } catch {
    return { ...DEFAULT_FEATURE_FLAGS };
  }
}

function persistFlags(flags: FeatureFlagsData): void {
  if (typeof window === "undefined" || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(flags));
  } catch {
    // Ignorar excepciones de cuota de almacenamiento
  }
}

const initialFlags = loadPersistedFlags();

export const useFeatureFlagsStore = create<FeatureFlagsState>((set, get) => ({
  ...initialFlags,

  setFlag: (key, value) => {
    const next: FeatureFlagsData = {
      likes: get().likes,
      youtubeAccount: get().youtubeAccount,
      logs: get().logs,
      logLevel: get().logLevel,
      [key]: value,
    };
    persistFlags(next);
    set(next);
  },

  toggleFlag: (key) => {
    get().setFlag(key, !get()[key]);
  },

  setLogLevel: (logLevel) => {
    const next: FeatureFlagsData = {
      likes: get().likes,
      youtubeAccount: get().youtubeAccount,
      logs: get().logs,
      logLevel,
    };
    persistFlags(next);
    set(next);
  },

  resetDefaults: () => {
    persistFlags({ ...DEFAULT_FEATURE_FLAGS });
    set({ ...DEFAULT_FEATURE_FLAGS });
  },
}));
