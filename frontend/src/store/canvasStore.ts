import { create } from "zustand";
import * as api from "@/api";
import { isLinkArray, isLinkValue, typesCompatible } from "@/nodes/compatibility";
import { defaultInputsFor, getStaticDef } from "@/nodes/definitions";
import { useAppStore } from "@/store/appStore";
import { useJobsStore } from "@/store/jobsStore";
import { useRegistryStore } from "@/store/registryStore";
import { useToastStore } from "@/store/toastStore";
import type { LinkValue, RuntimeNodeState, WorkflowGraph, WorkflowNode, WorkflowRecord, WorkflowUi } from "@/types";

export type DerivedEdge = {
  id: string;
  source: string;
  sourceHandle: string;
  target: string;
  targetHandle: string;
};

export type GraphIssue = { nodeId: string; port?: string; message: string };

type PreviewMap = Record<string, { path?: string; kind?: "video" | "image"; thumb?: string }>;

type CanvasState = {
  workflowId: string | null;
  name: string;
  workflow: WorkflowGraph;
  ui: WorkflowUi;
  selectedIds: string[];
  nodeStates: Record<string, RuntimeNodeState>;
  previews: PreviewMap;
  logs: string[];
  logOpen: boolean;
  saving: boolean;
  runningJobId: string | null;
  zoom: number;
  dirty: boolean;
  setZoom: (zoom: number) => void;
  setLogOpen: (open: boolean) => void;
  setSelected: (ids: string[]) => void;
  setName: (name: string) => void;
  openWorkflow: (id: string) => Promise<void>;
  newBlank: (id: string, name: string) => void;
  addNode: (classType: string, position: { x: number; y: number }) => string | null;
  moveNode: (id: string, position: { x: number; y: number }) => void;
  resizeNode: (id: string, width: number) => void;
  updateInput: (id: string, key: string, value: unknown) => void;
  renameNode: (id: string, title: string) => void;
  toggleCollapsed: (id: string) => void;
  duplicateNodes: (ids: string[]) => void;
  removeNodes: (ids: string[]) => void;
  connect: (source: string, sourceSlot: number, target: string, targetInput: string) => boolean;
  disconnect: (target: string, targetInput: string, source?: string, sourceSlot?: number) => void;
  clearGraph: () => void;
  autoLayout: () => void;
  save: () => Promise<void>;
  run: (mode: "all" | "selected") => Promise<void>;
  stop: () => Promise<void>;
  payload: () => WorkflowRecord;
};

let saveTimer: number | null = null;
let unsubscribeEvents: (() => void) | null = null;

function nextId(workflow: WorkflowGraph): string {
  const max = Object.keys(workflow).reduce((acc, key) => {
    const n = Number.parseInt(key, 10);
    return Number.isFinite(n) ? Math.max(acc, n) : acc;
  }, 0);
  return String(max + 1);
}

function defOf(classType: string) {
  return useRegistryStore.getState().getDef(classType) ?? getStaticDef(classType);
}

function placeholderPreview(label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360"><rect width="640" height="360" fill="#e8eef8"/><text x="32" y="300" fill="#2155d4" font-size="26" font-family="sans-serif">${label}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function deriveEdges(workflow: WorkflowGraph): DerivedEdge[] {
  const edges: DerivedEdge[] = [];
  for (const [target, node] of Object.entries(workflow)) {
    for (const [inputName, value] of Object.entries(node.inputs)) {
      const links: LinkValue[] = isLinkArray(value)
        ? (value as LinkValue[])
        : isLinkValue(value)
          ? [value]
          : [];
      for (const [source, slot] of links) {
        edges.push({
          id: `e_${source}_${slot}_${target}_${inputName}`,
          source,
          sourceHandle: String(slot),
          target,
          targetHandle: inputName,
        });
      }
    }
  }
  return edges;
}

// 端口名 → 人话。原来的提示只写「缺少必填端口 video」，用户根本不知道那是什么、该怎么补。
const PORT_HINT: Record<string, string> = {
  video: "把生成节点的视频输出拖到它左边的小圆点上",
  image: "把图片节点的输出拖到它左边的小圆点上",
  images: "把图片节点的输出拖到它左边的小圆点上",
  audio: "把音频节点的输出拖到它左边的小圆点上",
  first_frame: "把图片输入节点的输出拖过来当首帧",
  last_frame: "把图片输入节点的输出拖过来当尾帧",
  model: "先连一个模型加载节点",
  clip: "先连一个文本编码器节点",
  vae: "先连一个 VAE 节点",
  latent: "先连一个潜空间/采样节点",
  samples: "先连一个采样器节点",
  mask: "先连一个遮罩节点",
  conditioning: "先连一个条件/文本节点",
  positive: "先连正向条件（提示词）",
  negative: "先连负向条件",
};

function portExplain(port: string) {
  return PORT_HINT[port] ?? "把上游节点的输出拖到它左边的小圆点上";
}

export function validateGraph(workflow: WorkflowGraph): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const adj = new Map<string, string[]>();
  for (const edge of deriveEdges(workflow)) {
    adj.set(edge.source, [...(adj.get(edge.source) ?? []), edge.target]);
  }
  const visit = (id: string) => {
    if (visited.has(id)) return;
    if (visiting.has(id)) {
      issues.push({ nodeId: id, message: `节点 #${id} 处于环路中` });
      return;
    }
    visiting.add(id);
    for (const next of adj.get(id) ?? []) visit(next);
    visiting.delete(id);
    visited.add(id);
  };
  Object.keys(workflow).forEach(visit);

  for (const [id, node] of Object.entries(workflow)) {
    const def = defOf(node.class_type);
    if (!def) {
      issues.push({ nodeId: id, message: `未知节点类型 ${node.class_type}` });
      continue;
    }
    for (const input of def.inputs) {
      if (input.control !== "socket" || !input.required) continue;
      const value = node.inputs[input.name];
      const linked = isLinkValue(value) || isLinkArray(value);
      if (!linked) {
        issues.push({
          nodeId: id,
          port: input.name,
          message: `节点 #${id}「${def.title}」的 ${input.name} 还没连线 —— ${portExplain(input.name)}`,
        });
      }
    }
    // 提示词空着也拦一下：H3 一次要跑六七分钟，空提示词出来基本是废片
    for (const input of def.inputs) {
      if (input.name !== "prompt" || input.control !== "text") continue;
      const raw = node.inputs[input.name];
      const isEmpty = typeof raw !== "string" ? raw === undefined || raw === null || raw === "" : !raw.trim();
      if (isEmpty) {
        issues.push({
          nodeId: id,
          port: "prompt",
          message: `节点 #${id}「${def.title}」的提示词是空的 —— 先写一句想要什么画面，不然白等一轮`,
        });
      }
    }
  }
  return issues;
}

export const useCanvasStore = create<CanvasState>((set, get) => ({
  workflowId: null,
  name: "未命名项目",
  workflow: {},
  ui: {},
  selectedIds: [],
  nodeStates: {},
  previews: {},
  logs: [],
  logOpen: false,
  saving: false,
  runningJobId: null,
  zoom: 1,
  dirty: false,
  setZoom: (zoom) => set({ zoom }),
  setLogOpen: (open) => set({ logOpen: open }),
  setSelected: (ids) => {
    const prev = get().selectedIds;
    if (prev.length === ids.length && prev.every((id, i) => id === ids[i])) return;
    set({ selectedIds: ids });
  },
  setName: (name) => {
    set({ name, dirty: true });
    scheduleSave();
  },
  payload: () => ({
    id: get().workflowId ?? undefined,
    name: get().name,
    workflow: get().workflow,
    ui: get().ui,
  }),
  openWorkflow: async (id) => {
    try {
      const data = await api.getWorkflow(id);
      set({
        workflowId: data.id ?? id,
        name: data.name,
        workflow: data.workflow,
        ui: data.ui,
        selectedIds: [],
        nodeStates: {},
        previews: {},
        logs: [`已打开项目「${data.name}」`],
        dirty: false,
      });
    } catch (error) {
      useToastStore.getState().error("打开项目失败", error);
    }
  },
  newBlank: (id, name) => {
    set({
      workflowId: id,
      name,
      workflow: {},
      ui: {},
      selectedIds: [],
      nodeStates: {},
      previews: {},
      logs: ["新项目已创建，从左侧拖入节点开始"],
      dirty: false,
    });
  },
  addNode: (classType, position) => {
    const def = defOf(classType);
    if (!def) return null;
    const id = nextId(get().workflow);
    const node: WorkflowNode = { class_type: classType, inputs: defaultInputsFor(def) };
    set({
      workflow: { ...get().workflow, [id]: node },
      ui: { ...get().ui, [id]: { pos: [position.x, position.y], width: 260 } },
      dirty: true,
      logs: [...get().logs, `已添加「${def.title}」(#${id})`],
    });
    scheduleSave();
    return id;
  },
  moveNode: (id, position) => {
    const current = get().ui[id] ?? { pos: [0, 0] };
    set({ ui: { ...get().ui, [id]: { ...current, pos: [position.x, position.y] } }, dirty: true });
    scheduleSave();
  },
  resizeNode: (id, width) => {
    const current = get().ui[id] ?? { pos: [0, 0] };
    set({ ui: { ...get().ui, [id]: { ...current, width } }, dirty: true });
    scheduleSave();
  },
  updateInput: (id, key, value) => {
    const node = get().workflow[id];
    if (!node) return;
    set({
      workflow: { ...get().workflow, [id]: { ...node, inputs: { ...node.inputs, [key]: value } } },
      dirty: true,
    });
    scheduleSave();
  },
  renameNode: (id, title) => {
    const current = get().ui[id] ?? { pos: [0, 0] };
    set({ ui: { ...get().ui, [id]: { ...current, title } }, dirty: true });
    scheduleSave();
  },
  toggleCollapsed: (id) => {
    const current = get().ui[id] ?? { pos: [0, 0] };
    set({ ui: { ...get().ui, [id]: { ...current, collapsed: !current.collapsed } }, dirty: true });
    scheduleSave();
  },
  duplicateNodes: (ids) => {
    const mapping = new Map<string, string>();
    let workflow = { ...get().workflow };
    let ui = { ...get().ui };
    for (const oldId of ids) {
      const node = workflow[oldId];
      if (!node) continue;
      const newId = nextId(workflow);
      mapping.set(oldId, newId);
      const pos = ui[oldId]?.pos ?? [0, 0];
      workflow = { ...workflow, [newId]: { class_type: node.class_type, inputs: { ...node.inputs } } };
      ui = { ...ui, [newId]: { ...ui[oldId], pos: [pos[0] + 40, pos[1] + 40] } };
    }
    for (const newId of mapping.values()) {
      const node = workflow[newId];
      const inputs = { ...node.inputs };
      for (const [key, value] of Object.entries(inputs)) {
        if (isLinkValue(value) && mapping.has(value[0])) inputs[key] = [mapping.get(value[0])!, value[1]];
        if (isLinkArray(value)) {
          inputs[key] = value.map((link) => (mapping.has(link[0]) ? [mapping.get(link[0])!, link[1]] : link));
        }
      }
      workflow[newId] = { ...node, inputs };
    }
    set({ workflow, ui, selectedIds: [...mapping.values()], dirty: true });
    scheduleSave();
  },
  removeNodes: (ids) => {
    const workflow = { ...get().workflow };
    const ui = { ...get().ui };
    for (const id of ids) {
      delete workflow[id];
      delete ui[id];
    }
    for (const node of Object.values(workflow)) {
      for (const [key, value] of Object.entries(node.inputs)) {
        if (isLinkValue(value) && ids.includes(value[0])) delete node.inputs[key];
        if (isLinkArray(value)) {
          const next = value.filter((link) => !ids.includes(link[0]));
          if (next.length) node.inputs[key] = next;
          else delete node.inputs[key];
        }
      }
    }
    set({
      workflow,
      ui,
      selectedIds: get().selectedIds.filter((id) => !ids.includes(id)),
      dirty: true,
    });
    scheduleSave();
  },
  connect: (source, sourceSlot, target, targetInput) => {
    const sourceNode = get().workflow[source];
    const targetNode = get().workflow[target];
    if (!sourceNode || !targetNode || source === target) return false;
    const sourceDef = defOf(sourceNode.class_type);
    const targetDef = defOf(targetNode.class_type);
    const out = sourceDef?.outputs[sourceSlot];
    const inp = targetDef?.inputs.find((item) => item.name === targetInput);
    if (!out || !inp) return false;
    if (!typesCompatible(out.type, inp.type, inp.name)) return false;
    const current = targetNode.inputs[targetInput];
    let nextValue: unknown = [source, sourceSlot];
    if (inp.multiple) {
      const existing: LinkValue[] = isLinkArray(current) ? current : isLinkValue(current) ? [current] : [];
      if (existing.some((link) => link[0] === source && link[1] === sourceSlot)) return false;
      nextValue = [...existing, [source, sourceSlot]];
    }
    set({
      workflow: {
        ...get().workflow,
        [target]: { ...targetNode, inputs: { ...targetNode.inputs, [targetInput]: nextValue } },
      },
      dirty: true,
    });
    scheduleSave();
    return true;
  },
  disconnect: (target, targetInput, source, sourceSlot) => {
    const node = get().workflow[target];
    if (!node) return;
    const current = node.inputs[targetInput];
    const inputs = { ...node.inputs };
    if (isLinkArray(current) && source !== undefined && sourceSlot !== undefined) {
      const next = current.filter((link) => !(link[0] === source && link[1] === sourceSlot));
      if (next.length) inputs[targetInput] = next;
      else delete inputs[targetInput];
    } else {
      const def = defOf(node.class_type);
      const field = def?.inputs.find((item) => item.name === targetInput);
      if (field && field.control !== "socket" && field.default !== undefined) inputs[targetInput] = field.default;
      else delete inputs[targetInput];
    }
    set({ workflow: { ...get().workflow, [target]: { ...node, inputs } }, dirty: true });
    scheduleSave();
  },
  clearGraph: () => {
    set({ workflow: {}, ui: {}, selectedIds: [], nodeStates: {}, previews: {}, dirty: true });
    scheduleSave();
  },
  autoLayout: () => {
    const edges = deriveEdges(get().workflow);
    const incoming = new Map<string, number>();
    for (const id of Object.keys(get().workflow)) incoming.set(id, 0);
    for (const edge of edges) incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1);
    const columns: string[][] = [];
    const placed = new Set<string>();
    let frontier = Object.keys(get().workflow).filter((id) => (incoming.get(id) ?? 0) === 0);
    if (!frontier.length) frontier = Object.keys(get().workflow);
    while (frontier.length) {
      columns.push(frontier);
      frontier.forEach((id) => placed.add(id));
      const next: string[] = [];
      for (const edge of edges) {
        if (placed.has(edge.source) && !placed.has(edge.target) && !next.includes(edge.target)) next.push(edge.target);
      }
      frontier = next;
    }
    for (const id of Object.keys(get().workflow)) {
      if (!placed.has(id)) columns.push([id]);
    }
    const ui = { ...get().ui };
    columns.forEach((col, x) => {
      col.forEach((id, y) => {
        ui[id] = { ...(ui[id] ?? { pos: [0, 0] }), pos: [80 + x * 320, 80 + y * 180] };
      });
    });
    set({ ui, dirty: true });
    scheduleSave();
  },
  save: async () => {
    const state = get();
    set({ saving: true });
    try {
      if (!state.workflowId) {
        // 还没落库的画布：先建一条记录，否则后续运行永远拿不到 workflow_id
        const { id } = await api.createWorkflow({
          name: state.name,
          workflow: state.workflow,
          ui: state.ui,
        });
        set({ saving: false, dirty: false, workflowId: id });
        return;
      }
      await api.updateWorkflow(state.workflowId, state.payload());
      set({ saving: false, dirty: false });
    } catch (error) {
      set({ saving: false });
      useToastStore.getState().error("保存工作流失败", error);
    }
  },
  run: async (mode) => {
    const state = get();
    if (!useAppStore.getState().env.comfy.running) {
      useToastStore.getState().warning("ComfyUI 未运行", "请先启动后再运行工作流");
      return;
    }
    const issues = validateGraph(state.workflow);
    if (issues.length) {
      // 把出问题的节点直接选中，用户一眼能看到是哪个，不用自己在图上找
      const ids = [...new Set(issues.map((item) => item.nodeId).filter(Boolean))];
      if (ids.length) set({ selectedIds: ids });
      useToastStore.getState().warning(
        "图还没连完整",
        issues.map((item) => item.message).join("\n") + (ids.length ? "\n\n已在画布上选中出问题的节点" : ""),
      );
      return;
    }
    if (!Object.keys(state.workflow).length) {
      useToastStore.getState().warning("画布是空的", "先从左侧拖入节点，再点运行");
      return;
    }
    // 没落库的画布先自动建一条记录（旧代码在这里静默 return，点了完全没反应）
    await get().save();
    const workflowId = get().workflowId;
    if (!workflowId) {
      useToastStore.getState().error("无法提交任务", new Error("工作流记录没能创建，请检查后端连接后重试"));
      return;
    }
    const graph = get().workflow;
    try {
      const { job_id } = await api.createJob({
        workflow_id: workflowId,
        workflow: graph,
        run_mode: mode,
        selected: mode === "selected" ? state.selectedIds : undefined,
      });
      set({
        runningJobId: job_id,
        logs: [...get().logs, `已提交任务 ${job_id}`],
        logOpen: true,
        nodeStates: Object.fromEntries(Object.keys(state.workflow).map((id) => [id, "idle" as RuntimeNodeState])),
      });
      if (unsubscribeEvents) unsubscribeEvents();
      unsubscribeEvents = api.subscribeJobEvents(job_id, {
        onProgress: (event) => {
          set({
            nodeStates: { ...get().nodeStates, ...event.node_states },
            logs: [...get().logs, event.stage],
          });
          void api.getJob(job_id).then((job) => useJobsStore.getState().upsert(job)).catch(() => undefined);
        },
        onNodeDone: (event) => {
          set({
            nodeStates: { ...get().nodeStates, [event.node_id]: "done" },
            previews: {
              ...get().previews,
              [event.node_id]: {
                path: event.output.path,
                kind: event.output.kind,
                thumb: placeholderPreview(`#${event.node_id} 预览`),
              },
            },
            logs: [...get().logs, `#${event.node_id} 完成：${event.output.path}`],
          });
        },
        onFinished: (event) => {
          const nextStates = { ...get().nodeStates };
          if (event.state === "failed" && event.error?.node_id) nextStates[event.error.node_id] = "error";
          set({
            runningJobId: null,
            nodeStates: nextStates,
            logs: [...get().logs, event.state === "succeeded" ? "任务完成" : `任务结束：${event.state}`],
          });
          if (event.state === "failed") {
            useToastStore.getState().error("任务失败", event.error?.raw ?? event.error?.message ?? "未知错误");
          } else if (event.state === "succeeded") {
            useToastStore.getState().success("任务完成");
          }
          void api.getJob(job_id).then((job) => useJobsStore.getState().upsert(job)).catch(() => undefined);
        },
        onError: (error) => useToastStore.getState().error("任务事件流中断", error),
      });
    } catch (error) {
      useToastStore.getState().error("提交任务失败", error);
    }
  },
  stop: async () => {
    const jobId = get().runningJobId;
    if (!jobId) return;
    try {
      await api.cancelJob(jobId);
      set({ runningJobId: null, logs: [...get().logs, "已请求停止"] });
    } catch (error) {
      useToastStore.getState().error("停止任务失败", error);
    }
  },
}));

function scheduleSave(): void {
  if (saveTimer) window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => {
    void useCanvasStore.getState().save();
  }, 700);
}
