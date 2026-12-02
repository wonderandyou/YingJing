import { create } from "zustand";
import * as api from "@/api";
import { mergeNodeRegistry } from "@/nodes/fromObjectInfo";
import { useToastStore } from "@/store/toastStore";
import type { NodeDef, ObjectInfo } from "@/types";

type RegistryState = {
  defs: NodeDef[];
  objectInfo: ObjectInfo | null;
  loading: boolean;
  load: () => Promise<void>;
  getDef: (classType: string) => NodeDef | undefined;
};

export const useRegistryStore = create<RegistryState>((set, get) => ({
  defs: mergeNodeRegistry(null),
  objectInfo: null,
  loading: false,
  load: async () => {
    set({ loading: true });
    try {
      const info = await api.getObjectInfo();
      set({ objectInfo: info, defs: mergeNodeRegistry(info), loading: false });
    } catch (error) {
      set({ loading: false, defs: mergeNodeRegistry(null) });
      useToastStore.getState().error("加载 ComfyUI 节点定义失败", error);
    }
  },
  getDef: (classType) => get().defs.find((item) => item.class_type === classType),
}));
