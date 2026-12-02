import type { NodeCategory, NodeDef, NodeInputDef } from "@/types";

const num = (
  name: string,
  opts: Partial<NodeInputDef> & { default: number; required?: boolean },
): NodeInputDef => ({
  name,
  type: Number.isInteger(opts.default) ? "INT" : "FLOAT",
  required: opts.required ?? false,
  control: "number",
  ...opts,
});

const text = (name: string, opts: Partial<NodeInputDef> = {}): NodeInputDef => ({
  name,
  type: "STRING",
  required: opts.required ?? false,
  control: "text",
  default: "",
  ...opts,
});

const select = (name: string, options: string[], opts: Partial<NodeInputDef> = {}): NodeInputDef => ({
  name,
  type: "STRING",
  required: opts.required ?? false,
  control: "select",
  options,
  default: opts.default ?? options[0],
  ...opts,
});

const flag = (name: string, def = false): NodeInputDef => ({
  name,
  type: "BOOLEAN",
  required: false,
  control: "boolean",
  default: def,
});

const file = (name: string, hint?: string): NodeInputDef => ({
  name,
  type: "STRING",
  required: true,
  control: "file",
  hint,
});

const sock = (name: string, type: string, required = true, extra: Partial<NodeInputDef> = {}): NodeInputDef => ({
  name,
  type,
  required,
  control: "socket",
  ...extra,
});

export const STATIC_NODE_DEFS: NodeDef[] = [
  {
    class_type: "YJ_ImageInput",
    title: "图片输入",
    category: "input",
    accent: "#0f9d8e",
    inputs: [file("path", "从素材库选择或指定本地路径")],
    outputs: [{ type: "IMAGE", name: "IMAGE" }],
  },
  {
    class_type: "YJ_VideoInput",
    title: "视频输入",
    category: "input",
    accent: "#7c3aed",
    inputs: [file("path", "从素材库选择或指定本地路径")],
    outputs: [{ type: "VIDEO", name: "VIDEO" }],
  },
  {
    class_type: "YJ_TextInput",
    title: "文本提示词",
    category: "input",
    accent: "#b45309",
    inputs: [text("text", { hint: "正向提示词" }), text("negative", { hint: "负向提示词" })],
    outputs: [{ type: "STRING", name: "STRING" }],
  },
  {
    class_type: "LoadImage",
    title: "加载图片",
    category: "input",
    accent: "#0f9d8e",
    inputs: [select("image", [], { required: true, hint: "ComfyUI input 目录中的图片" })],
    outputs: [
      { type: "IMAGE", name: "IMAGE" },
      { type: "MASK", name: "MASK" },
    ],
  },
  {
    class_type: "LoadVideo",
    title: "加载视频",
    category: "input",
    accent: "#7c3aed",
    inputs: [file("file")],
    outputs: [{ type: "VIDEO", name: "VIDEO" }],
  },
  {
    class_type: "UNETLoader",
    title: "UNET 加载器",
    category: "input",
    accent: "#2155d4",
    inputs: [
      select("unet_name", [], { required: true }),
      select("weight_dtype", ["default", "fp8_e4m3fn", "fp8_e5m2", "fp16", "bf16"], { default: "default" }),
    ],
    outputs: [{ type: "MODEL", name: "MODEL" }],
  },
  {
    class_type: "CLIPLoader",
    title: "CLIP 加载器",
    category: "input",
    accent: "#15803d",
    inputs: [
      select("clip_name", [], { required: true }),
      select("type", ["stable_diffusion", "stable_cascade", "sd3", "stable_audio", "mochi", "ltxv", "pixart", "hunyuan", "flux"], { default: "stable_diffusion" }),
      select("device", ["default", "cpu"], { default: "default" }),
    ],
    outputs: [{ type: "CLIP", name: "CLIP" }],
  },
  {
    class_type: "VAELoader",
    title: "VAE 加载器",
    category: "input",
    accent: "#be185d",
    inputs: [select("vae_name", [], { required: true })],
    outputs: [{ type: "VAE", name: "VAE" }],
  },
  {
    class_type: "LoraLoaderModelOnly",
    title: "LoRA 加载器",
    category: "process",
    accent: "#2155d4",
    inputs: [
      sock("model", "MODEL", true),
      select("lora_name", [], { required: true }),
      num("strength_model", { default: 1, min: -100, max: 100, step: 0.01 }),
    ],
    outputs: [{ type: "MODEL", name: "MODEL" }],
  },
  {
    class_type: "UpscaleModelLoader",
    title: "超分模型加载器",
    category: "input",
    accent: "#0f766e",
    inputs: [select("model_name", [], { required: true })],
    outputs: [{ type: "UPSCALE_MODEL", name: "UPSCALE_MODEL" }],
  },
  {
    class_type: "FrameInterpolationModelLoader",
    title: "补帧模型载入",
    category: "input",
    accent: "#0369a1",
    inputs: [select("model_name", [], { required: true, hint: "当前无可用官方权重，建议改用 YJ_InterpolateFast" })],
    outputs: [{ type: "INTERP_MODEL", name: "INTERP_MODEL" }],
  },
  {
    class_type: "MiniMaxH3ImageToVideo",
    title: "MiniMax-H3 图生视频",
    category: "generate",
    accent: "#2155d4",
    inputs: [
      text("prompt"),
      num("width", { default: 832, min: 32, max: 16384, step: 32 }),
      num("height", { default: 832, min: 32, max: 16384, step: 32 }),
      num("length", { default: 124, min: 5, max: 3600, step: 17, hint: "24fps，124 帧约 5 秒，训练范围 124~362" }),
      sock("clip", "CLIP", false),
      sock("vae", "VAE", false),
      sock("first_frame", "IMAGE", false),
      sock("last_frame", "IMAGE", false),
    ],
    outputs: [{ type: "VIDEO", name: "VIDEO" }],
  },
  {
    class_type: "KSamplerSelect",
    title: "K 采样器",
    category: "generate",
    accent: "#334155",
    inputs: [select("sampler_name", ["euler", "euler_ancestral", "heun", "dpm_2", "dpmpp_2m", "res_multistep", "uni_pc"], { default: "res_multistep", required: true })],
    outputs: [{ type: "SAMPLER", name: "SAMPLER" }],
  },
  {
    class_type: "BasicScheduler",
    title: "基础调度器",
    category: "generate",
    accent: "#334155",
    inputs: [
      sock("model", "MODEL", true),
      select("scheduler", ["simple", "normal", "karras", "exponential", "sgm_uniform", "beta"], { default: "simple" }),
      num("steps", { default: 4, min: 1, max: 10000, step: 1 }),
      num("denoise", { default: 1, min: 0, max: 1, step: 0.01 }),
    ],
    outputs: [{ type: "SIGMAS", name: "SIGMAS" }],
  },
  {
    class_type: "RandomNoise",
    title: "随机噪声",
    category: "generate",
    accent: "#64748b",
    inputs: [num("noise_seed", { default: 0, min: 0, max: 2_147_483_647, step: 1 })],
    outputs: [{ type: "NOISE", name: "NOISE" }],
  },
  {
    class_type: "BasicGuider",
    title: "基础引导器",
    category: "generate",
    accent: "#1d4ed8",
    inputs: [sock("model", "MODEL", true), sock("conditioning", "CONDITIONING", true)],
    outputs: [{ type: "GUIDER", name: "GUIDER" }],
  },
  {
    class_type: "SamplerCustomAdvanced",
    title: "高级自定义采样",
    category: "generate",
    accent: "#2155d4",
    inputs: [
      sock("noise", "NOISE", true),
      sock("guider", "GUIDER", true),
      sock("sampler", "SAMPLER", true),
      sock("sigmas", "SIGMAS", true),
      sock("latent_image", "LATENT", true),
    ],
    outputs: [
      { type: "LATENT", name: "output" },
      { type: "LATENT", name: "denoised_output" },
    ],
  },
  {
    class_type: "ComfySwitchNode",
    title: "开关",
    category: "process",
    accent: "#475569",
    inputs: [flag("switch", true), sock("on_true", "*", false), sock("on_false", "*", false)],
    outputs: [{ type: "*", name: "output" }],
  },
  {
    class_type: "VAEDecode",
    title: "VAE 解码",
    category: "process",
    accent: "#be185d",
    inputs: [sock("samples", "LATENT", true), sock("vae", "VAE", true)],
    outputs: [{ type: "IMAGE", name: "IMAGE" }],
  },
  {
    class_type: "VAEDecodeAudio",
    title: "VAE 音频解码",
    category: "process",
    accent: "#c2410c",
    inputs: [sock("samples", "LATENT", true), sock("vae", "VAE", true)],
    outputs: [{ type: "AUDIO", name: "AUDIO" }],
  },
  {
    class_type: "CreateVideo",
    title: "创建视频",
    category: "process",
    accent: "#7c3aed",
    inputs: [
      sock("images", "IMAGE", true),
      num("fps", { default: 24, min: 1, max: 120, step: 1 }),
      sock("audio", "AUDIO", false),
      select("bit_depth", ["8bit", "10bit", "12bit"], { default: "8bit" }),
      select("color_space", ["yuv420", "yuv422", "yuv444"], { default: "yuv420" }),
    ],
    outputs: [{ type: "VIDEO", name: "VIDEO" }],
  },
  {
    class_type: "GetVideoComponents",
    title: "分离视频分量",
    category: "process",
    accent: "#7c3aed",
    inputs: [sock("video", "VIDEO", true)],
    outputs: [
      { type: "IMAGE", name: "images" },
      { type: "AUDIO", name: "audio" },
      { type: "FLOAT", name: "fps" },
    ],
  },
  {
    class_type: "ImageScale",
    title: "缩放图像",
    category: "process",
    accent: "#0f766e",
    inputs: [
      sock("image", "IMAGE", true),
      select("upscale_method", ["nearest-exact", "bilinear", "area", "bicubic", "lanczos"], { default: "lanczos" }),
      num("width", { default: 1920, min: 0, max: 16384, step: 1 }),
      num("height", { default: 1080, min: 0, max: 16384, step: 1 }),
      select("crop", ["disabled", "center"], { default: "disabled" }),
    ],
    outputs: [{ type: "IMAGE", name: "IMAGE" }],
  },
  {
    class_type: "ImageUpscaleWithModel",
    title: "AI 超分",
    category: "process",
    accent: "#0f766e",
    inputs: [sock("upscale_model", "UPSCALE_MODEL", true), sock("image", "IMAGE", true)],
    outputs: [{ type: "IMAGE", name: "IMAGE" }],
  },
  {
    class_type: "YJ_UpscaleFast",
    title: "快速缩放",
    category: "process",
    accent: "#0f766e",
    inputs: [
      sock("media", "MEDIA", true),
      num("width", { default: 1920, min: 16, max: 7680, step: 2 }),
      num("height", { default: 1080, min: 16, max: 4320, step: 2 }),
      select("method", ["lanczos", "bicubic", "bilinear"], { default: "lanczos" }),
    ],
    outputs: [{ type: "MEDIA", name: "MEDIA" }],
  },
  {
    class_type: "FrameInterpolate",
    title: "AI 补帧",
    category: "process",
    accent: "#0369a1",
    inputs: [
      sock("interp_model", "INTERP_MODEL", true),
      sock("images", "IMAGE", true),
      num("multiplier", { default: 2, min: 2, max: 8, step: 1, hint: "官方权重暂缺，可改用无需模型的快速通道" }),
    ],
    outputs: [{ type: "IMAGE", name: "IMAGE" }],
  },
  {
    class_type: "YJ_InterpolateFast",
    title: "快速补帧",
    category: "process",
    accent: "#0369a1",
    inputs: [
      sock("media", "MEDIA", true),
      num("fps", { default: 48, min: 1, max: 240, step: 1 }),
      num("multiplier", { default: 2, min: 2, max: 4, step: 1, hint: "ffmpeg 运动补偿，无需模型" }),
    ],
    outputs: [{ type: "MEDIA", name: "MEDIA" }],
  },
  {
    class_type: "YJ_Loop",
    title: "循环化",
    category: "process",
    accent: "#be185d",
    inputs: [sock("video", "VIDEO", true), num("crossfade_sec", { default: 0.7, min: 0, max: 5, step: 0.1 })],
    outputs: [{ type: "VIDEO", name: "VIDEO" }],
  },
  {
    class_type: "YJ_Concat",
    title: "拼接",
    category: "process",
    accent: "#7c3aed",
    inputs: [
      sock("videos", "VIDEO", true, { multiple: true }),
      select("transition", ["none", "fade", "dissolve"], { default: "none" }),
      num("transition_sec", { default: 0.4, min: 0, max: 5, step: 0.1 }),
    ],
    outputs: [{ type: "VIDEO", name: "VIDEO" }],
  },
  {
    class_type: "SaveVideo",
    title: "保存视频",
    category: "output",
    accent: "#b45309",
    inputs: [
      sock("video", "VIDEO", true),
      text("filename_prefix", { default: "YingJing" }),
      select("format", ["mp4", "webm", "mov"], { default: "mp4" }),
    ],
    outputs: [],
  },
  {
    class_type: "YJ_ExportVideo",
    title: "导出视频",
    category: "output",
    accent: "#b45309",
    inputs: [
      sock("video", "VIDEO", true),
      text("path", { default: "", hint: "留空则自动命名" }),
      select("codec", ["h264", "h265"], { default: "h264" }),
      num("crf", { default: 18, min: 0, max: 51, step: 1 }),
      sock("audio", "AUDIO", false),
    ],
    outputs: [],
  },
];

export const NODE_CATEGORIES: { id: NodeCategory; label: string }[] = [
  { id: "input", label: "输入" },
  { id: "generate", label: "生成" },
  { id: "process", label: "处理" },
  { id: "output", label: "输出" },
];

export const RESOLUTION_PRESETS = [
  { label: "480×832", width: 480, height: 832 },
  { label: "832×832", width: 832, height: 832 },
  { label: "768×1344", width: 768, height: 1344 },
  { label: "1344×768", width: 1344, height: 768 },
] as const;

const map = new Map(STATIC_NODE_DEFS.map((item) => [item.class_type, item]));

export function getStaticDef(classType: string): NodeDef | undefined {
  return map.get(classType);
}

export function defaultInputsFor(def: NodeDef): Record<string, unknown> {
  const inputs: Record<string, unknown> = {};
  for (const field of def.inputs) {
    if (field.control === "socket") continue;
    if (field.default !== undefined) inputs[field.name] = field.default;
  }
  return inputs;
}
