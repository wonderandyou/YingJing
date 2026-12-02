import { create } from "zustand";
import * as api from "@/api";
import { useToastStore } from "@/store/toastStore";
import type { Job, WorkflowListItem, WorkflowRecord } from "@/types";

export type ProjectCard = WorkflowListItem & {
  duration?: number;
  status: "idle" | "running" | "done" | "failed";
};

type ProjectState = {
  items: ProjectCard[];
  loading: boolean;
  load: (jobs?: Job[]) => Promise<void>;
  create: (name: string) => Promise<string>;
};

export const useProjectStore = create<ProjectState>((set) => ({
  items: [],
  loading: false,
  load: async (jobs = []) => {
    set({ loading: true });
    try {
      const { items } = await api.listWorkflows();
      const cards: ProjectCard[] = items.map((item) => {
        const related = jobs.filter((job) => job.workflow_id === item.id);
        const latest = related[0];
        const status: ProjectCard["status"] =
          latest?.state === "running" || latest?.state === "queued"
            ? "running"
            : latest?.state === "failed"
              ? "failed"
              : latest?.state === "succeeded"
                ? "done"
                : "idle";
        const duration = latest?.outputs.find((output) => output.duration)?.duration;
        return { ...item, status, duration };
      });
      set({ items: cards, loading: false });
    } catch (error) {
      set({ loading: false });
      useToastStore.getState().error("加载项目失败", error);
    }
  },
  create: async (name) => {
    try {
      const payload: WorkflowRecord = { name, workflow: {}, ui: {} };
      const { id } = await api.createWorkflow(payload);
      const { items } = await api.listWorkflows();
      set({ items: items.map((item) => ({ ...item, status: "idle" as const })) });
      return id;
    } catch (error) {
      useToastStore.getState().error("新建项目失败", error);
      throw error;
    }
  },
}));
