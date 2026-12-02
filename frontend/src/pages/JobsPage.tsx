import { Copy, FolderOpen, RotateCcw, ScrollText, X, ListTodo } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/Badge";
import { EmptyState } from "@/components/EmptyState";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/Button";
import { Modal } from "@/components/Modal";
import { ProgressBar } from "@/components/ProgressBar";
import { Skeleton } from "@/components/Skeleton";
import { VirtualList } from "@/components/VirtualList";
import { formatDateGroup, formatTime } from "@/lib/format";
import * as api from "@/api";
import { useAppStore } from "@/store/appStore";
import { useJobsStore } from "@/store/jobsStore";
import { useProjectStore } from "@/store/projectStore";
import { useToastStore } from "@/store/toastStore";
import type { Job } from "@/types";

export function JobsPage() {
  const { items, logs, loading, load, cancel, loadLog } = useJobsStore();
  const projects = useProjectStore((s) => s.items);
  const [logId, setLogId] = useState<string | null>(null);
  useEffect(() => { void load(); }, [load]);
  const grouped = useMemo(() => {
    const map = new Map<string, Job[]>();
    for (const job of items) {
      const key = formatDateGroup(job.started_at);
      map.set(key, [...(map.get(key) ?? []), job]);
    }
    return [...map.entries()];
  }, [items]);
  const useVirtual = items.length >= 500;

  const openFolder = async (job: Job) => {
    const path = job.outputs[0]?.path;
    if (!path) return;
    // pywebview 下没有 Electron 的 showItemInFolder，改由后端 explorer /select 打开
    try {
      await api.revealPath(path);
    } catch {
      try {
        await navigator.clipboard.writeText(path);
        useToastStore.getState().info("已复制产物路径", path);
      } catch {
        useToastStore.getState().info("产物路径", path);
      }
    }
  };

  const retryJob = async (job: Job) => {
    try {
      await api.retryJob(job.job_id);
      useAppStore.getState().setPage("chat");
      useToastStore.getState().info("已按原参数重新提交", "去聊天页看进度");
    } catch (error) {
      useToastStore.getState().error("重试失败", error instanceof Error ? error.message : String(error));
    }
  };

  const renderJob = (job: Job) => {
    const project = projects.find((p) => p.id === job.workflow_id)?.name ?? job.workflow_id ?? "未关联项目";
    const running = job.state === "running" || job.state === "queued";
    const elapsed = job.ended_at || running
      ? Math.max(0, Math.round(((job.ended_at ? new Date(job.ended_at).getTime() : Date.now()) - new Date(job.started_at).getTime()) / 1000))
      : 0;
    return (
      <article className="card mb-3 p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="mono text-xs text-[var(--fg-muted)]">{job.job_id}</span>
              <StateBadge state={job.state} />
            </div>
            <div className="mt-1 text-sm">{project}</div>
            <div className="text-xs text-[var(--fg-muted)]">{formatTime(job.started_at)} · 耗时 {elapsed}s</div>
          </div>
          <div className="flex flex-wrap justify-end gap-1.5">
            {running ? <Button className="h-8" onClick={() => void cancel(job.job_id)}><X size={14} /> 取消</Button> : null}
            {job.state === "failed" ? <Button className="h-8" onClick={() => void retryJob(job)}><RotateCcw size={14} /> 重试</Button> : null}
            <Button className="h-8" onClick={() => { setLogId(job.job_id); void loadLog(job.job_id); }}><ScrollText size={14} /> 日志</Button>
            {job.outputs.length ? <Button className="h-8" onClick={() => void openFolder(job)}><FolderOpen size={14} /> 定位产物</Button> : null}
          </div>
        </div>
        {running ? (
          <div className="mt-3">
            <div className="mb-1 flex justify-between text-xs text-[var(--fg-muted)]">
              <span>{job.stage}</span>
              <span>{Math.round(job.progress)}%</span>
            </div>
            <ProgressBar value={job.progress} running />
          </div>
        ) : null}
        {job.state === "failed" && job.error ? (
          <div className="mt-3 rounded-lg bg-[var(--bg-2)] p-3 text-sm">
            <div className="text-[var(--danger)]">{job.error.message}</div>
            {job.error.raw ? <pre className="mono mt-1 max-h-24 overflow-auto text-xs text-[var(--fg-muted)]">{job.error.raw}</pre> : null}
            <div className="mt-2 flex gap-2">
              <Button className="h-8 text-xs" onClick={() => void navigator.clipboard.writeText(job.error?.raw ?? job.error?.message ?? "")}><Copy size={12} /> 复制错误原文</Button>
              {/out of memory|显存不足|OOM/i.test(`${job.error.message} ${job.error.raw ?? ""}`) ? (
                <Button className="h-8 text-xs" onClick={() => useToastStore.getState().info("建议", "把宽度或高度降低一档，或改用 x2 超分后重试")}>降低分辨率 / 换 x2</Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </article>
    );
  };

  return (
    <div className="anim-page flex h-full min-h-0 flex-col">
      <PageHeader title="任务中心" description="查看运行中和历史任务" />
      {loading && !items.length ? <div className="space-y-3">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-24" />)}</div> : null}
      {!loading && !items.length ? (
        <EmptyState
          icon={<ListTodo size={36} strokeWidth={1.5} />}
          title="还没有任务"
          description="在画布上点「运行全部」，任务就会出现在这里。"
        />
      ) : null}
      {useVirtual ? (
        <VirtualList items={items} itemHeight={168} height={620} getKey={(job) => job.job_id} render={(job) => renderJob(job)} />
      ) : (
        <div className="min-h-0 flex-1 overflow-auto scroll-thin stagger">
          {grouped.map(([date, list]) => (
            <section key={date} className="mb-5">
              <h2 className="mb-2 text-sm text-[var(--fg-muted)]">{date}</h2>
              {list.map((job) => <div key={job.job_id}>{renderJob(job)}</div>)}
            </section>
          ))}
        </div>
      )}
      <Modal open={Boolean(logId)} title="任务日志" onClose={() => setLogId(null)}>
        <pre className="mono max-h-80 overflow-auto whitespace-pre-wrap text-xs leading-6">{(logId && logs[logId]?.join("\n")) || "暂无日志"}</pre>
      </Modal>
    </div>
  );
}

function StateBadge({ state }: { state: Job["state"] }) {
  if (state === "succeeded") return <Badge tone="ok">成功</Badge>;
  if (state === "running") return <Badge tone="run">运行中</Badge>;
  if (state === "queued") return <Badge tone="warn">排队</Badge>;
  if (state === "failed") return <Badge tone="danger">失败</Badge>;
  return <Badge tone="muted">已取消</Badge>;
}
