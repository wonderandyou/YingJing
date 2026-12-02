import { create } from "zustand";
import { getDefaultApiPort, setApiPort } from "@/api/config";
import type { AppSettings } from "@/types";

const STORAGE_KEY = "yingjing.settings.v2";

const defaultSettings = (): AppSettings => ({
  apiMode: import.meta.env.VITE_USE_MOCK === "true" ? "mock" : "live",
  apiPort: getDefaultApiPort(),
  comfyHost: "127.0.0.1",
  comfyPort: 8188,
  autoStartComfy: true,
  // 留空 = 用后端默认位置（%LOCALAPPDATA%\YingJing\...）。
  // 以前这里硬编码 C:\YingJing\...，跟后端实际路径不一致，会误导人。
  modelsDir: "",
  outputDir: "",
  tempDir: "",
  concurrentDownloads: 2,
  vramHeadroom: 2,
  maxConcurrentJobs: 1,
  theme: "cool",
  language: "zh",
  reduceMotion: false,
});

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultSettings();
    return { ...defaultSettings(), ...(JSON.parse(raw) as Partial<AppSettings>) };
  } catch {
    return defaultSettings();
  }
}

function persist(settings: AppSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  setApiPort(settings.apiPort);
  document.documentElement.dataset.theme = settings.theme;
  document.documentElement.dataset.lang = settings.language;
  document.documentElement.classList.toggle("reduce-motion", settings.reduceMotion);
}

type SettingsState = {
  settings: AppSettings;
  update: (patch: Partial<AppSettings>) => void;
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  settings: loadSettings(),
  update: (patch) => {
    const settings = { ...get().settings, ...patch };
    persist(settings);
    set({ settings });
  },
}));

persist(useSettingsStore.getState().settings);

if (typeof window !== "undefined") {
  const media = window.matchMedia("(prefers-reduced-motion: reduce)");
  const apply = () => {
    if (media.matches) document.documentElement.classList.add("reduce-motion");
    else if (!useSettingsStore.getState().settings.reduceMotion) {
      document.documentElement.classList.remove("reduce-motion");
    }
  };
  apply();
  media.addEventListener("change", apply);
}
