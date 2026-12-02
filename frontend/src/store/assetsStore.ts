import { create } from "zustand";
import * as api from "@/api";
import { useToastStore } from "@/store/toastStore";
import type { Asset, AssetKind } from "@/types";

type AssetsState = {
  items: Asset[];
  loading: boolean;
  filter: "all" | AssetKind;
  uploads: Record<string, number>;
  previewId: string | null;
  load: () => Promise<void>;
  setFilter: (filter: AssetsState["filter"]) => void;
  setPreview: (id: string | null) => void;
  upload: (files: FileList | File[]) => Promise<Asset[]>;
  remove: (id: string) => Promise<void>;
};

export const useAssetsStore = create<AssetsState>((set, get) => ({
  items: [],
  loading: false,
  filter: "all",
  uploads: {},
  previewId: null,
  load: async () => {
    set({ loading: true });
    try {
      const { items } = await api.listAssets();
      set({ items, loading: false });
    } catch (error) {
      set({ loading: false });
      useToastStore.getState().error("加载素材失败", error);
    }
  },
  setFilter: (filter) => set({ filter }),
  setPreview: (id) => set({ previewId: id }),
  upload: async (files) => {
    const uploaded: Asset[] = [];
    for (const file of Array.from(files)) {
      const key = `${file.name}_${file.size}_${Date.now()}`;
      set({ uploads: { ...get().uploads, [key]: 0 } });
      try {
        const asset = await api.uploadAsset(file, (percent) => {
          set({ uploads: { ...get().uploads, [key]: percent } });
        });
        uploaded.push(asset);
      } catch (error) {
        useToastStore.getState().error(`上传 ${file.name} 失败`, error);
      } finally {
        const next = { ...get().uploads };
        delete next[key];
        set({ uploads: next });
      }
    }
    if (uploaded.length) {
      await get().load();
      useToastStore.getState().success(`已上传 ${uploaded.length} 个素材`);
    }
    return uploaded;
  },
  remove: async (id) => {
    try {
      await api.deleteAsset(id);
      if (get().previewId === id) set({ previewId: null });
      await get().load();
    } catch (error) {
      useToastStore.getState().error("删除素材失败", error);
    }
  },
}));
