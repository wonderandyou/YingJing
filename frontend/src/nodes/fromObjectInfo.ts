import { getStaticDef, STATIC_NODE_DEFS as staticCache } from "@/nodes/definitions";
import type { ComfyObjectInfo, NodeCategory, NodeDef, NodeInputDef, ObjectInfo } from "@/types";

const CATEGORY_MAP: Array<{ match: RegExp; category: NodeCategory }> = [
  { match: /load|input|loader/i, category: "input" },
  { match: /sampl|schedul|guid|noise|generat|diffusion|h3|i2v/i, category: "generate" },
  { match: /save|export|output|preview/i, category: "output" },
];

function mapCategory(raw?: string, classType?: string): NodeCategory {
  const text = `${raw ?? ""} ${classType ?? ""}`;
  for (const item of CATEGORY_MAP) {
    if (item.match.test(text)) return item.category;
  }
  return "process";
}

function parseSpec(name: string, spec: unknown, required: boolean): NodeInputDef {
  const fallback: NodeInputDef = { name, type: "STRING", required, control: "text" };
  if (!Array.isArray(spec) || spec.length === 0) return fallback;
  const first = spec[0];
  const meta = (spec[1] && typeof spec[1] === "object" ? spec[1] : {}) as Record<string, unknown>;

  if (Array.isArray(first)) {
    const options = first.map((item) => String(item));
    return {
      name,
      type: "STRING",
      required,
      control: "select",
      options,
      default: meta.default ?? options[0],
    };
  }

  const type = String(first);
  if (type === "INT" || type === "FLOAT") {
    return {
      name,
      type,
      required,
      control: "number",
      default: meta.default as number | undefined,
      min: meta.min as number | undefined,
      max: meta.max as number | undefined,
      step: meta.step as number | undefined,
    };
  }
  if (type === "BOOLEAN") {
    return { name, type, required, control: "boolean", default: Boolean(meta.default) };
  }
  if (type === "STRING") {
    return { name, type, required, control: "text", default: (meta.default as string) ?? "", hint: meta.multiline ? "多行" : undefined };
  }
  const widgetTypes = new Set(["INT", "FLOAT", "BOOLEAN", "STRING"]);
  if (!widgetTypes.has(type)) {
    return { name, type, required, control: "socket" };
  }
  return fallback;
}

export function objectInfoToDef(classType: string, info: ComfyObjectInfo): NodeDef {
  const required = info.input?.required ?? {};
  const optional = info.input?.optional ?? {};
  const inputs: NodeInputDef[] = [
    ...Object.entries(required).map(([name, spec]) => parseSpec(name, spec, true)),
    ...Object.entries(optional).map(([name, spec]) => parseSpec(name, spec, false)),
  ];
  const outputs = (info.output ?? []).map((type, index) => ({
    type,
    name: info.output_name?.[index] ?? type,
  }));
  return {
    class_type: classType,
    title: ({ PreviewImage: "预览图像" } as Record<string, string>)[classType] ?? (info.display_name || info.name || classType),
    category: mapCategory(info.category, classType),
    inputs,
    outputs,
    dynamic: true,
  };
}

export function mergeNodeRegistry(objectInfo?: ObjectInfo | null): NodeDef[] {
  const staticList = staticCache;
  const byType = new Map(staticList.map((item) => [item.class_type, item]));
  if (objectInfo) {
    for (const [classType, info] of Object.entries(objectInfo)) {
      const generated = objectInfoToDef(classType, info);
      const existing = byType.get(classType);
      if (existing && !existing.dynamic) {
        const merged: NodeDef = {
          ...existing,
          inputs: existing.inputs.map((input) => {
            const incoming = generated.inputs.find((item) => item.name === input.name);
            if (incoming?.options?.length && !input.options?.length) {
              return { ...input, options: incoming.options };
            }
            return input;
          }),
        };
        byType.set(classType, merged);
      } else if (!existing) {
        byType.set(classType, generated);
      }
    }
  }
  return [...byType.values()];
}


export function getDefFromRegistry(registry: NodeDef[], classType: string): NodeDef | undefined {
  return registry.find((item) => item.class_type === classType) ?? getStaticDef(classType);
}
