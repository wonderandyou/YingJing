import { ApiError } from "@/api/errors";
import { createCatalog } from "@/mock/catalog";
import { MOCK_OBJECT_INFO } from "@/mock/objectInfo";
import type {
  Asset,
  ComfyStatus,
  HealthInfo,
  InstalledModel,
  Job,
  JobEventHandlers,
  JobFinishedEvent,
  ModelGroup,
  ModelInfo,
  ModelProgress,
  ObjectInfo,
  WorkflowGraph,
  WorkflowListItem,
  WorkflowRecord,
  WorkflowUi,
} from "@/types";

const startedAt = Date.now();
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

function id(prefix: string): string {
  return `${prefix}_${Math.random().toString(16).slice(2, 10)}${Date.now().toString(16).slice(-4)}`;
}

function nowIso(): string {
  return new Date().toISOString();
}

function placeholderThumb(label: string, hue: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <rect width="640" height="360" fill="hsl(${hue},35%,82%)"/>
    <rect x="24" y="24" width="592" height="312" fill="none" stroke="hsl(${hue},30%,45%)" stroke-width="2"/>
    <text x="40" y="300" fill="hsl(${hue},30%,25%)" font-size="26" font-family="sans-serif">${label}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

type DownloadTask = ModelProgress & { timer?: number; paused?: boolean };

class MockBackend {
  comfyRunning = false;
  comfyStarting = false;
  groups: ModelGroup[] = createCatalog();
  workflows = new Map<string, WorkflowRecord & { updated_at: string; cover?: string }>();
  assets: Asset[] = [
    {
      id: "asset_demo_girl",
      path: "assets/wheat-girl.png",
      name: "wheat-girl.png",
      kind: "image",
      width: 832,
      height: 832,
      size_bytes: 1_843_200,
      sha256: "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822c",
      created_at: nowIso(),
      thumb: placeholderThumb("wheat-girl.png", 28),
    },
    {
      id: "asset_demo_clip",
      path: "assets/demo-loop.mp4",
      name: "demo-loop.mp4",
      kind: "video",
      width: 1280,
      height: 720,
      duration: 4.2,
      fps: 24,
      size_bytes: 4_210_000,
      sha256: "c4ca4238a0b923820dcc509a6f75849b01234567",
      created_at: nowIso(),
      thumb: placeholderThumb("demo-loop.mp4", 260),
    },
  ];
  jobs = new Map<string, Job & { lines: string[] }>();
  downloads = new Map<string, DownloadTask>();
  modelTaskIndex = new Map<string, string>();
  failNextJob = false;

  findModel(modelId: string): ModelInfo {
    for (const group of this.groups) {
      const found = group.models.find((item) => item.id === modelId);
      if (found) return found;
    }
    throw new ApiError(`找不到模型 ${modelId}`, `model not found: ${modelId}`, 404, "INTERNAL", modelId);
  }

  health(): HealthInfo {
    return { ok: true, version: "0.2.0-mock", uptime_sec: Math.floor((Date.now() - startedAt) / 1000) };
  }

  comfyStatus(): ComfyStatus {
    return {
      running: this.comfyRunning,
      url: "http://127.0.0.1:8188",
      gpu: this.comfyRunning ? { name: "NVIDIA GeForce RTX 4090", vram_total_mb: 24564, vram_used_mb: 3120 } : null,
      comfy_version: this.comfyRunning ? "0.3.45" : null,
    };
  }

  objectInfo(): ObjectInfo {
    return MOCK_OBJECT_INFO;
  }

  async startComfy(): Promise<{ ok: boolean; task_id: string }> {
    if (this.comfyRunning) return { ok: true, task_id: "comfy_already" };
    this.comfyStarting = true;
    const task_id = id("comfy");
    window.setTimeout(() => {
      this.comfyStarting = false;
      this.comfyRunning = true;
    }, 2200);
    return { ok: true, task_id };
  }

  async stopComfy(): Promise<{ ok: boolean }> {
    this.comfyRunning = false;
    this.comfyStarting = false;
    return { ok: true };
  }

  catalog(): { groups: ModelGroup[] } {
    return { groups: this.groups };
  }

  installed(): { installed: InstalledModel[] } {
    const installed: InstalledModel[] = [];
    for (const group of this.groups) {
      for (const model of group.models) {
        if (model.installed) {
          installed.push({
            id: model.id,
            path: `models/${model.target_dir}/${model.id}`,
            size_bytes: model.installed_size ?? model.size_bytes,
            verified: model.state === "installed",
          });
        }
      }
    }
    return { installed };
  }

  startDownload(modelId: string): { task_id: string } {
    const model = this.findModel(modelId);
    const existing = this.modelTaskIndex.get(modelId);
    if (existing && this.downloads.get(existing)?.state === "downloading") return { task_id: existing };
    const task_id = id("dl");
    const task: DownloadTask = {
      id: task_id,
      model_id: modelId,
      state: "downloading",
      bytes_done: model.state === "paused" ? Math.floor(model.size_bytes * 0.62) : 0,
      bytes_total: model.size_bytes,
      speed_bps: 0,
      eta_sec: 0,
    };
    model.state = "downloading";
    model.installed = false;
    this.downloads.set(task_id, task);
    this.modelTaskIndex.set(modelId, task_id);
    this.tickDownload(task_id);
    return { task_id };
  }

  private tickDownload(taskId: string): void {
    const task = this.downloads.get(taskId);
    if (!task || task.paused) return;
    const model = this.findModel(task.model_id);
    const chunk = Math.max(model.size_bytes / 40, 8 * 1024 * 1024);
    task.timer = window.setTimeout(() => {
      const current = this.downloads.get(taskId);
      if (!current || current.paused || current.state !== "downloading") return;
      current.bytes_done = Math.min(current.bytes_total, current.bytes_done + chunk);
      current.speed_bps = chunk * 2.4;
      current.eta_sec = current.speed_bps ? Math.round((current.bytes_total - current.bytes_done) / current.speed_bps) : 0;
      if (current.bytes_done >= current.bytes_total) {
        model.state = "installed";
        model.installed = true;
        model.installed_size = model.size_bytes;
        current.state = "installed";
        current.speed_bps = 0;
        current.eta_sec = 0;
        return;
      }
      this.tickDownload(taskId);
    }, 450);
  }

  pause(modelId: string): { ok: boolean } {
    const taskId = this.modelTaskIndex.get(modelId);
    const model = this.findModel(modelId);
    if (taskId) {
      const task = this.downloads.get(taskId);
      if (task) {
        task.paused = true;
        task.state = "paused";
        task.speed_bps = 0;
        if (task.timer) window.clearTimeout(task.timer);
      }
    }
    if (model.state === "downloading") model.state = "paused";
    return { ok: true };
  }

  resume(modelId: string): { ok: boolean } {
    const model = this.findModel(modelId);
    const existing = this.modelTaskIndex.get(modelId);
    if (existing) {
      const task = this.downloads.get(existing);
      if (task) {
        task.paused = false;
        task.state = "downloading";
        model.state = "downloading";
        this.tickDownload(existing);
        return { ok: true };
      }
    }
    this.startDownload(modelId);
    return { ok: true };
  }

  async verify(modelId: string): Promise<{ ok: boolean; sha256_match: boolean }> {
    const model = this.findModel(modelId);
    model.state = "verifying";
    await wait(600);
    if (!model.installed) {
      model.state = "absent";
      return { ok: true, sha256_match: false };
    }
    model.state = "installed";
    return { ok: true, sha256_match: true };
  }

  remove(modelId: string): { ok: boolean } {
    const model = this.findModel(modelId);
    model.installed = false;
    model.installed_size = undefined;
    model.state = "absent";
    const taskId = this.modelTaskIndex.get(modelId);
    if (taskId) {
      const task = this.downloads.get(taskId);
      if (task?.timer) window.clearTimeout(task.timer);
      this.downloads.delete(taskId);
      this.modelTaskIndex.delete(modelId);
    }
    return { ok: true };
  }

  progress(taskId: string): ModelProgress {
    const task = this.downloads.get(taskId);
    if (!task) throw new ApiError("找不到下载任务", `progress not found: ${taskId}`, 404);
    const { timer: _t, paused: _p, ...rest } = task;
    return rest;
  }

  listAssets(): { items: Asset[] } {
    return { items: [...this.assets].reverse() };
  }

  async upload(file: File, onProgress?: (percent: number) => void): Promise<Asset> {
    for (let i = 1; i <= 10; i += 1) {
      await wait(70);
      onProgress?.(i * 10);
    }
    const kind: Asset["kind"] = file.type.startsWith("video") ? "video" : file.type.startsWith("audio") ? "audio" : "image";
    const item: Asset = {
      id: id("asset"),
      path: `assets/${file.name}`,
      name: file.name,
      kind,
      width: kind === "audio" ? undefined : 1280,
      height: kind === "audio" ? undefined : 720,
      duration: kind === "image" ? undefined : 3,
      sha256: `${file.name}-mock-sha256-abcdef012345`,
      size_bytes: file.size,
      created_at: nowIso(),
      thumb: kind === "audio" ? undefined : placeholderThumb(file.name, 200),
    };
    this.assets.push(item);
    return item;
  }

  deleteAsset(assetId: string): { ok: boolean } {
    this.assets = this.assets.filter((item) => item.id !== assetId);
    return { ok: true };
  }

  createWorkflow(body: WorkflowRecord): { id: string } {
    const workflowId = id("wf");
    this.workflows.set(workflowId, { ...body, id: workflowId, updated_at: nowIso() });
    return { id: workflowId };
  }

  listWorkflows(): { items: WorkflowListItem[] } {
    return {
      items: [...this.workflows.values()]
        .map((item) => ({ id: item.id!, name: item.name, updated_at: item.updated_at, cover: item.cover }))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
    };
  }

  getWorkflow(workflowId: string): WorkflowRecord {
    const found = this.workflows.get(workflowId);
    if (!found) throw new ApiError("找不到工作流", `workflow not found: ${workflowId}`, 404);
    const { updated_at: _u, cover: _c, ...payload } = found;
    return payload;
  }

  updateWorkflow(workflowId: string, body: Partial<WorkflowRecord>): { ok: boolean } {
    const found = this.workflows.get(workflowId);
    if (!found) throw new ApiError("找不到工作流", `workflow not found: ${workflowId}`, 404);
    this.workflows.set(workflowId, { ...found, ...body, id: workflowId, updated_at: nowIso() });
    return { ok: true };
  }

  deleteWorkflow(workflowId: string): { ok: boolean } {
    this.workflows.delete(workflowId);
    return { ok: true };
  }

  createJob(body: {
    workflow_id?: string;
    workflow: WorkflowGraph;
    ui?: WorkflowUi;
    run_mode: "all" | "selected";
    selected?: string[];
  }): { job_id: string } {
    if (!this.comfyRunning) {
      throw new ApiError("ComfyUI 未运行", "ComfyUI is not running", 409, "COMFY_OFFLINE");
    }
    const keys =
      body.run_mode === "selected" && body.selected?.length
        ? body.selected.filter((key) => key in body.workflow)
        : Object.keys(body.workflow);
    if (!keys.length) {
      throw new ApiError("节点图非法", "empty workflow", 400, "GRAPH_INVALID", "未选择可运行的节点");
    }
    const node_states: Job["node_states"] = {};
    for (const key of keys) node_states[key] = "idle";
    const jobId = id("job");
    const job: Job & { lines: string[] } = {
      job_id: jobId,
      workflow_id: body.workflow_id,
      state: "queued",
      progress: 0,
      stage: "排队中",
      node_states,
      started_at: nowIso(),
      outputs: [],
      lines: [`[${new Date().toLocaleTimeString()}] 任务已创建，节点 ${keys.length} 个`],
    };
    this.jobs.set(jobId, job);
    return { job_id: jobId };
  }

  listJobs(): { items: Job[] } {
    return {
      items: [...this.jobs.values()]
        .map(({ lines: _l, ...job }) => job)
        .sort((a, b) => b.started_at.localeCompare(a.started_at)),
    };
  }

  getJob(jobId: string): Job {
    const job = this.jobs.get(jobId);
    if (!job) throw new ApiError("找不到任务", `job not found: ${jobId}`, 404);
    const { lines: _l, ...rest } = job;
    return rest;
  }

  cancelJob(jobId: string): { ok: boolean } {
    const job = this.jobs.get(jobId);
    if (!job) throw new ApiError("找不到任务", `job not found: ${jobId}`, 404);
    if (job.state === "running" || job.state === "queued") {
      job.state = "cancelled";
      job.stage = "已取消";
      job.ended_at = nowIso();
      job.lines.push(`[${new Date().toLocaleTimeString()}] 用户取消任务`);
    }
    return { ok: true };
  }

  getLog(jobId: string): { lines: string[] } {
    const job = this.jobs.get(jobId);
    if (!job) throw new ApiError("找不到任务", `job not found: ${jobId}`, 404);
    return { lines: job.lines };
  }

  subscribe(jobId: string, handlers: JobEventHandlers): () => void {
    const job = this.jobs.get(jobId);
    if (!job) {
      handlers.onError?.(new ApiError("找不到任务", `job not found: ${jobId}`, 404));
      return () => undefined;
    }
    let stopped = false;
    const nodes = Object.keys(job.node_states);
    const simulate = async () => {
      job.state = "running";
      job.stage = "加载模型 1/5";
      handlers.onProgress?.({ job_id: jobId, progress: 4, stage: job.stage, node_states: { ...job.node_states } });
      for (let i = 0; i < nodes.length; i += 1) {
        if (stopped || this.jobs.get(jobId)?.state === "cancelled") return;
        const nodeId = nodes[i];
        job.node_states[nodeId] = "running";
        const stages = ["加载模型 2/5", "加载模型 5/5", "采样 18%", "采样 40%", "采样 76%", "写出帧"];
        for (let s = 0; s < stages.length; s += 1) {
          if (stopped || this.jobs.get(jobId)?.state === "cancelled") return;
          await wait(300);
          job.progress = Math.round(((i + (s + 1) / stages.length) / nodes.length) * 96);
          job.stage = `${stages[s]} · #${nodeId}`;
          job.lines.push(`[${new Date().toLocaleTimeString()}] #${nodeId} ${job.stage}`);
          handlers.onProgress?.({
            job_id: jobId,
            progress: job.progress,
            stage: job.stage,
            node_states: { ...job.node_states },
          });
        }
        if (this.failNextJob) {
          this.failNextJob = false;
          job.node_states[nodeId] = "error";
          job.state = "failed";
          job.stage = "显存不足";
          job.ended_at = nowIso();
          job.error = {
            message: "显存不足 / CUDA out of memory",
            node_id: nodeId,
            raw: "torch.cuda.OutOfMemoryError: CUDA out of memory. Tried to allocate 2.40 GiB.",
          };
          job.lines.push(`[${new Date().toLocaleTimeString()}] 失败：${job.error.raw}`);
          handlers.onFinished?.({ job_id: jobId, state: "failed", outputs: [], error: job.error });
          return;
        }
        job.node_states[nodeId] = "done";
        const output = {
          node_id: nodeId,
          kind: "video" as const,
          path: `output/${jobId}_${nodeId}.mp4`,
          width: 832,
          height: 832,
          duration: 5.16,
          fps: 24,
        };
        job.outputs.push(output);
        job.lines.push(`[${new Date().toLocaleTimeString()}] #${nodeId} 完成，耗时 ${(1.6 + i).toFixed(1)}s`);
        handlers.onNodeDone?.({ job_id: jobId, node_id: nodeId, output });
      }
      if (stopped || this.jobs.get(jobId)?.state === "cancelled") {
        const finished: JobFinishedEvent = { job_id: jobId, state: "cancelled", outputs: job.outputs };
        handlers.onFinished?.(finished);
        return;
      }
      job.state = "succeeded";
      job.progress = 100;
      job.stage = "完成";
      job.ended_at = nowIso();
      job.lines.push(`[${new Date().toLocaleTimeString()}] 全部完成`);
      handlers.onFinished?.({ job_id: jobId, state: "succeeded", outputs: job.outputs });
    };
    window.setTimeout(() => void simulate(), 200);
    return () => {
      stopped = true;
    };
  }
}

export const mockBackend = new MockBackend();
