import { create } from "zustand";
import * as api from "@/api";
import { useToastStore } from "@/store/toastStore";
import type { Job } from "@/types";

type JobsState = {
  items: Job[];
  logs: Record<string, string[]>;
  loading: boolean;
  load: () => Promise<void>;
  upsert: (job: Job) => void;
  setLog: (jobId: string, lines: string[]) => void;
  cancel: (id: string) => Promise<void>;
  retry: (job: Job) => void;
  loadLog: (id: string) => Promise<void>;
};

export const useJobsStore = create<JobsState>((set, get) => ({
  items: [],
  logs: {},
  loading: false,
  load: async () => {
    set({ loading: true });
    try {
      const { items } = await api.listJobs();
      set({ items, loading: false });
    } catch (error) {
      set({ loading: false });
      useToastStore.getState().error("加载任务失败", error);
    }
  },
  upsert: (job) => {
    const items = get().items;
    const index = items.findIndex((item) => item.job_id === job.job_id);
    if (index === -1) set({ items: [job, ...items] });
    else {
      const next = items.slice();
      next[index] = { ...next[index], ...job };
      set({ items: next });
    }
  },
  setLog: (jobId, lines) => set({ logs: { ...get().logs, [jobId]: lines } }),
  cancel: async (id) => {
    try {
      await api.cancelJob(id);
      await get().load();
      useToastStore.getState().info("已取消任务");
    } catch (error) {
      useToastStore.getState().error("取消任务失败", error);
    }
  },
  retry: (job) => window.dispatchEvent(new CustomEvent("yingjing:retry-job", { detail: job })),
  loadLog: async (id) => {
    try {
      const { lines } = await api.getJobLog(id);
      get().setLog(id, lines);
    } catch (error) {
      useToastStore.getState().error("读取日志失败", error);
    }
  },
}));
