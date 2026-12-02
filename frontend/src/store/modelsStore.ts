import { create } from "zustand";
import * as api from "@/api";
import { RECOMMENDED_PACK_IDS } from "@/mock/catalog";
import { useAppStore } from "@/store/appStore";
import { useToastStore } from "@/store/toastStore";
import type { ModelGroup, ModelInfo, ModelProgress } from "@/types";

type ModelsState = {
  groups: ModelGroup[];
  tasks: Record<string, { taskId: string; progress: ModelProgress }>;
  speedHistory: Record<string, number[]>;
  loading: boolean;
  showOnboarding: boolean;
  load: () => Promise<void>;
  download: (id: string, priority?: number) => Promise<void>;
  pause: (id: string) => Promise<void>;
  resume: (id: string) => Promise<void>;
  verify: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  installGroup: (groupId: string) => Promise<void>;
  installRecommended: () => Promise<void>;
  dismissOnboarding: () => void;
};

const pollers = new Map<string, number>();

function flatten(groups: ModelGroup[]): ModelInfo[] {
  return groups.flatMap((group) => group.models);
}

export const useModelsStore = create<ModelsState>((set, get) => ({
  groups: [],
  tasks: {},
  speedHistory: {},
  loading: false,
  showOnboarding: false,
  load: async () => {
    set({ loading: true });
    try {
      const { groups } = await api.getModelCatalog();
      const installedCount = flatten(groups).filter((item) => item.installed).length;
      const firstLoad = get().groups.length === 0;
      set({
        groups,
        loading: false,
        showOnboarding: installedCount === 0 && (firstLoad || get().showOnboarding),
      });
    } catch (error) {
      set({ loading: false });
      useToastStore.getState().error("加载模型目录失败", error);
    }
  },
  download: async (id, priority) => {
    try {
      const { task_id } = await api.downloadModel(id, priority);
      set({
        tasks: {
          ...get().tasks,
          [id]: { taskId: task_id, progress: { id: task_id, model_id: id, state: "downloading", bytes_done: 0, bytes_total: 0, speed_bps: 0, eta_sec: 0 } },
        },
      });
      startPoll(id, task_id);
      await get().load();
    } catch (error) {
      useToastStore.getState().error("开始下载失败", error);
    }
  },
  pause: async (id) => {
    try {
      await api.pauseModel(id);
      await get().load();
    } catch (error) {
      useToastStore.getState().error("暂停下载失败", error);
    }
  },
  resume: async (id) => {
    try {
      await api.resumeModel(id);
      const existing = get().tasks[id];
      if (existing) startPoll(id, existing.taskId);
      else await get().download(id);
      await get().load();
    } catch (error) {
      useToastStore.getState().error("继续下载失败", error);
    }
  },
  verify: async (id) => {
    try {
      const result = await api.verifyModel(id);
      await get().load();
      if (!result.sha256_match) useToastStore.getState().warning("校验失败", "SHA256 不匹配，请重新下载");
      else useToastStore.getState().success("校验通过");
    } catch (error) {
      useToastStore.getState().error("校验失败", error);
    }
  },
  remove: async (id) => {
    try {
      await api.deleteModel(id);
      await get().load();
      void useAppStore.getState().refreshEnv();
      useToastStore.getState().success("已删除模型");
    } catch (error) {
      useToastStore.getState().error("删除模型失败", error);
    }
  },
  installGroup: async (groupId) => {
    const group = get().groups.find((item) => item.id === groupId);
    if (!group) return;
    for (const model of group.models.filter((item) => !item.installed)) {
      await get().download(model.id);
    }
  },
  installRecommended: async () => {
    for (const id of RECOMMENDED_PACK_IDS) await get().download(id);
  },
  dismissOnboarding: () => set({ showOnboarding: false }),
}));

function startPoll(modelId: string, taskId: string): void {
  if (pollers.has(modelId)) window.clearInterval(pollers.get(modelId));
  const timer = window.setInterval(() => {
    void (async () => {
      try {
        const progress = await api.getModelProgress(taskId);
        const history = useModelsStore.getState().speedHistory[modelId] ?? [];
        useModelsStore.setState({
          tasks: { ...useModelsStore.getState().tasks, [modelId]: { taskId, progress } },
          speedHistory: { ...useModelsStore.getState().speedHistory, [modelId]: [...history, progress.speed_bps].slice(-24) },
        });
        if (progress.state === "installed" || progress.state === "finished" || progress.state === "error" || progress.state === "corrupt") {
          window.clearInterval(timer);
          pollers.delete(modelId);
          await useModelsStore.getState().load();
          await useAppStore.getState().refreshEnv();
          if (progress.state === "error") useToastStore.getState().error("下载失败", progress.error ?? "未知错误");
          const groups = useModelsStore.getState().groups;
          const recommendedDone = RECOMMENDED_PACK_IDS.every((id) =>
            groups.some((group) => group.models.some((model) => model.id === id && model.installed)),
          );
          if (recommendedDone && useAppStore.getState().page === "models") {
            useToastStore.getState().success("推荐套餐已安装", "正在带你去新建项目");
            window.setTimeout(() => window.dispatchEvent(new CustomEvent("yingjing:new-project")), 500);
          }
        }
      } catch (error) {
        window.clearInterval(timer);
        pollers.delete(modelId);
        useToastStore.getState().error("读取下载进度失败", error);
      }
    })();
  }, 400);
  pollers.set(modelId, timer);
}
