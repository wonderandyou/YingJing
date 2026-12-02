import { Upload, Trash2, FolderOpen, Workflow, Images } from "lucide-react";
import { useEffect, useMemo, useState, type DragEvent, type MouseEvent } from "react";
import { Badge } from "@/components/Badge";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { EmptyState } from "@/components/EmptyState";
import { Modal } from "@/components/Modal";
import { PageHeader } from "@/components/PageHeader";
import { ProgressBar } from "@/components/ProgressBar";
import { CardSkeletonGrid } from "@/components/Skeleton";
import { VirtualList } from "@/components/VirtualList";
import { formatBytes, formatDuration, shortHash, fileNameOf } from "@/lib/format";
import * as api from "@/api";
import { useAppStore } from "@/store/appStore";
import { useAssetsStore } from "@/store/assetsStore";
import { useCanvasStore } from "@/store/canvasStore";
import { useToastStore } from "@/store/toastStore";
import type { Asset, AssetKind } from "@/types";

const FILTERS: { id: "all" | AssetKind; label: string }[] = [
  { id: "all", label: "全部" },
  { id: "image", label: "图片" },
  { id: "video", label: "视频" },
  { id: "audio", label: "音频" },
];

const KIND_LABEL: Record<string, string> = { image: "图片", video: "视频", audio: "音频" };

export function AssetsPage() {
  const { items, loading, filter, uploads, previewId, load, setFilter, setPreview, upload, remove } = useAssetsStore();
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [pending, setPending] = useState<Asset | null>(null);
  const [over, setOver] = useState(false);
  useEffect(() => { void load(); }, [load]);
  const filtered = useMemo(() => (filter === "all" ? items : items.filter((item) => item.kind === filter)), [items, filter]);
  const preview = items.find((item) => item.id === previewId) ?? null;
  const useVirtual = filtered.length >= 500;

  const useOnCanvas = (asset: Asset) => {
    const type = asset.kind === "video" ? "YJ_VideoInput" : "YJ_ImageInput";
    const id = useCanvasStore.getState().addNode(type, { x: 120, y: 160 });
    if (id) useCanvasStore.getState().updateInput(id, "path", asset.path);
    useAppStore.getState().setPage("canvas");
  };

  // 定位素材：优先走后端（有目录白名单），其次桌面桥，最后兜底复制路径
  const revealAsset = async (asset: Asset) => {
    setMenu(null);
    try {
      await api.revealPath(asset.path);
      return;
    } catch {
      // 后端不可用，继续走桥
    }
    const bridge = window.yingjingDesktop;
    if (bridge && typeof bridge.showItemInFolder === "function") {
      try {
        const res = await bridge.showItemInFolder(asset.path);
        if (!res || res.ok !== false) return;
      } catch {
        // 桥失败，继续兜底
      }
    }
    try {
      await navigator.clipboard.writeText(asset.path);
      useToastStore.getState().info("已复制文件路径", asset.path);
    } catch {
      useToastStore.getState().error("无法打开文件所在位置", asset.path);
    }
  };

  const onDragOver = (e: DragEvent) => { e.preventDefault(); setOver(true); };
  const onDragLeave = (e: DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setOver(false);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (e.dataTransfer.files.length) void upload(e.dataTransfer.files);
  };

  return (
    <div className="anim-page relative flex h-full min-h-0 flex-col" onClick={() => setMenu(null)} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
      <PageHeader
        title="素材库"
        description="点击上传，或把文件拖到页面任意位置"
        actions={
          <>
            <div className="flex gap-1">
              {FILTERS.map((item) => (
                <button key={item.id} className={`nav-item ${filter === item.id ? "active" : ""}`} onClick={() => setFilter(item.id)}>{item.label}</button>
              ))}
            </div>
            <label className="btn btn-primary cursor-pointer">
              <Upload size={14} /> 上传
              <input type="file" multiple className="hidden" onChange={(e) => e.target.files && void upload(e.target.files)} />
            </label>
          </>
        }
      />
      {Object.entries(uploads).map(([key, value]) => (
        <div key={key} className="card mb-4 p-4">
          <div className="mb-2 text-sm">正在上传 {key.split("_")[0]} · {value}%</div>
          <ProgressBar value={value} running />
        </div>
      ))}
      <div className="min-h-0 flex-1 overflow-auto scroll-thin pr-1">
        {loading ? <CardSkeletonGrid /> : null}
        {!loading && filtered.length === 0 ? (
          <EmptyState
            icon={<Images size={36} strokeWidth={1.5} />}
            title={items.length === 0 ? "还没有素材" : "没有符合筛选的素材"}
            description="把图片、视频或音频拖到页面上，或点击右上角上传。"
          />
        ) : null}
        {!loading && useVirtual ? (
          <VirtualList items={filtered} itemHeight={88} height={560} getKey={(item) => item.id} render={(item) => (
            <AssetRow asset={item} onPreview={() => setPreview(item.id)} onMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, id: item.id }); }} />
          )} />
        ) : (
          <div className="stagger grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
            {filtered.map((item) => (
              <button key={item.id} className="card overflow-hidden text-left" onClick={() => setPreview(item.id)} onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, id: item.id }); }}>
                <div className="h-28 bg-[var(--bg-2)]">
                  {item.thumb ? <img src={item.thumb} alt="" className="h-full w-full object-cover" /> : <div className="grid h-full place-items-center text-sm text-[var(--fg-muted)]">{KIND_LABEL[item.kind] ?? item.kind}</div>}
                </div>
                <div className="p-3">
                  <div className="truncate text-sm">{item.name ?? fileNameOf(item.path)}</div>
                  <div className="mt-1 text-xs text-[var(--fg-muted)]">
                    {[item.width && item.height ? `${item.width}×${item.height}` : "", item.duration ? formatDuration(item.duration) : "", item.size_bytes ? formatBytes(item.size_bytes) : ""].filter(Boolean).join(" · ")}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
      {over ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-xl border-2 border-dashed border-[var(--accent)] bg-[var(--accent-soft)]">
          <div className="card px-6 py-4 text-center text-[15px] font-medium">松开即可上传到素材库</div>
        </div>
      ) : null}
      {menu ? (
        <div className="card fixed z-40 w-44 p-1 text-sm" style={{ left: menu.x, top: menu.y }}>
          <button className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 hover:bg-[var(--bg-2)]" onClick={() => { const a = items.find((i) => i.id === menu.id); if (a) useOnCanvas(a); }}><Workflow size={14} /> 用于画布</button>
          <button className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 hover:bg-[var(--bg-2)]" onClick={() => { const a = items.find((i) => i.id === menu.id); if (a) void revealAsset(a); }}><FolderOpen size={14} /> 下载 / 定位</button>
          <button className="flex w-full items-center gap-2 rounded-md px-3 py-1.5 text-[var(--danger)] hover:bg-[var(--bg-2)]" onClick={() => { setPending(items.find((i) => i.id === menu.id) ?? null); setMenu(null); }}><Trash2 size={14} /> 删除</button>
        </div>
      ) : null}
      <Modal open={Boolean(preview)} title={preview?.name ?? fileNameOf(preview?.path)} onClose={() => setPreview(null)}>
        {preview?.thumb ? <img src={preview.thumb} alt="" className="max-h-80 w-full rounded-lg object-contain" /> : null}
        {preview ? (
          <dl className="mt-3 grid grid-cols-2 gap-2 text-sm text-[var(--fg-muted)]">
            <div>分辨率 {preview.width && preview.height ? `${preview.width}×${preview.height}` : "—"}</div>
            <div>时长 {formatDuration(preview.duration)}</div>
            <div className="col-span-2 mono">SHA256 {shortHash(preview.sha256)}</div>
            <div className="col-span-2 mono break-all">{preview.path}</div>
          </dl>
        ) : null}
      </Modal>
      <ConfirmDialog open={Boolean(pending)} title="删除素材？" danger message={pending ? `确定删除「${pending.name ?? fileNameOf(pending.path)}」？` : ""} onCancel={() => setPending(null)} onConfirm={() => { if (pending) void remove(pending.id); setPending(null); }} />
    </div>
  );
}

function AssetRow({ asset, onPreview, onMenu }: { asset: Asset; onPreview: () => void; onMenu: (e: MouseEvent) => void }) {
  return (
    <div className="flex h-full items-center gap-3 rounded-lg px-2 hover:bg-[var(--bg-2)]" onClick={onPreview} onContextMenu={onMenu}>
      <div className="h-14 w-20 overflow-hidden rounded-md bg-[var(--bg-2)]">{asset.thumb ? <img src={asset.thumb} alt="" className="h-full w-full object-cover" /> : null}</div>
      <div className="min-w-0 flex-1">
        <div className="truncate">{asset.name ?? fileNameOf(asset.path)}</div>
        <div className="text-xs text-[var(--fg-muted)]">{asset.size_bytes ? formatBytes(asset.size_bytes) : asset.path}</div>
      </div>
      <Badge>{KIND_LABEL[asset.kind] ?? asset.kind}</Badge>
    </div>
  );
}
