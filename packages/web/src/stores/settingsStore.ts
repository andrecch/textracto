import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { AppSettings } from "@/types/settings";
import { DEFAULT_SETTINGS } from "@/types/settings";
import { DEFAULT_OCR_MODEL, isValidOcrModel } from "@/config/ocrModels";

interface SettingsState {
  settings: AppSettings;
  updateSettings: (partial: Partial<AppSettings>) => void;
  resetSettings: () => void;
}

let pendingModelFallback: string | null = null;

export function consumeModelFallbackNotice(): string | null {
  const value = pendingModelFallback;
  pendingModelFallback = null;
  return value;
}

export function migrateSettings(persistedState: unknown): SettingsState {
  const state = persistedState as Partial<SettingsState> | undefined;
  const { ocrEnabled: _legacyOcrEnabled, ...settings } = (state?.settings ??
    {}) as Partial<AppSettings> & { ocrEnabled?: boolean };

  const savedModel = settings.ocrModel ?? "";
  if (!isValidOcrModel(savedModel)) {
    if (savedModel) pendingModelFallback = savedModel;
    settings.ocrModel = DEFAULT_OCR_MODEL;
  }

  return {
    ...(state ?? {}),
    settings: { ...DEFAULT_SETTINGS, ...settings },
  } as SettingsState;
}

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      settings: DEFAULT_SETTINGS,

      updateSettings: (partial) =>
        set((state) => ({
          settings: { ...state.settings, ...partial },
        })),

      resetSettings: () => set({ settings: DEFAULT_SETTINGS }),
    }),
    {
      name: "textractor-settings",
      version: 3,
      migrate: (persistedState) => migrateSettings(persistedState),
    }
  )
);
