import { Plus, Cpu, HardDrive, Boxes, Activity, FolderKanban } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { AnimatedNumber } from "@/components/AnimatedNumber";
import { Badge } from "@/components/Badge";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { CardSkeletonGrid } from "@/components/Skeleton";
import { formatBytes, formatDuration, formatTime } from "@/lib/format";
import { useAppStore } from "@/store/appStore";
import { useCanvasStore } from "@/store/canvasStore";
import { useJobsStore } from "@/store/jobsStore";
import { useModelsStore } from "@/store/modelsStore";
import { useProjectStore } from "@/store/projectStore";

export function ProjectsPage() {
  const items = useProjectStore((s) => s.items);
  const loading = useProjectStore((s) => s.loading);
  const env = useAppStore((s) => s.env);
  const installed = useModelsStore((s) => s.groups).flatMap((g) => g.models).filter((m) => m.installed).length;
  const noModels = env.installed_model_count === 0 && installed === 0;
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    void useProjectStore.getState().load(useJobsStore.getState().items);
  }, []);

  const create = async () => {
    if (noModels) {
      useAppStore.getState().setPage("models");
      return;
    }
    setCreating(true);
    try {
      const name = `未命名项目 ${items.length + 1}`;
      const id = await useProjectStore.getState().create(name);
      useCanvasStore.getState().newBlank(id, name);
      useAppStore.getState().setPage("canvas");
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="anim-page flex h-full min-h-0 flex-col">
      <PageHeader
        title="项目"
        description="本地工作流，不经过云端"
        actions={
          <Button variant="primary" onClick={() => void create()} disabled={creating}>
            <Plus size={16} /> 新建项目
          </Button>
        }
      />
      <div className="flex min-h-0 min-w-0 flex-1 gap-6 overflow-hidden">
        <div className="min-h-0 min-w-0 flex-1 overflow-auto scroll-thin pr-1">
          {loading ? <CardSkeletonGrid /> : null}
          {!loading && noModels && items.length === 0 ? (
            <EmptyState
              icon={<FolderKanban size={36} strokeWidth={1.5} />}
              title="先下载模型才能开始"
              description="模型文件不进安装包。第一次使用请先到模型管理页下载 MiniMax-H3 推荐套餐。"
              actions={<Button variant="primary" onClick={() => useAppStore.getState().setPage("models")}>下载模型</Button>}
            />
          ) : null}
          {!loading && !noModels && items.length === 0 ? (
            <EmptyState
              icon={<FolderKanban size={36} strokeWidth={1.5} />}
              title="还没有项目"
              description="新建一个项目，在画布上把节点串成流水线。"
              actions={<Button variant="primary" onClick={() => void create()}>新建项目</Button>}
            />
          ) : null}
          {!loading && items.length > 0 ? (
            <div className="stagger grid grid-cols-2 gap-5 xl:grid-cols-3">
              {items.map((item) => (
                <button
                  key={item.id}
                  className="card overflow-hidden text-left transition-opacity hover:opacity-95"
                  onClick={() => {
                    void useCanvasStore.getState().openWorkflow(item.id);
                    useAppStore.getState().setPage("canvas");
                  }}
                >
                  <div className="h-32 bg-[var(--bg-2)]">
                    {item.cover ? <img src={item.cover} alt="" className="h-full w-full object-cover" /> : (
                      <div className="grid h-full place-items-center text-sm text-[var(--fg-muted)]">暂无封面</div>
                    )}
                  </div>
                  <div className="space-y-2 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="truncate font-medium">{item.name}</div>
                      <Badge tone={item.status === "running" ? "run" : item.status === "done" ? "ok" : item.status === "failed" ? "danger" : "muted"}>
                        {item.status === "running" ? "运行中" : item.status === "done" ? "已完成" : item.status === "failed" ? "失败" : "草稿"}
                      </Badge>
                    </div>
                    <div className="flex justify-between text-xs text-[var(--fg-muted)]">
                      <span>{formatTime(item.updated_at)}</span>
                      <span>时长 {formatDuration(item.duration)}</span>
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <aside className="card hidden h-fit w-72 shrink-0 space-y-3 p-5 sm:block">
          <h2 className="font-medium">环境状态</h2>
          <EnvRow icon={<Activity size={16} />} label="ComfyUI" value={env.comfy.running ? "在线" : env.comfyStarting ? "启动中" : "离线"} ok={env.comfy.running} />
          <EnvRow icon={<Boxes size={16} />} label="已装模型" value={<AnimatedNumber value={env.installed_model_count} />} />
          <EnvRow icon={<Cpu size={16} />} label="GPU 显存" value={env.comfy.gpu ? `${(env.comfy.gpu.vram_used_mb / 1024).toFixed(1)} / ${(env.comfy.gpu.vram_total_mb / 1024).toFixed(1)} GB` : "—"} />
          <EnvRow icon={<HardDrive size={16} />} label="磁盘剩余" value={formatBytes(env.disk_free_bytes)} />
        </aside>
      </div>
    </div>
  );
}

function EnvRow({ icon, label, value, ok }: { icon: ReactNode; label: string; value: ReactNode; ok?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-[var(--bg-2)] px-3 py-2">
      <div className="flex items-center gap-2 text-[var(--fg-muted)]">{icon}<span>{label}</span></div>
      <div className={ok === false ? "text-[var(--warn)]" : ok ? "text-[var(--ok)]" : ""}>{value}</div>
    </div>
  );
}
