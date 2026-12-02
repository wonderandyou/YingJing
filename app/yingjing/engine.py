import copy
import json
import random
import shutil
import subprocess
import tempfile
from dataclasses import dataclass
from pathlib import Path

import psutil

from .comfy import MODEL_SPECS, node, resolve_model
from .core import Fault, invalid, uid, workspace
from .downloads import ALIASES
from .graph import LOCAL, UPSCALE, link, links
from .media import check, encode, inp, local, number, probe


@dataclass(frozen=True)
class Remote:
    key: str
    slot: int
    kind: str


def h3(info, p, stage):
    graph = json.loads(Path(__file__).with_name("h3.json").read_text("utf-8-sig"))
    for key, mid in zip(("135", "136", "127", "128", "142"), MODEL_SPECS):
        cls, f, prefs = MODEL_SPECS[mid]
        graph[key]["inputs"][f] = resolve_model(info, mid, cls, f, prefs)
    args = graph["139"]["inputs"]
    args.update(
        prompt=p.get("prompt", ""),
        width=number(p.get("width", 832), 32, 16384, True),
        height=number(p.get("height", 832), 32, 16384, True),
        length=number(p.get("frames", p.get("length", 124)), 5, 3600, True),
    )
    if p.get("first_frame"):
        graph["126"]["inputs"]["image"] = stage(p["first_frame"])
    else:
        del graph["126"], args["first_frame"]
    if p.get("last_frame"):
        graph["140"] = node("LoadImage", image=stage(p["last_frame"]))
        args["last_frame"] = ["140", 0]
    graph["132"]["inputs"]["steps"] = number(p.get("steps", 4), 1, 100, True)
    seed = p.get("seed", -1)
    graph["137"]["inputs"]["noise_seed"] = random.getrandbits(63) if seed == -1 else int(seed)
    graph["999"]["inputs"]["filename_prefix"] = "yj_" + uid()
    return graph


def budget(width, height, scale):
    per_frame = width * height * scale**2 * 12
    available = int(psutil.virtual_memory().available * 0.6)
    if per_frame > available:
        raise Fault("GPU_OOM", "单帧超分所需内存已超过可用预算", raw=f"{per_frame} > {available}")
    return max(1, available // per_frame)


def segmented(c, path, frames, temp, run, cancel, progress):
    meta = probe(c, path)
    count = meta.get("frames")
    if count and count <= frames:
        return run(path, progress)
    # Split the decoded stream by exact frame count, irrespective of source keyframes.
    folder = temp / uid()
    folder.mkdir()
    parts = split_frames(c, path, meta, frames, folder, cancel)
    outputs = []
    for i, part in enumerate(parts):
        check(cancel)
        out = run(part, lambda v: progress(0.08 + 0.84 * (i + v) / len(parts)))
        target = folder / f"up{i:06d}.mp4"
        shutil.copyfile(out, target)
        outputs.append(target)
    if not outputs:
        raise Fault("INTERNAL", "分段后没有可处理的视频帧")
    listing = folder / "clips.txt"
    listing.write_text("".join(f"file '{p.name}'\n" for p in outputs), encoding="ascii")
    dest = temp / (uid() + ".mp4")
    encode(
        c,
        [
            "-f",
            "concat",
            "-safe",
            "1",
            "-i",
            listing,
            *inp(path),
            "-map",
            "0:v:0",
            "-map",
            "1:a?",
            "-c:v",
            "copy",
            "-c:a",
            "aac",
            dest,
        ],
        cancel,
        lambda v: progress(0.92 + 0.08 * v),
        meta.get("duration", 0),
    )
    return dest


def split_frames(c, path, meta, limit, folder, cancel):
    w, h = meta["width"], meta["height"]
    frame_size = w * h * 3
    base = [c.ff, "-nostdin", "-v", "error"]
    parts = []
    with tempfile.TemporaryFile(dir=folder) as log:
        decoder = subprocess.Popen(
            [
                *base,
                *inp(path),
                "-map",
                "0:v:0",
                "-fps_mode",
                "passthrough",
                "-pix_fmt",
                "rgb24",
                "-f",
                "rawvideo",
                "pipe:1",
            ],
            stdout=subprocess.PIPE,
            stderr=log,
        )
        try:
            frame = decoder.stdout.read(frame_size)
            while frame:
                target = folder / f"s{len(parts):06d}.mp4"
                with target.open("xb") as target_file:
                    encoder = subprocess.Popen(
                        [
                            *base,
                            "-f",
                            "rawvideo",
                            "-pixel_format",
                            "rgb24",
                            "-video_size",
                            f"{w}x{h}",
                            "-framerate",
                            str(meta["fps"]),
                            "-i",
                            "pipe:0",
                            "-c:v",
                            "libx264rgb",
                            "-crf",
                            "0",
                            "-preset",
                            "ultrafast",
                            "-f",
                            "mp4",
                            "-fd",
                            "1",
                            "fd:",
                        ],
                        stdin=subprocess.PIPE,
                        stdout=target_file,
                        stderr=log,
                    )
                    try:
                        for _ in range(limit):
                            check(cancel)
                            if not frame:
                                break
                            if len(frame) != frame_size:
                                raise Fault("INTERNAL", "解码器返回了不完整的视频帧")
                            encoder.stdin.write(frame)
                            frame = decoder.stdout.read(frame_size)
                        encoder.stdin.close()
                        if encoder.wait():
                            raise OSError("分段编码失败")
                    finally:
                        if encoder.poll() is None:
                            encoder.kill()
                            encoder.wait()
                        if not encoder.stdin.closed:
                            encoder.stdin.close()
                parts.append(target)
            if decoder.wait():
                raise OSError("视频解码失败")
        except OSError as exc:
            log.seek(0)
            raise Fault("INTERNAL", str(exc), raw=log.read().decode(errors="replace")) from exc
        finally:
            decoder.stdout.close()
            if decoder.poll() is None:
                decoder.kill()
                decoder.wait()
    return parts


def ai_upscale(c, comfy, p, info, temp, stage, cancel, progress):
    src = p["media"]
    meta = probe(c, src)
    mid = ALIASES.get(p.get("model"), p.get("model")) or "esrgan_x2"
    name = resolve_model(info, mid, "UpscaleModelLoader", "model_name", [UPSCALE.get(mid, mid)])
    factor = 2 if "x2" in name.lower() else 4
    scale = number(p.get("target_scale", factor), 1, 4)
    is_video = meta["kind"] == "video"

    def run(path, part_progress):
        graph = {
            "1": node("LoadVideo", file=stage(path)) if is_video else node("LoadImage", image=stage(path)),
            "3": node("UpscaleModelLoader", model_name=name),
            "4": node("ImageUpscaleWithModel", upscale_model=["3", 0], image=["2" if is_video else "1", 0]),
            "5": node(
                "ImageScale",
                image=["4", 0],
                upscale_method="lanczos",
                width=round(meta["width"] * scale),
                height=round(meta["height"] * scale),
                crop="disabled",
            ),
        }
        prefix = "yj_" + uid()
        if is_video:
            graph["2"] = node("GetVideoComponents", video=["1", 0])
            graph["6"] = node("CreateVideo", images=["5", 0], fps=meta["fps"])
            if probe(c, path)["has_audio"]:
                graph["6"]["inputs"]["audio"] = ["2", 1]
            graph["7"] = node("SaveVideo", video=["6", 0], filename_prefix=prefix, format="mp4")
        else:
            graph["7"] = node("SaveImage", images=["5", 0], filename_prefix=prefix)
        return comfy.submit(graph, temp, cancel, part_progress)["7"][0]

    frames = budget(meta["width"], meta["height"], factor)
    return segmented(c, src, frames, temp, run, cancel, progress) if is_video else run(src, progress)


def run_graph(c, comfy, graph, info, types, cancel, event, job_id):
    values, remote, staged, completed, results = {}, {}, {}, set(), []
    all_native = all(n["class_type"] not in LOCAL for n in graph.values())
    weights = {
        k: (
            16
            if n["class_type"] in ("H3", "SamplerCustomAdvanced", "KSampler")
            else 6
            if n["class_type"] in ("AIUpscale", "ImageUpscaleWithModel")
            else 1
        )
        for k, n in graph.items()
    }
    consumed = {a for n in graph.values() for v in n["inputs"].values() for a, _ in links(v)}
    outdir = c.output / job_id

    def stage(p):
        return comfy.stage(p, staged)

    def done(k, output=None):
        if k not in completed:
            completed.add(k)
            event("done", k, output)

    def advance(k, fraction):
        if k not in completed:
            event(
                "progress",
                k,
                min(
                    99,
                    100
                    * (sum(weights[i] for i in completed) + weights[k] * fraction)
                    / sum(weights.values()),
                ),
            )

    def publish(k, path, temp, final=True):
        path = Path(path)
        meta = probe(c, path)
        if meta["kind"] == "audio":
            return None
        if path.is_relative_to(temp):
            outdir.mkdir(exist_ok=True)
            new = outdir / (uid() + path.suffix)
            shutil.copyfile(path, new)
            path = new
        obj = dict(
            node_id=k,
            path=str(path),
            **{f: meta[f] for f in ("kind", "width", "height", "duration", "fps") if f in meta},
        )
        if final:
            results.append(obj)
        return obj

    with workspace(c.temp) as td:
        temp = Path(td)

        def native_progress(k, state):
            if k in graph and k not in completed:
                if state == "running":
                    event("running", k, None)
                elif state == "done" and info[graph[k]["class_type"]].get("output_node") is not True:
                    done(k)

        def submit(sub):
            def progress(f):
                event(
                    "fraction",
                    None,
                    min(
                        99,
                        100
                        * (
                            sum(weights[k] for k in completed)
                            + f * sum(weights[k] for k in sub if k in weights and k not in completed)
                        )
                        / sum(weights.values()),
                    ),
                )

            # A canonical native video-upscale pipeline can also arrive as a full prompt.
            classes = {n["class_type"]: k for k, n in sub.items()}
            expected = {
                "LoadVideo",
                "GetVideoComponents",
                "ImageUpscaleWithModel",
                "UpscaleModelLoader",
                "CreateVideo",
                "SaveVideo",
            }
            if (
                expected <= classes.keys()
                and set(classes) - expected <= {"ImageScale"}
                and len(classes) == len(sub)
            ):
                src = c.comfy / "input" / sub[classes["LoadVideo"]]["inputs"]["file"]
                m = probe(c, src)
                name = sub[classes["UpscaleModelLoader"]]["inputs"]["model_name"]
                nframes = budget(m["width"], m["height"], 2 if "x2" in name.lower() else 4)
                if not m.get("frames") or m["frames"] > nframes:
                    sink = classes["SaveVideo"]

                    def part(path, cb):
                        g = copy.deepcopy(sub)
                        g[classes["LoadVideo"]]["inputs"]["file"] = stage(path)
                        g[sink]["inputs"]["filename_prefix"] = "yj_" + uid()
                        g[classes["CreateVideo"]]["inputs"].pop("audio", None)
                        return comfy.submit(g, temp, cancel, cb)[sink][0]

                    return {sink: [segmented(c, src, nframes, temp, part, cancel, progress)]}
            return comfy.submit(sub, temp, cancel, progress, native_progress)

        def native_subgraph(targets):
            needed, todo = {}, list(targets)
            while todo:
                a = todo.pop()
                if a not in needed:
                    needed[a] = remote[a]
                    todo.extend(b for v in remote[a]["inputs"].values() for b, _ in links(v))
            return needed

        materialized = {}

        def material(v):
            if isinstance(v, Remote):
                if v not in materialized:
                    table = {
                        "IMAGE": ("SaveImage", "images"),
                        "VIDEO": ("SaveVideo", "video"),
                        "AUDIO": ("SaveAudio", "audio"),
                    }
                    if v.kind not in table:
                        raise invalid("无法将该端口输出为本地文件", v.kind)
                    cls, field = table[v.kind]
                    saver = uid()
                    sub = native_subgraph([v.key])
                    sub[saver] = node(cls, filename_prefix="yj_" + uid(), **{field: [v.key, v.slot]})
                    if cls == "SaveVideo":
                        sub[saver]["inputs"]["format"] = "mp4"
                    out = submit(sub)
                    materialized[v] = out[saver][0]
                    for a in sub:
                        if a in graph:
                            done(a)
                return materialized[v]
            if isinstance(v, list):
                return [material(x) for x in v]
            return v

        def value(v):
            if link(v):
                return values[v[0]][v[1]]
            if isinstance(v, list):
                return [value(x) for x in v]
            return v

        try:
            if all_native:
                out = submit(graph)
                for k in graph:
                    artifacts = [publish(k, p, temp) for p in out.get(k, [])]
                    done(k, next(iter(artifacts), None))
                return results
            for k, n in graph.items():
                check(cancel)
                typ = n["class_type"]
                params = {f: value(v) for f, v in n["inputs"].items()}
                if typ not in LOCAL:
                    inputs = {}
                    for f, v in params.items():
                        if isinstance(v, Remote):
                            inputs[f] = [v.key, v.slot]
                        elif isinstance(v, Path):
                            kind = probe(c, v)["kind"]
                            cls, field = {
                                "image": ("LoadImage", "image"),
                                "video": ("LoadVideo", "file"),
                                "audio": ("LoadAudio", "audio"),
                            }[kind]
                            loader = uid()
                            remote[loader] = node(cls, **{field: stage(v)})
                            inputs[f] = [loader, 0]
                        else:
                            inputs[f] = v
                    remote[k] = node(typ, **inputs)
                    values[k] = [Remote(k, i, t) for i, t in enumerate(types[k])]
                    if k not in consumed:
                        if info[typ].get("output_node"):
                            sub = native_subgraph([k])
                            outs = submit(sub)
                            artifacts = [publish(k, p, temp) for p in outs.get(k, [])]
                            for a in sub:
                                if a in graph:
                                    done(a, next(iter(artifacts), None) if a == k else None)
                        elif types[k] and types[k][0] in ("VIDEO", "IMAGE", "AUDIO"):
                            publish(k, material(values[k][0]), temp)
                        else:
                            raise invalid("该 ComfyUI 分支缺少输出节点", k)
                    continue
                params = {f: material(v) for f, v in params.items()}
                event("running", k, None)
                cb = lambda fraction: advance(k, fraction)
                if typ == "H3":
                    wf = h3(info, params, stage)
                    if max(wf["139"]["inputs"][f] for f in ("width", "height")) > 1152:
                        event("log", k, "四步 LoRA 超过 1152 像素时可能出现画面漂移")
                    val = comfy.submit(wf, temp, cancel, cb)["999"][0]
                elif typ == "AIUpscale":
                    val = ai_upscale(c, comfy, params, info, temp, stage, cancel, cb)
                else:
                    val = local(c, typ, params, temp, cancel, cb)
                values[k] = [val]
                artifacts = []
                for p in val if isinstance(val, list) else [val]:
                    if isinstance(p, Path):
                        # Expose durable paths for node previews; terminal outputs also enter job history.
                        artifacts.append(publish(k, p, temp, k not in consumed))
                done(k, next(iter(artifacts), None))
            return results
        finally:
            # staged 里可能是 Path（本地暂存，需要清理），也可能是文件名（走 ComfyUI 上传接口，由它自己管理）
            for p in staged.values():
                try:
                    if hasattr(p, "unlink"):
                        p.unlink(missing_ok=True)
                except Exception:
                    pass
