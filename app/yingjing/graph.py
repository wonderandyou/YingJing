import copy
import os
from graphlib import CycleError, TopologicalSorter

from .comfy import MODEL_SPECS, options, resolve_model
from .core import Fault, inside, invalid
from .downloads import ALIASES
from .media import AUDIO, IMAGES, VIDEOS, file_input, number


LOCAL = {
    "YJ_ImageInput": ({"path": "STRING"}, ["IMAGE"]),
    "YJ_VideoInput": ({"path": "STRING"}, ["VIDEO"]),
    "YJ_AudioInput": ({"path": "STRING"}, ["AUDIO"]),
    "YJ_TextInput": ({"text": "STRING", "negative?": "STRING"}, ["STRING"]),
    "YJ_UpscaleFast": ({"media": "MEDIA", "width": "INT", "height": "INT", "method?": "STRING"}, ["MEDIA"]),
    "YJ_InterpolateFast": ({"media": "VIDEO", "fps?": "FLOAT", "multiplier?": "INT"}, ["MEDIA"]),
    "YJ_Loop": ({"video": "VIDEO", "crossfade_sec?": "FLOAT"}, ["VIDEO"]),
    "YJ_Concat": ({"videos": "VIDEO", "transition?": "STRING", "transition_sec?": "FLOAT"}, ["VIDEO"]),
    "YJ_ExportVideo": (
        {"video": "VIDEO", "path?": "STRING", "codec?": "STRING", "crf?": "INT", "audio?": "AUDIO"},
        [],
    ),
    "YJ_ExportFrames": ({"video": "VIDEO", "path?": "STRING", "format?": "STRING"}, []),
    "H3": (
        {
            "first_frame?": "IMAGE",
            "last_frame?": "IMAGE",
            "prompt?": "STRING",
            "frames?": "INT",
            "length?": "INT",
            "width?": "INT",
            "height?": "INT",
            "steps?": "INT",
            "seed?": "INT",
            "mode?": "STRING",
        },
        ["VIDEO"],
    ),
    "AIUpscale": ({"media": "MEDIA", "model?": "STRING", "target_scale?": "FLOAT"}, ["MEDIA"]),
}

ALIASES_NODE = dict(
    image_input="YJ_ImageInput",
    video_input="YJ_VideoInput",
    audio_input="YJ_AudioInput",
    text_prompt="YJ_TextInput",
    h3_i2v="H3",
    video_gen="H3",
    upscale="AIUpscale",
    scale="YJ_UpscaleFast",
    concat="YJ_Concat",
    loop="YJ_Loop",
    export_video="YJ_ExportVideo",
    export_frames="YJ_ExportFrames",
)

# Locally reviewed native nodes. Optional site-specific nodes require an operator decision.
NATIVE = set(
    """LoadImage LoadVideo LoadAudio SaveVideo SaveImage SaveAudio UNETLoader CLIPLoader VAELoader
LoraLoaderModelOnly MiniMaxH3ImageToVideo KSamplerSelect BasicScheduler RandomNoise SamplerCustomAdvanced
BasicGuider ComfySwitchNode VAEDecode VAEDecodeAudio CreateVideo GetVideoComponents UpscaleModelLoader
ImageUpscaleWithModel ImageScale KSampler CLIPTextEncode CheckpointLoaderSimple EmptyLatentImage
VAEEncode EmptyImage ImageScaleBy ImageBatch ImageFromBatch RepeatImageBatch ImageCrop ImageInvert
ImageBlend ImageCompositeMasked LatentUpscale LatentUpscaleBy LoraLoader ModelSamplingSD3 DualCLIPLoader
KSamplerAdvanced ConditioningCombine ConditioningConcat ConditioningZeroOut InpaintModelConditioning""".split()
)
UPSCALE = {
    "esrgan_x2": "RealESRGAN_x2plus.pth",
    "esrgan_x4": "RealESRGAN_x4plus.pth",
    "esrgan_anime": "RealESRGAN_x4plus_anime_6B.pth",
}


def link(v):
    return isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and type(v[1]) is int


def links(v):
    if link(v):
        yield tuple(v)
    elif isinstance(v, list):
        for item in v:
            yield from links(item)


def normalize(body):
    if "workflow" in body:
        if not isinstance(body["workflow"], dict):
            raise invalid("workflow 应为节点对象")
        return copy.deepcopy(body["workflow"])
    nodes, edges = body.get("nodes"), body.get("edges", [])
    if not isinstance(nodes, list) or not isinstance(edges, list):
        raise invalid("需要 workflow 或 nodes/edges")
    g, ports = {}, {}
    for n in nodes:
        k, typ, p = n["id"], n["type"], dict(n.get("params", {}))
        if n.get("disabled"):
            continue
        if k in g:
            raise invalid("节点 ID 重复", k)
        cls = ALIASES_NODE.get(typ, typ)
        if typ == "interpolate":
            cls = "YJ_InterpolateFast" if p.pop("method", "rife") == "motion" else "FrameInterpolate"
            p.pop("model", None)
        g[k] = dict(class_type=cls, inputs=p)
        ports[k] = {
            "YJ_ImageInput": "image",
            "YJ_VideoInput": "video",
            "YJ_AudioInput": "audio",
            "YJ_TextInput": "text",
            "H3": "video",
            "img2img": "image",
            "YJ_Loop": "video",
            "YJ_Concat": "video",
        }.get(cls, "media")
    disabled = {n["id"] for n in nodes if n.get("disabled")}
    for e in edges:
        src, dest = e["from"], e["to"]
        a, b = src["node"], dest["node"]
        if a in disabled or b in disabled:
            continue
        if (
            a not in g
            or b not in g
            or src["port"] != ports[a]
            or not LOCAL.get(g[a]["class_type"], ({}, [1]))[1]
        ):
            raise invalid("连线起点或终点无效", e)
        target = g[b]["inputs"]
        field = dest["port"]
        if g[b]["class_type"] == "YJ_Concat" and field in ("video", "videos"):
            target.setdefault("videos", []).append([a, 0])
        elif link(target.get(field)):
            raise invalid("同一输入存在多条连线", b + "." + field)
        else:
            target[field] = [a, 0]
    return g


def compatible(actual, wanted):
    return (
        actual == wanted
        or "*" in (actual, wanted)
        or "COMFY_MATCHTYPE_V3" in (actual, wanted)
        or {actual, wanted} in ({"MEDIA", "VIDEO"}, {"MEDIA", "IMAGE"})
        or (actual == "INT" and wanted == "FLOAT")
    )


def selected_graph(body):
    graph = normalize(body)
    if not graph:
        raise invalid("工作流为空")
    deps = {}
    for k, n in graph.items():
        if (
            not isinstance(k, str)
            or not k
            or not isinstance(n, dict)
            or not isinstance(n.get("class_type"), str)
            or not isinstance(n.get("inputs"), dict)
        ):
            raise invalid("节点格式无效", k)
        deps[k] = {a for v in n["inputs"].values() for a, _ in links(v)}
    mode = body.get("run_mode", "all")
    if mode == "all":
        keys = set(graph)
    elif mode == "selected":
        todo = body.get("selected")
        if not isinstance(todo, list) or not todo:
            raise invalid("请选择需要执行的节点")
        todo, keys = list(todo), set()
        while todo:
            k = todo.pop()
            if k not in graph:
                raise invalid("选区或连线引用未知节点", k)
            if k not in keys:
                keys.add(k)
                todo.extend(deps[k])
    else:
        raise invalid("未知 run_mode", mode)
    if any(deps[k] - keys for k in keys):
        raise invalid("连线引用了不存在的节点")
    try:
        order = TopologicalSorter({k: ds for k, ds in deps.items() if k in keys}).static_order()
        return {k: graph[k] for k in order}
    except CycleError as exc:
        raise invalid("节点图包含环", exc.args[1]) from exc


def validate(body, comfy):
    try:
        graph = selected_graph(body)
    except (KeyError, TypeError, ValueError, AttributeError) as exc:
        raise invalid("工作流字段格式不正确", str(exc)) from exc
    for k, n in graph.items():
        if n["class_type"] in ("FrameInterpolationModelLoader", "FrameInterpolate"):
            raise Fault("MODEL_MISSING", "缺少兼容的 RIFE 权重，请改用运动补偿 YJ_InterpolateFast", "rife")
        if n["class_type"] == "img2img":
            raise Fault("MODEL_MISSING", "当前清单未提供图生图基座", "qwen-image")
    native = NATIVE | set(os.getenv("YJ_TRUSTED_NODES", "").split(","))
    for n in graph.values():
        if n["class_type"].startswith("YJ_") and n["class_type"] not in LOCAL:
            raise invalid("未知本地节点", n["class_type"])
    info = (
        comfy.api("/object_info")
        if any(n["class_type"] not in LOCAL or n["class_type"] in ("H3", "AIUpscale") for n in graph.values())
        else {}
    )
    outputs = {}
    for k, n in graph.items():
        cls, p = n["class_type"], n["inputs"]
        if cls in LOCAL:
            defs, out = LOCAL[cls]
            required = {f for f in defs if not f.endswith("?")}
            fields = {f.rstrip("?"): v for f, v in defs.items()}
        else:
            if cls not in info:
                raise invalid("ComfyUI 未加载节点", cls)
            spec = info[cls].get("input", {})
            required = set(spec.get("required", {}))
            schema = {**spec.get("required", {}), **spec.get("optional", {})}
            if cls not in native:
                module = info[cls].get("python_module", "")
                builtin = module == "nodes" or module.startswith("comfy_extras.")
                sensitive = any(
                    any(
                        term in f.lower()
                        for term in (
                            "path",
                            "file",
                            "url",
                            "code",
                            "script",
                            "command",
                            "directory",
                            "expression",
                        )
                    )
                    for f in schema
                )
                if not builtin or sensitive or info[cls].get("api_node"):
                    raise invalid("该扩展需要在 YJ_TRUSTED_NODES 中登记", cls)
            fields = {f: ("COMBO" if isinstance(s[0], list) else s[0]) for f, s in schema.items()}
            out = info[cls].get("output", [])
            for f, s in schema.items():
                if (
                    f in p
                    and not link(p[f])
                    and f in ("model_name", "unet_name", "vae_name", "clip_name", "ckpt_name", "lora_name")
                    and p[f] not in options(s)
                    and (isinstance(s[0], list) or s[0] == "COMBO")
                ):
                    model_id = next(
                        (
                            key
                            for key, (c, field, prefs) in MODEL_SPECS.items()
                            if c == cls
                            and f == field
                            and any(str(p[f]).startswith(prefix) for prefix in prefs)
                        ),
                        p[f],
                    )
                    raise Fault("MODEL_MISSING", "缺少指定模型", model_id)
            if cls in ("SaveVideo", "SaveAudio", "SaveImage"):
                prefix = p.get("filename_prefix")
                if not isinstance(prefix, str) or any(ch in prefix for ch in "*?[]%"):
                    raise invalid("输出前缀无效", k)
                inside(comfy.c.comfy / "output", prefix)
            if cls in ("LoadImage", "LoadVideo", "LoadAudio"):
                f = {"LoadImage": "image", "LoadVideo": "file", "LoadAudio": "audio"}[cls]
                if not isinstance(p.get(f), str):
                    raise invalid("加载器需要 ComfyUI input 内的文件名", k)
                file_input(inside(comfy.c.comfy / "input", p[f]))
        if required - p.keys():
            raise invalid("节点缺少必填输入", f"{k}." + sorted(required - p.keys())[0])
        for f, v in p.items():
            if f not in fields:
                if cls not in LOCAL and "." in f and f.split(".")[0] in fields:
                    continue
                raise invalid("未知输入字段", f"{k}.{f}")
            multi = cls == "YJ_Concat" and f == "videos"
            if multi and (not isinstance(v, list) or not v):
                raise invalid("拼接节点需要视频数组", k)
            for value in v if multi else [v]:
                wanted = fields[f]
                if link(value):
                    a, i = value
                    if i < 0 or i >= len(outputs[a]) or not compatible(outputs[a][i], wanted):
                        raise invalid("连线端口类型或槽位不兼容", f"{a}[{i}] → {k}.{f} ({wanted})")
                elif isinstance(value, (list, dict)) and cls in LOCAL:
                    raise invalid("输入值或连线格式无效", f"{k}.{f}")
                elif wanted == "STRING" and not isinstance(value, str):
                    raise invalid("需要文本", f"{k}.{f}")
                elif wanted in ("INT", "FLOAT"):
                    number(value, -(2**64), 2**64, wanted == "INT")
                elif (
                    wanted in ("VIDEO", "IMAGE", "MEDIA", "AUDIO")
                    and cls in LOCAL
                    and not (f == "audio" and isinstance(value, bool))
                ):
                    file_input(
                        value,
                        {"VIDEO": VIDEOS, "IMAGE": IMAGES, "AUDIO": AUDIO, "MEDIA": VIDEOS | IMAGES}[wanted],
                    )
        if cls in ("YJ_ImageInput", "YJ_VideoInput", "YJ_AudioInput"):
            file_input(
                p["path"], {"YJ_ImageInput": IMAGES, "YJ_VideoInput": VIDEOS, "YJ_AudioInput": AUDIO}[cls]
            )
        if cls in ("YJ_ExportVideo", "YJ_ExportFrames") and p.get("path"):
            inside(comfy.c.output, p["path"])
        if cls == "H3":
            for mid, (c, f, prefs) in MODEL_SPECS.items():
                resolve_model(info, mid, c, f, prefs)
        if cls == "AIUpscale":
            selected = p.get("model") or "esrgan_x2"
            mid = ALIASES.get(selected, selected)
            resolve_model(info, mid, "UpscaleModelLoader", "model_name", [UPSCALE.get(mid, mid)])
        outputs[k] = list(out)
        if out == ["MEDIA"] and link(p.get("media")):
            a, i = p["media"]
            outputs[k] = [outputs[a][i]]
    return graph, info, outputs
