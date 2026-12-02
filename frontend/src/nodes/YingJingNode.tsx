import { Handle, Position, NodeResizer, type NodeProps } from "@xyflow/react";
import { fieldLabel, typeLabel } from "@/lib/labels";
import { TYPE_COLORS } from "@/nodes/compatibility";
import { useRegistryStore } from "@/store/registryStore";
import type { NodeInputDef, NodeOutputDef, RuntimeNodeState } from "@/types";

export type CanvasNodeData = {
  classType: string;
  title?: string;
  collapsed?: boolean;
  state?: RuntimeNodeState;
  summary?: string;
  preview?: { thumb?: string; path?: string; kind?: "video" | "image" };
};

export function YingJingNode({ data, selected }: NodeProps) {
  const node = data as unknown as CanvasNodeData;
  const def = useRegistryStore.getState().getDef(node.classType);
  if (!def) return <div className="node-shell rounded-lg p-3">未知节点 {node.classType}</div>;
  const state = node.state ?? "idle";
  const tone = state === "running" ? "#2155d4" : state === "done" ? "#1a7f4f" : state === "error" ? "#c0363a" : "#98a2b3";
  const inPorts = def.inputs.filter((item) => item.control === "socket" || item.name === "prompt" || item.name === "text");
  const accent = def.accent ?? "#2155d4";
  const rows = Math.max(inPorts.length, def.outputs.length, 1);

  return (
    <div className={`node-shell rounded-lg ${selected ? "ring-2 ring-[var(--accent)]" : ""}`} style={{ animation: "fade-up 200ms cubic-bezier(0.22,1,0.36,1) both" }}>
      <NodeResizer isVisible={selected} minWidth={240} maxWidth={420} handleStyle={{ width: 8, height: 8 }} lineStyle={{ borderColor: "var(--accent)" }} />
      <div className="flex items-center gap-2 border-b border-[var(--line)] px-3 py-2">
        <span className="h-3 w-1.5 shrink-0 rounded-sm" style={{ background: accent }} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium leading-tight">{node.title || def.title}</div>
          <div className="truncate text-[11px] text-[var(--fg-muted)]">{def.class_type}</div>
        </div>
        <span className={`h-2 w-2 shrink-0 rounded-sm ${state === "running" ? "running-dot" : ""}`} style={{ background: tone }} title={state} />
      </div>
      {node.collapsed ? null : (
        <div className="px-2.5 py-2">
          {node.summary ? <div className="mb-2 line-clamp-2 px-0.5 text-[12px] leading-snug text-[var(--fg-muted)]">{node.summary}</div> : null}
          {node.preview?.thumb ? (
            <button className="mb-2 overflow-hidden rounded-md border border-[var(--line)]" onClick={() => window.dispatchEvent(new CustomEvent("yingjing:preview-media", { detail: node.preview }))}>
              <img src={node.preview.thumb} alt="预览" className="h-24 w-full object-cover" draggable={false} />
            </button>
          ) : null}
          <div className="flex flex-col gap-1">
            {Array.from({ length: rows }, (_, index) => (
              <div key={index} className="grid grid-cols-2 items-center gap-2">
                {inPorts[index] ? <PortLabel port={inPorts[index]} side="in" /> : <span />}
                {def.outputs[index] ? <PortLabel port={def.outputs[index]} side="out" slot={index} /> : <span />}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function PortLabel({
  port,
  side,
  slot = 0,
}: {
  port: NodeInputDef | NodeOutputDef;
  side: "in" | "out";
  slot?: number;
}) {
  const color = TYPE_COLORS[port.type] ?? "#98a2b3";
  const isOut = side === "out";
  const tip = `${fieldLabel(port.name)} · ${typeLabel(port.type)}`;
  return (
    <div className={`node-port ${isOut ? "out" : "in"}`} title={tip}>
      <span className="node-port-name">{fieldLabel(port.name)}</span>
      <Handle
        id={isOut ? String(slot) : port.name}
        type={isOut ? "source" : "target"}
        position={isOut ? Position.Right : Position.Left}
        className="node-handle"
        style={{ width: 10, height: 10, background: color, border: "2px solid #fff" }}
        title={tip}
      />
    </div>
  );
}
