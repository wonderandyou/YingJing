import { Clapperboard, FastForward, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge } from "@/components/Badge";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/Button";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ProgressBar } from "@/components/ProgressBar";
import { Skeleton } from "@/components/Skeleton";
import { Sparkline } from "@/components/Sparkline";
import { formatBytes, formatEta, formatSpeed, shortHash } from "@/lib/format";
import { useAppStore } from "@/store/appStore";
import { useModelsStore } from "@/store/modelsStore";
import type { ModelInfo, ModelState } from "@/types";

export function ModelsPage() {
  const { groups, loading, tasks, speedHistory, showOnboarding, load, download, pause, resume, verify, remove, installGroup, installRecommended, dismissOnboarding } = useModelsStore();
  const env = useAppStore((s) => s.env);
  const [pendingDelete, setPendingDelete] = useState<ModelInfo | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  useEffect(() => { void load(); }, [load]);
  const models = groups.flatMap((g) => g.models);

  return (
    <div className="anim-page flex h-full min-h-0 flex-col">
      <PageHeader title="模型" description="模型文件保存在本机，不进入安装包" />
      <div className="card mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3 text-sm">
        <span>磁盘剩余 {formatBytes(env.disk_free_bytes)}</span>
        <span>已装 {env.installed_model_count} 个模型（{formatBytes(env.installed_model_bytes)}）</span>
        <span>运行中任务 {env.running_jobs} 个</span>
      </div>

      {showOnboarding ? (
        <div className="card p-6 anim-pop">
          <h2 className="text-xl font-semibold">还没安装任何模型</h2>
          <p className="mt-2 text-[var(--fg-muted)]">映惊通过 ComfyUI 在本机运行 AI 模型，模型文件不进安装包</p>
          <p className="mt-2">推荐先装：MiniMax-H3 视频生成全套（约 39 GB）</p>
          <div className="mt-5 flex gap-3">
            <Button variant="primary" onClick={() => { dismissOnboarding(); void installRecommended(); }}>一键安装推荐套餐</Button>
            <Button onClick={() => dismissOnboarding()}>我自己挑</Button>
          </div>
        </div>
      ) : null}

      {loading && !groups.length ? <div className="space-y-3">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-28 w-full" />)}</div> : null}

      <div className="stagger min-h-0 flex-1 space-y-5 overflow-auto scroll-thin pr-1">
        {groups.map((group) => {
          const pending = group.models.filter((m) => !m.installed);
          const total = pending.reduce((s, m) => s + m.size_bytes, 0);
          const diskShort = pending.length > 0 && env.disk_free_bytes < total;
          return (
            <section key={group.id} className="card p-5">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <h3 className="flex items-center gap-2 text-lg font-medium"><GroupIcon id={group.id} /> {group.name}</h3>
                  <p className="mt-1 text-sm text-[var(--fg-muted)]">{group.note}</p>
                </div>
                {group.models.length ? (
                  <Button variant="primary" disabled={!pending.length || diskShort} onClick={() => void installGroup(group.id)}>
                    安装本组全部 · {formatBytes(total)}
                  </Button>
                ) : null}
              </div>
              {diskShort ? (
                <div className="mb-3 rounded-lg px-3 py-2 text-sm" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>
                  磁盘不足，还差 {formatBytes(total - env.disk_free_bytes)}
                </div>
              ) : null}
              <div className="space-y-3">
                {group.models.map((model) => {
                  const task = tasks[model.id]?.progress;
                  const short = env.disk_free_bytes < model.size_bytes && !model.installed;
                  return (
                    <article key={model.id} className="rounded-lg border border-[var(--line)] p-4" style={short ? { background: "var(--warn-soft)" } : undefined}>
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h4 className="font-medium">{model.name}</h4>
                            <StateBadge state={task?.state === "downloading" ? "downloading" : task?.state === "paused" ? "paused" : model.state} percent={task && task.bytes_total ? Math.round((task.bytes_done / task.bytes_total) * 100) : undefined} />
                          </div>
                          <div className="mt-1 text-sm text-[var(--fg-muted)]">{formatBytes(model.size_bytes)}</div>
                          <p className="mt-1 text-sm text-[var(--fg-muted)]">{model.summary}</p>
                          {model.depends_on.length ? (
                            <p className="mt-1 text-xs text-[var(--warn)]">需要先安装：{model.depends_on.map((id) => models.find((m) => m.id === id)?.name ?? id).join("、")}</p>
                          ) : null}
                          {short ? <p className="mt-1 text-xs text-[var(--warn)]">还差 {formatBytes(model.size_bytes - env.disk_free_bytes)}</p> : null}
                        </div>
                        <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
                          {model.state === "absent" || model.state === "corrupt" ? <Button variant="primary" className="h-8" disabled={short} onClick={() => void download(model.id)}>{model.state === "corrupt" ? "重新下载" : "下载"}</Button> : null}
                          {model.state === "downloading" ? <Button className="h-8" onClick={() => void pause(model.id)}>暂停</Button> : null}
                          {model.state === "paused" ? <Button variant="primary" className="h-8" onClick={() => void resume(model.id)}>继续</Button> : null}
                          {model.state === "installed" ? (
                            <>
                              <Button className="h-8" onClick={() => void verify(model.id)}>校验</Button>
                              <Button className="h-8" variant="danger" onClick={() => setPendingDelete(model)}>删除</Button>
                            </>
                          ) : null}
                        </div>
                      </div>
                      {model.state === "downloading" || model.state === "paused" || task ? (
                        <div className="mt-3 space-y-1">
                          <ProgressBar running={model.state === "downloading"} value={task && task.bytes_total ? (task.bytes_done / task.bytes_total) * 100 : 0} />
                          <div className="flex items-center justify-between text-xs text-[var(--fg-muted)]">
                            <span>
                              {formatBytes(task?.bytes_done ?? 0)} / {formatBytes(task?.bytes_total || model.size_bytes)} · {formatSpeed(task?.speed_bps ?? 0)} · 剩余 {formatEta(task?.eta_sec ?? 0)}
                              {model.state === "paused" ? " · 已暂停" : ""}
                            </span>
                            <Sparkline values={speedHistory[model.id] ?? []} />
                          </div>
                        </div>
                      ) : null}
                      <button className="mt-2 text-xs text-[var(--accent)]" onClick={() => setExpanded((e) => ({ ...e, [model.id]: !e[model.id] }))}>
                        {expanded[model.id] ? "收起详情" : "展开详情"}
                      </button>
                      {expanded[model.id] ? (
                        <dl className="mt-2 grid grid-cols-2 gap-2 text-xs text-[var(--fg-muted)]">
                          <div>来源：{model.source.type} {model.source.repo ?? model.source.url ?? ""}</div>
                          <div className="mono">SHA256：{shortHash(model.sha256)}</div>
                          <div>目标路径：{model.target_dir}/{model.id}</div>
                          <div>被哪些节点需要：{model.required_by.join("、") || "—"}</div>
                        </dl>
                      ) : null}
                    </article>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="删除模型？"
        danger
        message={pendingDelete ? `将删除「${pendingDelete.name}」。会影响节点：${pendingDelete.required_by.join("、") || "无"}。` : ""}
        confirmText="删除"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => { if (pendingDelete) void remove(pendingDelete.id); setPendingDelete(null); }}
      />
    </div>
  );
}

function StateBadge({ state, percent }: { state: ModelState | "finished" | "error"; percent?: number }) {
  if (state === "installed" || state === "finished") return <Badge tone="ok">已安装</Badge>;
  if (state === "downloading") return <Badge tone="run">下载中 {percent ?? 0}%</Badge>;
  if (state === "paused") return <Badge tone="warn">已暂停 {percent ?? 0}%</Badge>;
  if (state === "verifying") return <Badge tone="run">校验中</Badge>;
  if (state === "corrupt" || state === "error") return <Badge tone="danger">{state === "corrupt" ? "已损坏" : "校验失败"}</Badge>;
  return <Badge tone="muted">未下载</Badge>;
}

function GroupIcon({ id }: { id: string }) {
  const cls = "text-[var(--accent)]";
  if (id === "video_gen") return <Clapperboard size={18} className={cls} />;
  if (id === "upscale") return <Search size={18} className={cls} />;
  return <FastForward size={18} className={cls} />;
}
