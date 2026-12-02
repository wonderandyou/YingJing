import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
  type Node,
  type OnConnectEnd,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { LayoutGrid, Play, Square, Trash2, ScrollText, Search, MousePointer2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from "react";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Drawer } from "@/components/Drawer";
import { Modal } from "@/components/Modal";
import { fieldLabel } from "@/lib/labels";
import { typesCompatible } from "@/nodes/compatibility";
import { NODE_CATEGORIES } from "@/nodes/definitions";
import { PropertyForm } from "@/nodes/PropertyForm";
import { YingJingNode, type CanvasNodeData } from "@/nodes/YingJingNode";
import { useAppStore } from "@/store/appStore";
import { deriveEdges, useCanvasStore } from "@/store/canvasStore";
import { useModelsStore } from "@/store/modelsStore";
import { useRegistryStore } from "@/store/registryStore";
import { useToastStore } from "@/store/toastStore";
import type { NodeDef } from "@/types";

const nodeTypes = { yingjing: YingJingNode };
type RFNode = Node<CanvasNodeData, "yingjing">;

function summarize(inputs: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const [key, value] of Object.entries(inputs)) {
    if (Array.isArray(value)) continue;
    if (value === "" || value === undefined) continue;
    parts.push(`${fieldLabel(key)}: ${String(value)}`);
  }
  return parts.slice(0, 3).join(" · ");
}

export function CanvasPage() {
  return <ReactFlowProvider><CanvasInner /></ReactFlowProvider>;
}

function CanvasInner() {
  const workflow = useCanvasStore((s) => s.workflow);
  const ui = useCanvasStore((s) => s.ui);
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const nodeStates = useCanvasStore((s) => s.nodeStates);
  const previews = useCanvasStore((s) => s.previews);
  const logOpen = useCanvasStore((s) => s.logOpen);
  const logs = useCanvasStore((s) => s.logs);
  const zoom = useCanvasStore((s) => s.zoom);
  const saving = useCanvasStore((s) => s.saving);
  const dirty = useCanvasStore((s) => s.dirty);
  const runningJobId = useCanvasStore((s) => s.runningJobId);
  const defs = useRegistryStore((s) => s.defs);
  const comfyRunning = useAppStore((s) => s.env.comfy.running);
  const models = useModelsStore((s) => s.groups).flatMap((g) => g.models);
  const { screenToFlowPosition, zoomIn, zoomOut } = useReactFlow();

  const rfNodes = useMemo<RFNode[]>(() => Object.entries(workflow).map(([id, node]) => {
    const pos = ui[id]?.pos ?? [0, 0];
    return {
      id,
      type: "yingjing" as const,
      position: { x: pos[0], y: pos[1] },
      selected: selectedIds.includes(id),
      style: { width: ui[id]?.width ?? 280 },
      data: {
        classType: node.class_type,
        title: ui[id]?.title,
        collapsed: ui[id]?.collapsed,
        state: nodeStates[id] ?? "idle",
        summary: summarize(node.inputs),
        preview: previews[id],
      },
    };
  }), [workflow, ui, selectedIds, nodeStates, previews]);

  const rfEdges = useMemo<Edge[]>(() => deriveEdges(workflow).map((edge) => ({
    ...edge,
    type: "default",
    deletable: true,
  })), [workflow]);

  const [nodes, setNodes, onNodesChange] = useNodesState(rfNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(rfEdges);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [spacePanning, setSpacePanning] = useState(false);
  const [invalidDrag, setInvalidDrag] = useState(false);
  const [preview, setPreview] = useState<{ thumb?: string; path?: string; kind?: "video" | "image" } | null>(null);
  const [missing, setMissing] = useState<{ title: string; models: string[] } | null>(null);
  const [addMenu, setAddMenu] = useState<{ x: number; y: number; flow: { x: number; y: number } } | null>(null);

  useEffect(() => {
    // 只同步内容与选中态，保留 React Flow 当前的位置，避免拖动中被旧位置覆盖
    setNodes((current) => rfNodes.map((next) => {
      const prev = current.find((item) => item.id === next.id);
      if (!prev) return next;
      return { ...next, position: prev.position, dragging: prev.dragging };
    }));
    setEdges(rfEdges);
  }, [rfNodes, rfEdges, setNodes, setEdges]);

  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.code === "Space") setSpacePanning(true); };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") setSpacePanning(false); };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => { window.removeEventListener("keydown", down); window.removeEventListener("keyup", up); };
  }, []);

  useEffect(() => {
    const onPreview = (event: Event) => setPreview((event as CustomEvent).detail);
    window.addEventListener("yingjing:preview-media", onPreview);
    return () => window.removeEventListener("yingjing:preview-media", onPreview);
  }, []);

  const selectedId = selectedIds[0];
  const selectedNode = selectedId ? workflow[selectedId] : undefined;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return defs;
    return defs.filter((d) => `${d.title} ${d.class_type}`.toLowerCase().includes(q));
  }, [defs, query]);

  const isValidConnection = useCallback((connection: Connection | Edge) => {
    const source = workflow[connection.source ?? ""];
    const target = workflow[connection.target ?? ""];
    if (!source || !target) return false;
    const sDef = defs.find((d) => d.class_type === source.class_type);
    const tDef = defs.find((d) => d.class_type === target.class_type);
    const slot = Number(connection.sourceHandle ?? 0);
    const out = sDef?.outputs[slot];
    const inp = tDef?.inputs.find((item) => item.name === connection.targetHandle);
    if (!out || !inp) return false;
    return typesCompatible(out.type, inp.type, inp.name);
  }, [workflow, defs]);

  const onConnect = useCallback((connection: Connection) => {
    if (!connection.source || !connection.target || connection.targetHandle == null) return;
    const slot = Number(connection.sourceHandle ?? 0);
    if (!isValidConnection(connection)) {
      useToastStore.getState().warning("类型不匹配", "这条连线不能落下，已回弹");
      return;
    }
    useCanvasStore.getState().connect(connection.source, slot, connection.target, connection.targetHandle);
  }, [isValidConnection]);

  const onConnectEnd: OnConnectEnd = useCallback(() => {
    if (invalidDrag) {
      useToastStore.getState().warning("类型不匹配", "端口类型不相容，连线已回弹");
      setInvalidDrag(false);
    }
  }, [invalidDrag]);

  const onDrop = useCallback((event: DragEvent) => {
    event.preventDefault();
    const type = event.dataTransfer.getData("application/yingjing-node");
    if (!type) return;
    const position = screenToFlowPosition({ x: event.clientX, y: event.clientY });
    useCanvasStore.getState().addNode(type, position);
  }, [screenToFlowPosition]);

  const preflightAndRun = (mode: "all" | "selected") => {
    const keys = mode === "selected" ? selectedIds : Object.keys(workflow);
    for (const id of keys) {
      const node = workflow[id];
      if (!node) continue;
      if (node.class_type === "MiniMaxH3ImageToVideo" || node.class_type === "ImageUpscaleWithModel") {
        // 模型 id 匹配要宽容：后端用下划线（h3_main），历史配置里出现过连字符（h3-main），
        // 统一去掉分隔符再比，避免「明明装了模型却提示缺模型」。
        const norm = (s: string) => s.replace(/[-_\s]/g, "").toLowerCase();
        const findModel = (mid: string) => models.find((m) => norm(m.id) === norm(mid));
        const needed = node.class_type === "MiniMaxH3ImageToVideo"
          ? ["h3_main", "h3_textenc", "h3_vae_video"]
          : ["esrgan_x2", "esrgan_x4", "esrgan_anime"];
        const mustAll = node.class_type === "MiniMaxH3ImageToVideo";
        const missingIds = needed.filter((mid) => !findModel(mid)?.installed);
        const ok = mustAll ? missingIds.length === 0 : missingIds.length < needed.length;
        if (!ok) {
          const def = defs.find((d) => d.class_type === node.class_type);
          setMissing({ title: def?.title ?? node.class_type, models: missingIds });
          return;
        }
      }
    }
    void useCanvasStore.getState().run(mode);
  };

  return (
    <div className="anim-page relative flex h-full min-h-0 flex-col">
      <div className="flex min-h-0 flex-1 overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--bg-canvas)]">
        <aside className="flex w-[220px] shrink-0 flex-col border-r border-[var(--line)] bg-[var(--bg-1)]">
          <div className="shrink-0 p-3 pb-2">
            <div className="relative">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--fg-muted)]" />
              <input className="input" style={{ paddingLeft: 36 }} placeholder="搜索节点" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            <p className="mt-2 text-[11px] leading-4 text-[var(--fg-muted)]">拖到画布，或双击画布空白处添加</p>
          </div>
          <div className="min-h-0 flex-1 overflow-auto scroll-thin px-3 pb-6">
          {NODE_CATEGORIES.map((cat) => {
            const list = filtered.filter((d) => d.category === cat.id);
            if (!list.length) return null;
            return (
              <div key={cat.id} className="mb-3">
                <button className="flex w-full items-center justify-between px-1 py-1 text-xs text-[var(--fg-muted)]" onClick={() => setCollapsed((c) => ({ ...c, [cat.id]: !c[cat.id] }))}>
                  {cat.label}
                  <span>{collapsed[cat.id] ? "+" : "–"}</span>
                </button>
                {collapsed[cat.id] ? null : (
                  <div className="space-y-0.5">
                    {list.map((def: NodeDef) => (
                      <div
                        key={def.class_type}
                        draggable
                        onDragStart={(e) => { e.dataTransfer.setData("application/yingjing-node", def.class_type); e.dataTransfer.effectAllowed = "move"; }}
                        className="cursor-grab rounded-md px-2 py-1.5 text-sm hover:bg-[var(--bg-2)]"
                      >
                        <div className="truncate">{def.title}</div>
                        {def.dynamic ? <div className="text-[10px] text-[var(--fg-muted)]">动态 · {def.class_type}</div> : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          </div>
        </aside>

        <div className="flex min-w-0 min-h-0 flex-1 flex-col">
        <div className="xy-flow-wrap relative min-h-0 flex-1" onDrop={onDrop} onDragOver={(e) => e.preventDefault()} onClick={() => setMenu(null)}
          onDoubleClick={(e: ReactMouseEvent) => {
            const el = e.target as HTMLElement;
            if (!el.classList.contains("react-flow__pane")) return;
            e.preventDefault();
            setAddMenu({
              x: e.clientX,
              y: e.clientY,
              flow: screenToFlowPosition({ x: e.clientX, y: e.clientY }),
            });
          }}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={(changes) => {
              onNodesChange(changes);
              for (const change of changes) {
                if (change.type === "position" && change.position && !change.dragging) {
                  useCanvasStore.getState().moveNode(change.id, change.position);
                }
                if (change.type === "remove") useCanvasStore.getState().removeNodes([change.id]);
                if (change.type === "dimensions" && change.dimensions) {
                  // 只在宽度真的变化时写回，避免 dimensions→store→重渲染 的循环
                  const prev = ui[change.id]?.width ?? 280;
                  if (Math.abs(prev - change.dimensions.width) > 1) {
                    useCanvasStore.getState().resizeNode(change.id, change.dimensions.width);
                  }
                }
              }
            }}
            onEdgesChange={(changes) => {
              onEdgesChange(changes);
              for (const change of changes) {
                if (change.type === "remove") {
                  const edge = edges.find((item) => item.id === change.id);
                  if (edge) useCanvasStore.getState().disconnect(edge.target, edge.targetHandle ?? "", edge.source, Number(edge.sourceHandle ?? 0));
                }
              }
            }}
            onConnect={onConnect}
            onConnectEnd={onConnectEnd}
            isValidConnection={(c) => {
              const ok = isValidConnection(c);
              setInvalidDrag(!ok);
              return ok;
            }}
            onNodeDragStop={(_e, node: Node) => useCanvasStore.getState().moveNode(node.id, node.position)}
            onSelectionChange={({ nodes: selected }) => useCanvasStore.getState().setSelected(selected.map((n) => n.id))}
            onNodeContextMenu={(event: ReactMouseEvent, node) => { event.preventDefault(); setMenu({ x: event.clientX, y: event.clientY, id: node.id }); }}
            onEdgeDoubleClick={(_e, edge) => useCanvasStore.getState().disconnect(edge.target, edge.targetHandle ?? "", edge.source, Number(edge.sourceHandle ?? 0))}
            onMoveEnd={(_, viewport) => useCanvasStore.getState().setZoom(viewport.zoom)}
            nodeTypes={nodeTypes}
            fitView
            selectionOnDrag={!spacePanning}
            panOnDrag={spacePanning ? true : [1, 2]}
            zoomOnScroll
            zoomOnDoubleClick={false}
            multiSelectionKeyCode="Shift"
            deleteKeyCode={["Backspace", "Delete"]}
            proOptions={{ hideAttribution: true }}
            connectionLineStyle={invalidDrag ? { stroke: "var(--danger)", strokeWidth: 2 } : { stroke: "var(--accent)", strokeWidth: 2 }}
          >
            <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="#d0d5dd" />
            <MiniMap pannable zoomable maskColor="rgba(244,245,247,0.7)" bgColor="#ffffff" nodeColor="#d0d5dd" nodeStrokeColor="#2155d4" />
            <Controls showInteractive={false} />
            {menu ? (
            <div className="card no-drag absolute z-20 w-36 p-1 text-sm" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
              <MenuItem onClick={() => { useCanvasStore.getState().duplicateNodes([menu.id]); setMenu(null); }}>复制</MenuItem>
              <MenuItem onClick={() => { useCanvasStore.getState().toggleCollapsed(menu.id); setMenu(null); }}>折叠 / 展开</MenuItem>
              <MenuItem onClick={() => { useCanvasStore.getState().removeNodes([menu.id]); setMenu(null); }}>删除</MenuItem>
            </div>
            ) : null}
          </ReactFlow>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-[var(--line)] bg-[var(--bg-1)] px-3 py-2">
        <Button variant="primary" disabled={!comfyRunning} onClick={() => preflightAndRun("all")}><Play size={14} /> 运行全部</Button>
        <Button disabled={!comfyRunning || !selectedIds.length} onClick={() => preflightAndRun("selected")}><Play size={14} /> 运行选中</Button>
        <Button disabled={!runningJobId} onClick={() => void useCanvasStore.getState().stop()}><Square size={14} /> 停止</Button>
        <Button onClick={() => useCanvasStore.getState().autoLayout()}><LayoutGrid size={14} /> 自动布局</Button>
        <Button onClick={() => setConfirmClear(true)}><Trash2 size={14} /> 清空</Button>
        <Button onClick={() => useCanvasStore.getState().setLogOpen(!logOpen)}><ScrollText size={14} /> 执行日志</Button>
        <div className="ml-auto flex items-center gap-2 text-sm text-[var(--fg-muted)]">
          <button onClick={() => void zoomOut()} className="win-btn h-8 w-8" title="缩小">-</button>
          <span className="mono w-14 text-center">{Math.round(zoom * 100)}%</span>
          <button onClick={() => void zoomIn()} className="win-btn h-8 w-8" title="放大">+</button>
          {saving ? <span>保存中…</span> : dirty ? <span>未保存</span> : <span>已保存</span>}
        </div>
        </div>
        </div>

        <aside className="flex w-[300px] shrink-0 flex-col overflow-auto border-l border-[var(--line)] bg-[var(--bg-1)] scroll-thin">
          {selectedNode && selectedId ? (
            <div className="p-4">
            <PropertyForm nodeId={selectedId} node={selectedNode} title={ui[selectedId]?.title} onChange={(key, value) => useCanvasStore.getState().updateInput(selectedId, key, value)} />
            </div>
          ) : (
            <EmptyState
              compact
              icon={<MousePointer2 size={28} strokeWidth={1.5} />}
              title="未选中节点"
              description="从左侧拖入节点，或在画布上点选节点。"
            />
          )}
        </aside>
      </div>

      <Drawer open={logOpen} title="执行日志" onClose={() => useCanvasStore.getState().setLogOpen(false)}>
        <pre className="mono whitespace-pre-wrap text-xs leading-6">{logs.length ? logs.join("\n") : "暂无日志"}</pre>
      </Drawer>

      {addMenu ? (
        <div
          className="fixed z-50 w-56 overflow-hidden rounded-lg border border-[var(--line)] bg-[var(--bg-1)] shadow-lg"
          style={{
            left: Math.max(8, Math.min(addMenu.x, window.innerWidth - 240)),
            top: Math.max(8, Math.min(addMenu.y, window.innerHeight - 340)),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="border-b border-[var(--line)] px-3 py-2 text-xs text-[var(--fg-muted)]">在画布添加节点</div>
          <div className="scroll-thin max-h-72 overflow-auto p-1">
            {filtered.length ? filtered.map((def) => (
              <button
                key={def.class_type}
                className="block w-full rounded px-2 py-1.5 text-left text-sm hover:bg-[var(--bg-2)]"
                onClick={() => {
                  useCanvasStore.getState().addNode(def.class_type, addMenu.flow);
                  setAddMenu(null);
                }}
              >
                {def.title}
              </button>
            )) : <div className="px-2 py-3 text-sm text-[var(--fg-muted)]">没有匹配的节点</div>}
          </div>
        </div>
      ) : null}

      <ConfirmDialog open={confirmClear} title="清空画布？" message="将移除当前工作流中的所有节点和连线。" danger confirmText="清空" onCancel={() => setConfirmClear(false)} onConfirm={() => { useCanvasStore.getState().clearGraph(); setConfirmClear(false); }} />
      <Modal open={Boolean(missing)} title="缺少模型" onClose={() => setMissing(null)} footer={<><Button onClick={() => setMissing(null)}>取消</Button><Button variant="primary" onClick={() => { setMissing(null); useAppStore.getState().setPage("models"); }}>去下载</Button></>}>
        <p>节点「{missing?.title}」需要模型：{missing?.models.join("、")}，去下载？</p>
      </Modal>
      <Modal open={Boolean(preview)} title="预览" onClose={() => setPreview(null)}>
        {preview?.thumb ? <img src={preview.thumb} alt="预览" className="max-h-80 w-full rounded-lg object-contain" /> : null}
        {preview?.path ? <p className="mono mt-2 text-xs text-[var(--fg-muted)]">{preview.path}</p> : null}
      </Modal>
    </div>
  );
}


function MenuItem({ children, onClick }: { children: string; onClick: () => void }) {
  return <button className="block w-full rounded-md px-3 py-1.5 text-left hover:bg-[var(--bg-2)]" onClick={onClick}>{children}</button>;
}
