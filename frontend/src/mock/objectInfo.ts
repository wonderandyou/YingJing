import type { ObjectInfo } from "@/types";

/** 模拟 ComfyUI /object_info 的返回。含静态表已有节点（用来填充模型下拉），以及仅动态生成的 PreviewImage。 */
export const MOCK_OBJECT_INFO: ObjectInfo = {
  UNETLoader: {
    input: {
      required: {
        unet_name: [["minimax_h3_fl2va_pruned_int8_convrot.safetensors", "example_unet.safetensors"]],
        weight_dtype: [["default", "fp8_e4m3fn", "fp8_e5m2", "fp16", "bf16"]],
      },
    },
    output: ["MODEL"],
    output_name: ["MODEL"],
    display_name: "Load Diffusion Model",
    category: "loaders",
  },
  CLIPLoader: {
    input: {
      required: {
        clip_name: [["minimax_h3_text_encoder.safetensors"]],
        type: [["stable_diffusion", "flux", "hunyuan"]],
        device: [["default", "cpu"]],
      },
    },
    output: ["CLIP"],
    display_name: "Load CLIP",
    category: "loaders",
  },
  VAELoader: {
    input: { required: { vae_name: [["minimax_h3_video_vae.safetensors"]] } },
    output: ["VAE"],
    display_name: "Load VAE",
    category: "loaders",
  },
  UpscaleModelLoader: {
    input: { required: { model_name: [["RealESRGAN_x2plus.pth", "RealESRGAN_x4plus.pth", "RealESRGAN_x4plus_anime_6B.pth"]] } },
    output: ["UPSCALE_MODEL"],
    display_name: "Load Upscale Model",
    category: "loaders",
  },
  MiniMaxH3ImageToVideo: {
    input: {
      required: {
        prompt: ["STRING", { default: "", multiline: true }],
        width: ["INT", { default: 832, min: 32, max: 16384, step: 32 }],
        height: ["INT", { default: 832, min: 32, max: 16384, step: 32 }],
        length: ["INT", { default: 124, min: 5, max: 3600, step: 17 }],
      },
      optional: {
        clip: ["CLIP"],
        vae: ["VAE"],
        first_frame: ["IMAGE"],
        last_frame: ["IMAGE"],
      },
    },
    output: ["VIDEO"],
    display_name: "MiniMax-H3 Image To Video",
    category: "sampling",
  },
  GetVideoComponents: {
    input: { required: { video: ["VIDEO"] } },
    output: ["IMAGE", "AUDIO", "FLOAT"],
    output_name: ["images", "audio", "fps"],
    display_name: "Get Video Components",
    category: "video",
  },
  LoadImage: {
    input: { required: { image: [["wheat-girl.png", "example.png"]] } },
    output: ["IMAGE", "MASK"],
    output_name: ["IMAGE", "MASK"],
    display_name: "Load Image",
    category: "image",
  },
  PreviewImage: {
    input: { required: { images: ["IMAGE"] } },
    output: [],
    display_name: "Preview Image",
    category: "image/output",
    output_node: true,
  },
};
