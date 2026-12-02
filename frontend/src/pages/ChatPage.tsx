import { Film, Cpu, Image as ImageIcon, Loader2, Plus, Send, Trash2, Video } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { fileUrl } from "@/api/config";
import { getCapability, getJob, postChat, uploadAsset } from "@/api";
import { Button } from "@/components/Button";
import { ProgressBar } from "@/components/ProgressBar";
import { formatBytes } from "@/lib/format";
import { useToastStore } from "@/store/toastStore";
import type { Asset, Capability, ChatResult, Job } from "@/types";

type Msg = {
  id: string;
  role: "user" | "ai";
  text: string;
  asset?: Asset;
  jobId?: string | null;
  params?: ChatResult["params"];
  error?: string;
};

let seq = 0;
function nextId() {
  seq += 1;
  return `m${seq}`;
}

export function ChatPage() {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [attachment, setAttachment] = useState<Asset | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [cap, setCap] = useState<Capability | null>(null);
  const [jobs, setJobs] = useState<Record<string, Job>>({});
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    getCapability().then(setCap).catch(() => setCap(null));
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, jobs]);

  // 轮询所有在跑的任务
  useEffect(() => {
    const running = messages
      .map((m) => m.jobId)
      .filter((id): id is string => Boolean(id) && !["succeeded", "failed", "cancelled"].includes(jobs[id!]?.state ?? ""));
    if (!running.length) return;
    const timer = window.setInterval(() => {
      for (const id of running) {
        getJob(id)
          .then((j) => setJobs((prev) => ({ ...prev, [id]: j })))
          .catch(() => undefined);
      }
    }, 3000);
    return () => window.clearInterval(timer);
  }, [messages, jobs]);

  const pickFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setUploading(0);
    try {
      const asset = await uploadAsset(file, (pct) => setUploading(pct));
      setAttachment(asset);
      useToastStore.getState().success("已添加素材", asset.name);
    } catch (error) {
      useToastStore.getState().error("上传失败", error instanceof Error ? error.message : String(error));
    } finally {
      setUploading(null);
    }
  }, []);

  const send = useCallback(async () => {
    const text = input.trim();
    if (!text && !attachment) return;
    const mine: Msg = { id: nextId(), role: "user", text: text || "（只发了素材）", asset: attachment ?? undefined };
    setMessages((prev) => [...prev, mine]);
    setInput("");
    const sent = attachment;
    setAttachment(null);
    setBusy(true);
    try {
      const result = await postChat({ message: text || "把这张图做成视频", asset_id: sent?.id, auto_run: true });
      const ai: Msg = {
        id: nextId(),
        role: "ai",
        text: result.reply,
        jobId: result.job_id,
        params: result.params,
      };
      setMessages((prev) => [...prev, ai]);
      if (result.job_id) {
        setJobs((prev) => ({
          ...prev,
          [result.job_id!]: {
            job_id: result.job_id!,
            state: "queued",
            progress: 0,
            stage: "已排队",
            node_states: {},
            started_at: new Date().toISOString(),
            outputs: [],
          } as Job,
        }));
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      setMessages((prev) => [...prev, { id: nextId(), role: "ai", text: "这次没能开始。", error: msg }]);
      useToastStore.getState().error("出错了", msg);
    } finally {
      setBusy(false);
    }
  }, [input, attachment]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void send();
    }
  };

  return (
    <div className="anim-page flex h-full min-h-0 flex-col gap-3">
      <div className="card flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 text-sm">
        <span className="flex items-center gap-2 font-medium">
          <Cpu size={15} className="text-[var(--accent)]" />
          {cap ? `你的机器：${cap.tier.name} 档` : "正在识别硬件…"}
        </span>
        {cap ? (
          <>
            <span className="text-[var(--fg-muted)]">
              {cap.gpu.detected ? `${cap.gpu.name.replace(/^cuda:\d+\s*/, "")} · ${(cap.gpu.vram_total_mb / 1024).toFixed(1)}G 显存` : "未检测到显卡"}
            </span>
            <span className="text-[var(--fg-muted)]">
              推荐 {cap.tier.width}×{cap.tier.height} · {cap.tier.frames} 帧 · 超分 x{cap.tier.upscale}
            </span>
            <span className="text-[var(--fg-muted)]">上限 {cap.limit.width}×{cap.limit.height}</span>
          </>
        ) : null}
      </div>

      <div ref={listRef} className="scroll-thin min-h-0 flex-1 space-y-3 overflow-auto pr-1">
        {messages.length === 0 ? <Intro cap={cap} /> : null}
        {messages.map((m) => (
          <Bubble key={m.id} msg={m} job={m.jobId ? jobs[m.jobId] : undefined} />
        ))}
        {busy ? (
          <div className="flex items-center gap-2 text-sm text-[var(--fg-muted)]">
            <Loader2 size={14} className="animate-spin" /> 正在规划…
          </div>
        ) : null}
      </div>

      {uploading !== null ? (
        <div className="card px-4 py-2">
          <div className="mb-1 text-xs text-[var(--fg-muted)]">上传中 {Math.round(uploading)}%</div>
          <ProgressBar value={uploading ?? 0} />
        </div>
      ) : null}

      {attachment ? (
        <div className="card flex items-center gap-3 px-3 py-2">
          {attachment.kind === "video" ? <Video size={16} /> : <ImageIcon size={16} />}
          <span className="truncate text-sm">{attachment.name}</span>
          <span className="text-xs text-[var(--fg-muted)]">{formatBytes(attachment.size_bytes ?? 0)}</span>
          <button className="ml-auto text-[var(--fg-muted)] hover:text-[var(--danger)]" onClick={() => setAttachment(null)} title="移除">
            <Trash2 size={15} />
          </button>
        </div>
      ) : null}

      <div className="card flex items-end gap-2 p-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/*,video/*"
          className="hidden"
          onChange={(e) => {
            void pickFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <button
          className="win-btn h-9 w-9 shrink-0"
          title="上传图片或视频"
          onClick={() => fileRef.current?.click()}
          disabled={busy || uploading !== null}
        >
          <Plus size={18} />
        </button>
        <textarea
          className="input min-h-[38px] max-h-40 flex-1 resize-none py-2"
          placeholder="说说你想要什么，比如：把这张图做成 5 秒微动的视频，竖屏，出来再放大 2 倍"
          value={input}
          rows={1}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <Button variant="primary" onClick={() => void send()} disabled={busy || (!input.trim() && !attachment)}>
          <Send size={14} /> 发送
        </Button>
      </div>
    </div>
  );
}

function Intro({ cap }: { cap: Capability | null }) {
  const tips = [
    "把这张图做成 5 秒微动的视频",
    "竖屏 8 秒，人物慢慢转头",
    "刚才那段放大 2 倍、补帧到 48fps",
    "让最后一段无缝循环",
  ];
  return (
    <div className="card p-6">
      <h2 className="flex items-center gap-2 text-lg font-semibold">
        <Film size={18} className="text-[var(--accent)]" /> 和 Agent 说要什么，它来搭流程
      </h2>
      <p className="mt-2 text-sm text-[var(--fg-muted)]">
        用「+」上传图片或视频，再用一句话描述效果。 Agent 会按你的硬件选规格、拼好节点、直接开跑。
      </p>
      {cap ? (
        <p className="mt-1 text-sm text-[var(--fg-muted)]">
          当前机器按 <strong>{cap.tier.name}</strong> 档跑：{cap.tier.width}×{cap.tier.height}，{cap.tier.frames} 帧，约 {cap.tier.seconds} 秒。
        </p>
      ) : null}
      <ul className="mt-4 space-y-1.5 text-sm">
        {tips.map((t) => (
          <li key={t} className="text-[var(--fg-muted)]">· {t}</li>
        ))}
      </ul>
    </div>
  );
}

function Bubble({ msg, job }: { msg: Msg; job?: Job }) {
  const mine = msg.role === "user";
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[78%] rounded-xl border px-4 py-2.5 text-sm ${mine ? "border-[var(--accent)]/30 bg-[var(--accent-soft)]" : "border-[var(--line)] bg-[var(--bg-1)]"}`}>
        {msg.asset ? (
          <div className="mb-1.5 flex items-center gap-2 text-xs text-[var(--fg-muted)]">
            {msg.asset.kind === "video" ? <Video size={13} /> : <ImageIcon size={13} />}
            {msg.asset.name}
          </div>
        ) : null}
        <div className="whitespace-pre-wrap leading-6">{msg.text}</div>

        {msg.params ? (
          <div className="mt-2 border-t border-[var(--line)] pt-2 text-xs text-[var(--fg-muted)]">
            {msg.params.width}×{msg.params.height} · {msg.params.frames} 帧 · {msg.params.seconds}s
            {msg.params.upscale ? ` · 超分 x${msg.params.upscale}` : ""}
            {msg.params.interp ? ` · 补帧 x${msg.params.interp}` : ""}
          </div>
        ) : null}

        {msg.error ? (
          <div className="mt-2 rounded-md bg-[var(--danger)]/10 px-2 py-1.5 text-xs text-[var(--danger)]">
            {msg.error}
          </div>
        ) : null}

        {job ? <JobBlock job={job} /> : null}
      </div>
    </div>
  );
}

function JobBlock({ job }: { job: Job }) {
  const running = job.state === "running" || job.state === "queued";
  const failed = job.state === "failed";
  const videos = (job.outputs ?? []).filter((o) => o.kind === "video" || o.kind === "image");

  return (
    <div className="mt-2 border-t border-[var(--line)] pt-2">
      {running ? (
        <>
          <div className="mb-1 flex items-center gap-2 text-xs text-[var(--fg-muted)]">
            <Loader2 size={12} className="animate-spin" />
            {job.stage || "执行中"} {Math.round(job.progress)}%
          </div>
          <ProgressBar value={job.progress} />
        </>
      ) : null}
      {failed ? (
        <div className="text-xs text-[var(--danger)]">{job.error?.message ?? "任务失败"}</div>
      ) : null}
      {videos.map((o) => {
        // 视频/图片按原始宽高比显示，不拉伸、不撑满一屏。
        // 之前只有 w-full：竖屏 768×1344 会占满整个对话区，
        // 而方形 960×960 在宽容器里又会被压扁。
        const ratio = o.width && o.height ? `${o.width} / ${o.height}` : undefined;
        return (
          <div key={o.path} className="mt-2 overflow-hidden rounded-lg border border-[var(--line)]">
            {o.kind === "video" ? (
              <video
                src={fileUrl(o.path)}
                controls
                className="block w-full bg-black object-contain"
                style={{ maxHeight: 420, aspectRatio: ratio }}
              />
            ) : (
              <img
                src={fileUrl(o.path)}
                alt="结果"
                className="block w-full bg-black object-contain"
                style={{ maxHeight: 420, aspectRatio: ratio }}
              />
            )}
            <div className="flex items-center justify-between px-2 py-1 text-[11px] text-[var(--fg-muted)]">
              <span>
                {o.width ? `${o.width}×${o.height}` : ""} {o.duration ? ` · ${o.duration}s` : ""} {o.fps ? ` · ${o.fps}fps` : ""}
              </span>
              <span className="mono truncate pl-2" title={o.path}>{o.path}</span>
            </div>
          </div>
        );
      })}
    </div>
  );
}
