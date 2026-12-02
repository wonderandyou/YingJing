import json
import shutil
import subprocess
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import websocket

from .core import Fault, inside, uid
from .media import MEDIA, check, file_input


def options(spec):
    if not spec:
        return []
    if isinstance(spec[0], list):
        return spec[0]
    return spec[1].get("options", []) if len(spec) > 1 and isinstance(spec[1], dict) else []


def node(cls, **inputs):
    return {"class_type": cls, "inputs": inputs}


def report_error(raw):
    text = str(raw)
    oom = any(s in text.lower() for s in ("out of memory", "not enough memory", "outofmemory", "allocator"))
    return Fault("GPU_OOM" if oom else "INTERNAL", "显存或内存不足" if oom else "ComfyUI 执行失败", raw=text)


# 按 class_type 估「相对耗时」，用来算进度条。
# 不这么干的话节点均分，H3 那几百秒只对应 1/n 的进度，看起来像卡死。
_NODE_COST = {
    "H3": 85.0,
    "AIUpscale": 10.0,
    "YJ_UpscaleFast": 10.0,
    "YJ_InterpolateFast": 5.0,
    "YJ_Loop": 3.0,
}


def _node_weights(graph):
    """给每个节点一个相对权重，让进度条按真实耗时推进。"""
    return {k: _NODE_COST.get(n.get("class_type"), 1.0) for k, n in graph.items()}


class Comfy:
    def __init__(self, c):
        self.c = c
        self.proc = None
        self.lock = threading.Lock()

    def api(self, route, data=None, timeout=20):
        req = urllib.request.Request(
            self.c.url + route,
            data=None if data is None else json.dumps(data).encode(),
            headers={"Content-Type": "application/json"},
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as res:
                body = res.read()
                return json.loads(body) if body.strip() else {}
        except urllib.error.HTTPError as exc:
            raise Fault("GRAPH_INVALID", "ComfyUI 拒绝请求", raw=exc.read().decode(errors="replace")) from exc
        except (OSError, ValueError) as exc:
            raise Fault("COMFY_OFFLINE", "无法连接 ComfyUI", raw=exc, status=503) from exc

    def status(self):
        result = dict(running=False, url=self.c.url, gpu=None, comfy_version=None)
        try:
            data = self.api("/system_stats", timeout=2)
        except Fault:
            return result
        result.update(running=True, comfy_version=data.get("system", {}).get("comfyui_version"))
        gpu = next(iter(data.get("devices", [])), {})
        if gpu:
            total = gpu.get("vram_total", 0)
            result["gpu"] = dict(
                name=gpu.get("name", ""),
                vram_total_mb=total // 2**20,
                vram_used_mb=(total - gpu.get("vram_free", 0)) // 2**20,
            )
        return result

    def start(self):
        with self.lock:
            if not self.status()["running"] and (self.proc is None or self.proc.poll() is not None):
                py = self.c.comfy.parent / "python_embeded/python.exe"
                cmd = [
                    str(py),
                    "-s",
                    str(self.c.comfy / "main.py"),
                    "--listen",
                    "127.0.0.1",
                    "--port",
                    self.c.url.rsplit(":", 1)[1],
                    "--windows-standalone-build",
                    "--disable-auto-launch",
                ]
                with (self.c.data / "comfy.log").open("ab") as f:
                    self.proc = subprocess.Popen(
                        cmd,
                        cwd=self.c.comfy.parent,
                        stdout=f,
                        stderr=f,
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
        return {"ok": True, "task_id": uid()}

    def stop(self):
        with self.lock:
            if self.proc is not None and self.proc.poll() is None:
                self.proc.terminate()
                self.proc.wait(timeout=15)
            elif self.status()["running"]:
                raise Fault("INTERNAL", "此 ComfyUI 由其他程序启动，请在原程序中停止", status=409)

    def stage(self, path, staged):
        path = file_input(path)
        if path not in staged:
            name = "yj_" + uid() + path.suffix.lower()
            staged[path] = self._stage_one(path, name)
        return staged[path]

    def _stage_one(self, path, name):
        """把素材交给 ComfyUI。

        优先走 ComfyUI 的 /upload/image 接口 —— 不用直接写它的 input 目录，
        避免目录只读或权限不足时整个任务失败；接口不可用再退回复制文件。
        """
        boundary = "----yj" + uid()
        head = (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="image"; filename="{name}"\r\n'
            f"Content-Type: application/octet-stream\r\n\r\n"
        ).encode()
        tail = (
            f"\r\n--{boundary}\r\n"
            f'Content-Disposition: form-data; name="overwrite"\r\n\r\ntrue'
            f"\r\n--{boundary}--\r\n"
        ).encode()
        try:
            req = urllib.request.Request(
                self.c.url + "/upload/image",
                data=head + path.read_bytes() + tail,
                headers={"Content-Type": "multipart/form-data; boundary=" + boundary},
            )
            with urllib.request.urlopen(req, timeout=300) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            got = data.get("name") or name
            return got
        except Exception:
            dest = inside(self.c.comfy / "input", name)
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, dest)
            return dest.name

    def submit(self, graph, temp, cancel, progress, on_node=None):
        check(cancel)
        client = uid()
        # 进度权重：按节点实际耗时分配，而不是简单均分。
        # H3 生成一个大模型要跑几百秒（实测 4 步约 380 秒），
        # 而导出只要一两秒。均分会让 H3 阶段 6 分钟只走 0→33%，看起来像卡死。
        weights = _node_weights(graph)
        total_weight = sum(weights.values()) or 1.0
        ws = None
        try:
            ws = websocket.create_connection(
                self.c.url.replace("http:", "ws:") + "/ws?clientId=" + client, timeout=2, suppress_origin=True
            )
            ws.settimeout(0.45)
        except (OSError, websocket.WebSocketException):
            pass
        start = time.time()
        current = None
        try:
            result = self.api("/prompt", {"prompt": graph, "client_id": client})
            if "prompt_id" not in result:
                raise report_error(result)
            pid = result["prompt_id"]
            done = set()
            last_poll = 0
            while time.time() - start < 3600:
                if cancel.is_set():
                    self.api("/queue", {"delete": [pid]})
                    self.api("/interrupt", {"prompt_id": pid})
                    check(cancel)
                if time.monotonic() - last_poll >= 1:
                    history = self.api("/history/" + pid)
                    last_poll = time.monotonic()
                    if pid in history:
                        info = history[pid]
                        if info.get("status", {}).get("status_str") == "error":
                            raise report_error(json.dumps(info["status"], ensure_ascii=False))
                        return self.collect(info.get("outputs", {}), graph, temp, start)
                if ws is None:
                    cancel.wait(0.4)
                    continue
                try:
                    msg = ws.recv()
                    if not isinstance(msg, str):
                        continue
                    event = json.loads(msg)
                except websocket.WebSocketTimeoutException:
                    continue
                except (OSError, ValueError, websocket.WebSocketException):
                    ws.close()
                    ws = None
                    continue
                d = event.get("data", {})
                if d.get("prompt_id") != pid:
                    continue
                typ = event["type"]
                node = d.get("node")
                if typ == "executing":
                    current = node if node in graph else None
                keys = d.get("nodes", []) if typ == "execution_cached" else [node]
                for k in keys:
                    if k not in graph:
                        continue
                    if typ in ("executed", "execution_cached", "execution_success"):
                        done.add(k)
                    if on_node and typ in ("executing", "executed", "execution_cached"):
                        on_node(k, "done" if k in done else "running")
                if typ == "progress":
                    mx = d.get("max") or 0
                    frac = (d.get("value") or 0) / mx if mx else 0.0
                    frac = max(0.0, min(1.0, frac))
                    done_weight = sum(weights.get(k, 0.0) for k in done)
                    current_weight = weights.get(current, 0.0) if current else 0.0
                    pct = (done_weight + frac * current_weight) / total_weight
                    progress(min(0.99, pct))
                elif typ in ("executed", "execution_cached"):
                    # 节点刚完成，立刻按权重跳一格，避免只能靠 progress 事件推进
                    done_weight = sum(weights.get(k, 0.0) for k in done)
                    progress(min(0.99, done_weight / total_weight))
            self.api("/queue", {"delete": [pid]})
            self.api("/interrupt", {"prompt_id": pid})
            raise Fault("INTERNAL", "ComfyUI 任务超过 3600 秒", raw=pid)
        finally:
            if ws is not None:
                ws.close()

    def collect(self, outputs, graph, temp, started):
        result = {}
        root = self.c.comfy / "output"
        for key, n in graph.items():
            paths = []
            for values in outputs.get(key, {}).values():
                if not isinstance(values, list):
                    continue
                for v in values:
                    if isinstance(v, dict) and v.get("type") == "output" and v.get("filename"):
                        src = inside(root, Path(v.get("subfolder", "")) / v["filename"])
                        if src.suffix.lower() in MEDIA and src.is_file() and src not in paths:
                            paths.append(src)
            if not paths and n["class_type"] in ("SaveVideo", "SaveImage", "SaveAudio"):
                prefix = inside(root, n["inputs"]["filename_prefix"])
                matches = [
                    p
                    for p in prefix.parent.glob(prefix.name + "_*")
                    if p.is_file() and p.suffix.lower() in MEDIA and p.stat().st_mtime >= started - 1
                ]
                if not matches:
                    raise Fault("INTERNAL", "ComfyUI 完成但未找到此任务的输出", raw=str(prefix))
                paths = [max(matches, key=lambda p: p.stat().st_mtime_ns)]
            if paths:
                result[key] = []
                for path in paths:
                    target = temp / (uid() + path.suffix.lower())
                    shutil.copyfile(path, target)
                    result[key].append(target)
        return result


MODEL_SPECS = {
    "h3_main": ("UNETLoader", "unet_name", ["minimax_h3_fl2va_pruned_int8", "minimax_h3_fl2va"]),
    "h3_textenc": ("CLIPLoader", "clip_name", ["qwen3vl_32b_minimax_h3_nvfp4", "qwen3vl_32b_minimax_h3"]),
    "h3_vae_video": ("VAELoader", "vae_name", ["minimax_h3_video_vae_int8", "minimax_h3_video_vae"]),
    "h3_vae_audio": ("VAELoader", "vae_name", ["minimax_h3_audio_vae"]),
    "h3_turbo_lora": (
        "LoraLoaderModelOnly",
        "lora_name",
        ["minimax_h3_fl2v_turbo_4step", "minimax_h3_fl2v_turbo"],
    ),
}


def resolve_model(info, model_id, cls, field, prefixes):
    spec = info.get(cls, {}).get("input", {}).get("required", {}).get(field, [])
    for prefix in prefixes:
        for name in options(spec):
            if Path(name).name.lower().startswith(prefix.lower()):
                return name
    raise Fault("MODEL_MISSING", "ComfyUI 未发现所需模型", model_id)
