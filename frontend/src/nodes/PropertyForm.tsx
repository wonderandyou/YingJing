import { useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { getCapability, uploadAsset } from "@/api";
import { isLinkValue } from "@/nodes/compatibility";
import { RESOLUTION_PRESETS } from "@/nodes/definitions";
import { fieldLabel } from "@/lib/labels";
import { useAssetsStore } from "@/store/assetsStore";
import { useRegistryStore } from "@/store/registryStore";
import { useToastStore } from "@/store/toastStore";
import type { Capability, NodeInputDef, WorkflowNode } from "@/types";

// 能力探测结果缓存：整个会话只请求一次
let capabilityCache: Capability | null = null;

export function PropertyForm({
  nodeId,
  node,
  title,
  onChange,
}: {
  nodeId: string;
  node: WorkflowNode;
  title?: string;
  onChange: (key: string, value: unknown) => void;
}) {
  const def = useRegistryStore((s) => s.getDef(node.class_type));
  const assets = useAssetsStore((s) => s.items);
  const [cap, setCap] = useState<Capability | null>(capabilityCache);

  useEffect(() => {
    if (capabilityCache) return;
    let alive = true;
    getCapability()
      .then((value) => {
        capabilityCache = value;
        if (alive) setCap(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!def) return <div className="text-sm text-[var(--fg-muted)]">未知节点类型 {node.class_type}</div>;
  const widgets = def.inputs.filter((item) => item.control !== "socket");
  const width = Number(node.inputs.width ?? 0);
  const height = Number(node.inputs.height ?? 0);
  const length = Number(node.inputs.length ?? 0);
  const linkable = new Set(
    def.inputs.filter((item) => item.control === "socket" || item.name === "prompt" || item.name === "text").map((item) => item.name),
  );

  return (
    <div className="space-y-4">
      <div>
        <div className="text-[15px] font-medium leading-tight">{title || def.title}</div>
        <div className="mono mt-0.5 text-xs text-[var(--fg-muted)]">#{nodeId} · {def.class_type}</div>
      </div>

      {def.class_type === "MiniMaxH3ImageToVideo" ? (
        <div className="space-y-2">
          {cap ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--line)] bg-[var(--bg-2)] px-3 py-2 text-xs">
              <span className="text-[var(--fg-muted)]">
                按你的机器（{cap.tier.name}）推荐 {cap.tier.width}×{cap.tier.height} · {cap.tier.frames} 帧
              </span>
              <button
                className="btn btn-ghost h-7 shrink-0 px-2 text-xs"
                onClick={() => {
                  onChange("width", cap.tier.width);
                  onChange("height", cap.tier.height);
                  onChange("length", cap.tier.frames);
                }}
              >
                应用
              </button>
            </div>
          ) : null}
          <div className="field-label">常用分辨率</div>
          <div className="grid grid-cols-2 gap-1.5">
            {RESOLUTION_PRESETS.map((preset) => (
              <button
                key={preset.label}
                className={`btn btn-ghost h-8 px-2 text-xs ${width === preset.width && height === preset.height ? "border-[var(--accent)] text-[var(--accent)]" : ""}`}
                onClick={() => {
                  onChange("width", preset.width);
                  onChange("height", preset.height);
                }}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="text-xs leading-relaxed text-[var(--fg-muted)]">预估时长：{(length / 24).toFixed(2)} 秒（{length} 帧 / 24fps）</div>
          {length > 362 ? (
            <div className="rounded-lg px-3 py-2 text-xs" style={{ background: "var(--warn-soft)", color: "var(--warn)" }}>
              超出模型训练范围，效果可能不稳定
            </div>
          ) : null}
        </div>
      ) : null}

      {widgets.length === 0 ? <div className="text-sm leading-relaxed text-[var(--fg-muted)]">这个节点没有可调参数，请在左侧端口连线。</div> : null}

      {widgets.map((field) => {
        const linked = isLinkValue(node.inputs[field.name]);
        return (
          <Field
            key={field.name}
            field={field}
            value={node.inputs[field.name]}
            linked={linked}
            linkable={linkable.has(field.name)}
            assets={assets}
            onChange={(value) => onChange(field.name, value)}
          />
        );
      })}
    </div>
  );
}

function FieldLabel({ name, linkable }: { name: string; linkable?: boolean }) {
  return (
    <span className="field-label">
      {fieldLabel(name)}
      {linkable ? <span className="ml-2 font-normal text-[11px] text-[var(--fg-muted)]">可连线</span> : null}
    </span>
  );
}

function Field({
  field,
  value,
  linked,
  linkable,
  onChange,
  assets,
}: {
  field: NodeInputDef;
  value: unknown;
  linked: boolean;
  linkable: boolean;
  onChange: (value: unknown) => void;
  assets: { id: string; path: string; name?: string; kind: string }[];
}) {
  // hooks 必须无条件调用（下面有 early return），这里统一放在最前面
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  if (linked) {
    return (
      <label>
        <FieldLabel name={field.name} linkable={linkable} />
        <div className="rounded-lg bg-[var(--bg-2)] px-3 py-2 text-sm text-[var(--fg-muted)]">已由连线提供</div>
      </label>
    );
  }
  if (field.control === "text") {
    return (
      <label>
        <FieldLabel name={field.name} linkable={linkable} />
        <textarea rows={4} className="input" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />
        {field.hint && field.hint !== "也可连接文本节点" ? <div className="mt-1.5 text-xs leading-relaxed text-[var(--fg-muted)]">{field.hint}</div> : null}
      </label>
    );
  }
  if (field.control === "number") {
    return (
      <label>
        <FieldLabel name={field.name} />
        <input className="input mono" type="number" min={field.min} max={field.max} step={field.step ?? 1} value={value === undefined || value === null ? "" : String(value)} onChange={(e) => onChange(Number(e.target.value))} />
        {field.hint ? <div className="mt-1.5 text-xs leading-relaxed text-[var(--fg-muted)]">{field.hint}</div> : null}
      </label>
    );
  }
  if (field.control === "boolean") {
    return (
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
        {fieldLabel(field.name)}
      </label>
    );
  }
  if (field.control === "file") {
    // 选完文件就上传到后端素材库，拿到真路径再填进节点。
    // 之前这里只有下拉和手填路径，用户根本不知道能传东西。
    const handlePick = async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      if (!file) return;
      setUploading(true);
      try {
        const asset = await uploadAsset(file);
        onChange(asset.path);
        useToastStore.getState().success("已上传", asset.name ?? asset.path);
        void useAssetsStore.getState().load?.();
      } catch (error) {
        useToastStore.getState().error("上传失败", error);
      } finally {
        setUploading(false);
      }
    };
    const current = String(value ?? "");
    return (
      <label>
        <FieldLabel name={field.name} />
        <select className="input" value={current} onChange={(e) => onChange(e.target.value)}>
          <option value="">请选择素材或填写路径</option>
          {assets.map((asset) => (
            <option key={asset.id} value={asset.path}>{asset.name ?? asset.path}</option>
          ))}
        </select>
        <div className="mt-2 flex gap-2">
          <input ref={fileRef} type="file" className="hidden" onChange={handlePick} />
          <button
            type="button"
            className="btn flex-1 h-9"
            disabled={uploading}
            onClick={() => fileRef.current?.click()}
          >
            <Upload size={14} /> {uploading ? "上传中…" : "上传文件"}
          </button>
        </div>
        <input className="input mt-2 mono" placeholder="或输入本地路径" value={current} onChange={(e) => onChange(e.target.value)} />
        {current ? <div className="mt-1.5 truncate text-xs text-[var(--fg-muted)]" title={current}>当前：{current}</div> : null}
      </label>
    );
  }
  if (field.control === "select") {
    return (
      <label>
        <FieldLabel name={field.name} />
        <select className="input" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          <option value="">请选择</option>
          {(field.options ?? []).map((opt) => (
            <option key={opt} value={opt}>{opt}</option>
          ))}
        </select>
        {field.hint ? <div className="mt-1.5 text-xs leading-relaxed text-[var(--fg-muted)]">{field.hint}</div> : null}
      </label>
    );
  }
  return null;
}
