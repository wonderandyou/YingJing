import { create } from "zustand";
import * as api from "@/api";
import { useSettingsStore } from "@/store/settingsStore";
import { useToastStore } from "@/store/toastStore";
import type { EnvSnapshot, PageId } from "@/types";

const emptyEnv = (): EnvSnapshot => ({
  comfy: { running: false, url: "", gpu: null, comfy_version: null },
  health: null,
  backendOnline: true,
  disk_free_bytes: 83.5 * 1024 ** 3,
  disk_total_bytes: 1024 ** 4,
  installed_model_count: 0,
  installed_model_bytes: 0,
  running_jobs: 0,
  comfyStarting: false,
  comfyStartElapsedSec: 0,
});

type AppState = {
  page: PageId;
  env: EnvSnapshot;
  backendFatal: boolean;
  lastErrorRaw: string;
  setPage: (page: PageId) => void;
  refreshEnv: () => Promise<void>;
  startComfy: () => Promise<void>;
  stopComfy: () => Promise<void>;
  reconnect: () => Promise<void>;
};

let startTimer: number | null = null;

const PAGE_IDS: PageId[] = ["projects", "chat", "canvas", "assets", "models", "jobs", "settings"];

function pageFromHash(): PageId {
  const raw = (window.location.hash || "").replace(/^#\/?/, "").trim().toLowerCase();
  return (PAGE_IDS as string[]).includes(raw) ? (raw as PageId) : "projects";
}

function syncHash(page: PageId) {
  if (pageFromHash() === page) return;
  try {
    window.history.replaceState(null, "", `#${page}`);
  } catch {
    window.location.hash = page;
  }
}

export const useAppStore = create<AppState>((set, get) => ({
  page: pageFromHash(),
  env: emptyEnv(),
  backendFatal: false,
  lastErrorRaw: "",
  setPage: (page) => {
    syncHash(page);
    set({ page });
  },
  refreshEnv: async () => {
    const mode = useSettingsStore.getState().settings.apiMode;
    try {
      const [health, comfy, installed] = await Promise.all([
        api.getHealth(),
        api.getComfyStatus(),
        api.getInstalledModels(),
      ]);
      let jobsRunning = get().env.running_jobs;
      try {
        const jobs = await api.listJobs();
        jobsRunning = jobs.items.filter((item) => item.state === "running" || item.state === "queued").length;
      } catch {
        // keep
      }
      let disk_free_bytes = get().env.disk_free_bytes;
      let disk_total_bytes = get().env.disk_total_bytes;
      if (window.yingjingDesktop) {
        try {
          const disk = await window.yingjingDesktop.getDiskInfo(useSettingsStore.getState().settings.modelsDir);
          disk_free_bytes = disk.free_bytes;
          disk_total_bytes = disk.total_bytes;
        } catch {
          // keep
        }
      } else if (mode === "mock") {
        disk_free_bytes = 83.5 * 1024 ** 3;
        disk_total_bytes = 1024 ** 4;
      }
      set({
        backendFatal: false,
        env: {
          ...get().env,
          health,
          comfy,
          backendOnline: health.ok,
          installed_model_count: installed.installed.length,
          installed_model_bytes: installed.installed.reduce((sum, item) => sum + item.size_bytes, 0),
          running_jobs: jobsRunning,
          disk_free_bytes,
          disk_total_bytes,
          comfyStarting: get().env.comfyStarting && !comfy.running,
        },
      });
    } catch (error) {
      const parsed = api.toErrorMessage(error);
      set({
        backendFatal: mode === "live",
        lastErrorRaw: parsed.raw,
        env: { ...get().env, backendOnline: mode !== "live", health: null, comfy: { running: false, url: "", gpu: null, comfy_version: null } },
      });
      if (mode === "live") useToastStore.getState().error("后端服务不可用", error);
    }
  },
  startComfy: async () => {
    try {
      await api.startComfy();
      if (startTimer) window.clearInterval(startTimer);
      set({ env: { ...get().env, comfyStarting: true, comfyStartElapsedSec: 0 } });
      const began = Date.now();
      startTimer = window.setInterval(() => {
        set({ env: { ...get().env, comfyStartElapsedSec: Math.floor((Date.now() - began) / 1000) } });
      }, 500);
      useToastStore.getState().info("正在启动 ComfyUI");
      window.setTimeout(() => {
        void get().refreshEnv().then(() => {
          if (get().env.comfy.running && startTimer) {
            window.clearInterval(startTimer);
            startTimer = null;
            set({ env: { ...get().env, comfyStarting: false } });
          }
        });
      }, 2400);
    } catch (error) {
      set({ env: { ...get().env, comfyStarting: false } });
      useToastStore.getState().error("启动 ComfyUI 失败", error);
    }
  },
  stopComfy: async () => {
    try {
      await api.stopComfy();
      await get().refreshEnv();
      useToastStore.getState().success("已停止 ComfyUI");
    } catch (error) {
      useToastStore.getState().error("停止 ComfyUI 失败", error);
    }
  },
  reconnect: async () => {
    await get().refreshEnv();
  },
}));

// 支持 #settings 这类地址直达某个页面（也方便外部工具/浏览器验证）
if (typeof window !== "undefined") {
  window.addEventListener("hashchange", () => {
    const next = pageFromHash();
    if (useAppStore.getState().page !== next) setPageWithoutHash(next);
  });
}

function setPageWithoutHash(page: PageId) {
  useAppStore.setState({ page });
}
