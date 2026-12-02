import copy
import json
import math
import os
import re
import shutil
import threading
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.parse import quote

from .core import Fault, atomic, digest, inside, uid


ALIASES = dict(
    zip(
        (
            "h3-main",
            "h3-text-encoder",
            "h3-video-vae",
            "h3-audio-vae",
            "h3-turbo-lora",
            "realesrgan-x2",
            "realesrgan-x4",
            "realesrgan-anime",
        ),
        (
            "h3_main",
            "h3_textenc",
            "h3_vae_video",
            "h3_vae_audio",
            "h3_turbo_lora",
            "esrgan_x2",
            "esrgan_x4",
            "esrgan_anime",
        ),
    )
)


def source_url(m):
    s = m["source"]
    if s["type"] == "modelscope":
        return "https://modelscope.cn/models/{}/resolve/master/{}".format(quote(s["repo"]), quote(s["path"]))
    if s["type"] == "github" and s["url"].startswith(
        "https://github.com/" + s["repo"] + "/releases/download/"
    ):
        return s["url"]
    raise ValueError("无效的清单下载来源")


def fetch(m, start, end, on_bytes=None):
    req = urllib.request.Request(
        source_url(m),
        headers={
            "Range": f"bytes={start}-{end}",
            "Accept-Encoding": "identity",
            "User-Agent": "YingJing/1.0",
        },
    )
    with urllib.request.urlopen(req, timeout=90) as res:
        full = start == 0 and end + 1 == m["size_bytes"]
        expected = f"bytes {start}-{end}/{m['size_bytes']}"
        if not (res.status == 200 and full) and (
            res.status != 206 or res.headers.get("Content-Range") != expected
        ):
            raise IOError("服务器没有返回请求的字节范围")
        data = bytearray()
        while len(data) <= end - start + 1:
            piece = res.read(min(512 * 1024, end - start + 2 - len(data)))
            if not piece:
                break
            data.extend(piece)
            if on_bytes:
                on_bytes(len(data))
        if len(data) != end - start + 1:
            raise IOError("分块长度错误")
        return data


class Downloads:
    def __init__(self, cfg, db, fetch_block=fetch):
        self.c, self.db, self.fetch = cfg, db, fetch_block
        self.catalog = json.loads(
            (Path(__file__).resolve().parents[1] / "models.catalog.json").read_text("utf-8")
        )
        self.models = {m["id"]: m for g in self.catalog["groups"] for m in g["models"]}
        self.cv = threading.Condition(threading.RLock())
        self.queue = {}
        self.running = set()
        self.verifying = set()
        self.pausing = set()
        self.tasks = {t["model_id"]: t for t in db.all("download")}
        self.closed = False
        for t in self.tasks.values():
            if t["state"] in ("downloading", "verifying"):
                self.set(t, state="paused", speed_bps=0, eta_sec=0)
        self.pool = ThreadPoolExecutor(max_workers=cfg.parallel, thread_name_prefix="model")
        self.scheduler = threading.Thread(target=self.schedule, daemon=True)
        self.scheduler.start()

    def close(self):
        with self.cv:
            self.closed = True
            self.pausing.update(self.running)
            for k in list(self.queue):
                self.pause(k)
            self.cv.notify_all()
        self.scheduler.join()
        self.pool.shutdown(wait=True)

    def model(self, key):
        key = ALIASES.get(key, key)
        if key not in self.models:
            raise Fault("MODEL_MISSING", "清单没有该模型", key, status=404)
        return self.models[key]

    def paths(self, m):
        rel = Path(m["target_dir"]) / m["filename"]
        return tuple(inside(self.c.models, str(rel) + s) for s in ("", ".part", ".state.json"))

    def set(self, t, **fields):
        with self.cv:
            t.update(fields)
            self.db.put("download", t["model_id"], t)
            self.cv.notify_all()

    def checked(self, m, path):
        record = self.db.get("verified", m["id"], False)
        return bool(record and path.is_file() and record == self.stamp(path, m))

    @staticmethod
    def stamp(path, m):
        stat = path.stat()
        return [str(path), stat.st_size, stat.st_mtime_ns, m["sha256"]]

    def listing(self):
        with self.cv:
            catalog = copy.deepcopy(self.catalog)
            installed = []
            for g in catalog["groups"]:
                for m in g["models"]:
                    path, _, statefile = self.paths(m)
                    size = path.stat().st_size if path.is_file() else 0
                    t = self.tasks.get(m["id"], {})
                    state = t.get("state", "absent")
                    if state in ("absent", "finished", "installed", "error"):
                        state = (
                            "installed"
                            if size == m["size_bytes"]
                            else ("paused" if statefile.exists() else "absent")
                        )
                    ready = state == "installed"
                    m.update(installed=ready, installed_size=size, state=state)
                    if ready:
                        installed.append(
                            dict(id=m["id"], path=str(path), size_bytes=size, verified=self.checked(m, path))
                        )
            return catalog, installed

    def blocks(self, m):
        _, partial, side = self.paths(m)
        try:
            state = json.loads(side.read_text("utf-8"))
            size = partial.stat().st_size
            if state["sha256"] == m["sha256"] and state["chunk"] == self.c.chunk:
                return {
                    i
                    for i in state["blocks"]
                    if type(i) is int
                    and 0 <= i < math.ceil(m["size_bytes"] / self.c.chunk)
                    and min((i + 1) * self.c.chunk, m["size_bytes"]) <= size
                }
        except (OSError, ValueError, KeyError, TypeError):
            pass
        return set()

    def remaining(self, m):
        path = self.paths(m)[0]
        if path.is_file() and path.stat().st_size == m["size_bytes"]:
            return 0
        return m["size_bytes"] - self.block_bytes(m, self.blocks(m))

    def block_bytes(self, m, blocks):
        return sum(min(self.c.chunk, m["size_bytes"] - i * self.c.chunk) for i in blocks)

    def start(self, key, priority=0):
        with self.cv:
            root = self.model(key)
            order = {}

            def visit(m):
                for dep in m["depends_on"]:
                    visit(self.model(dep))
                order[m["id"]] = m

            visit(root)
            if self.verifying.intersection(order):
                raise Fault("INTERNAL", "模型正在校验", status=409)
            if self.closed:
                raise Fault("INTERNAL", "服务正在退出", status=503)
            self.c.models.mkdir(parents=True, exist_ok=True)
            reserved = set(self.queue) | self.running | set(order)
            deficit = (
                sum(self.remaining(self.models[k]) for k in reserved) - shutil.disk_usage(self.c.models).free
            )
            if deficit > 0:
                raise Fault("DISK_FULL", "磁盘空间不足", {"need_bytes": deficit}, status=507)
            for k, m in order.items():
                t = self.tasks.get(k)
                if k in self.running or k in self.queue:
                    if k in self.pausing:
                        raise Fault("INTERNAL", "正在完成当前块，请在暂停后继续", k, status=409)
                    continue
                if not t:
                    t = self.tasks[k] = dict(id=uid(), model_id=k, bytes_total=m["size_bytes"])
                t.pop("error", None)
                self.set(
                    t,
                    state="downloading",
                    bytes_done=self.block_bytes(m, self.blocks(m)),
                    speed_bps=0,
                    eta_sec=0,
                )
                self.queue[k] = priority
            self.cv.notify_all()
            return self.tasks[root["id"]]["id"]

    def schedule(self):
        with self.cv:
            while not self.closed:
                launched = False
                for k in sorted(self.queue, key=self.queue.get, reverse=True):
                    if len(self.running) >= self.c.parallel:
                        break
                    deps = [self.tasks[d]["state"] for d in self.models[k]["depends_on"]]
                    if any(s in ("error", "corrupt", "paused", "absent") for s in deps):
                        self.set(self.tasks[k], state="paused", error="依赖下载未完成")
                        del self.queue[k]
                    elif all(s == "finished" for s in deps):
                        del self.queue[k]
                        self.running.add(k)
                        self.pool.submit(self.worker, k)
                        launched = True
                if not launched:
                    self.cv.wait()

    def progress(self, task):
        with self.cv:
            for t in self.tasks.values():
                if t["id"] == task:
                    return dict(t)
        raise Fault("INTERNAL", "下载任务不存在", task, status=404)

    def pause(self, key):
        k = self.model(key)["id"]
        with self.cv:
            if k in self.queue:
                del self.queue[k]
                self.set(self.tasks[k], state="paused")
            if k in self.running:
                self.pausing.add(k)
            self.cv.notify_all()

    def verify(self, key):
        m = self.model(key)
        with self.cv:
            if m["id"] in self.running or m["id"] in self.queue or m["id"] in self.verifying:
                raise Fault("INTERNAL", "模型正在处理", status=409)
            path = self.paths(m)[0]
            if not path.is_file():
                raise Fault("MODEL_MISSING", "模型文件不存在", m["id"])
            t = self.tasks.setdefault(m["id"], dict(id=uid(), model_id=m["id"], bytes_total=m["size_bytes"]))
            self.verifying.add(m["id"])
            self.set(t, state="verifying", bytes_done=path.stat().st_size, speed_bps=0, eta_sec=0)
        try:
            ok = self.verify_file(m, path)
            self.set(t, state="finished" if ok else "corrupt")
            return ok
        except OSError as exc:
            self.set(t, state="error", error=str(exc))
            raise
        finally:
            with self.cv:
                self.verifying.discard(m["id"])

    def verify_file(self, m, path):
        if digest(path) == m["sha256"]:
            self.db.put("verified", m["id"], self.stamp(path, m))
            return True
        self.db.remove("verified", m["id"])
        return False

    def delete(self, key):
        m = self.model(key)
        k = m["id"]
        with self.cv:
            if any(
                k == item or k in self.models[item]["depends_on"]
                for item in self.running | self.verifying | set(self.queue)
            ):
                raise Fault("INTERNAL", "模型正在使用，请先暂停下载", k, status=409)
            for path in self.paths(m):
                path.unlink(missing_ok=True)
            self.tasks.pop(k, None)
            for kind in ("download", "verified"):
                self.db.remove(kind, k)

    def register(self):
        path = inside(self.c.comfy, "extra_model_paths.yaml")
        if not self.c.comfy.is_dir():
            raise Fault("COMFY_OFFLINE", "模型已保存，请配置 YJ_COMFY 后重试以注册模型目录")
        dirs = ("diffusion_models", "text_encoders", "vae", "loras", "upscale_models", "frame_interpolation")
        with self.cv:
            old = path.read_text("utf-8-sig") if path.exists() else ""
            base = json.dumps(str(self.c.models), ensure_ascii=False)
            block = f"yingjing:\n    base_path: {base}\n" + "".join(f"    {k}: {k}\n" for k in dirs)
            new = re.sub(r"(?m)^yingjing:[^\n]*(?:\n[ \t]+[^\n]*)*\n?", "", old).rstrip()
            new = (new + "\n\n" if new else "") + block
            if old != new:
                atomic(path, new)

    def worker(self, k):
        m, t = self.models[k], self.tasks[k]
        try:
            dest, part, side = self.paths(m)
            dest.parent.mkdir(parents=True, exist_ok=True)
            if dest.is_file() and (self.checked(m, dest) or self.verify_file(m, dest)):
                self.register()
                self.set(t, state="finished", bytes_done=m["size_bytes"])
                return
            if not self.transfer(m, t, part, side):
                self.set(t, state="paused", speed_bps=0, eta_sec=0)
                return
            self.set(t, state="verifying", speed_bps=0, eta_sec=0)
            if digest(part) != m["sha256"]:
                part.unlink()
                side.unlink(missing_ok=True)
                self.set(t, state="corrupt", error="SHA256 不匹配，已移除下载文件", bytes_done=0)
                return
            part.replace(dest)
            side.unlink(missing_ok=True)
            self.db.put("verified", k, self.stamp(dest, m))
            self.register()
            self.set(t, state="finished", bytes_done=m["size_bytes"])
        except Exception as exc:
            self.set(t, state="error", error=str(exc), speed_bps=0, eta_sec=0)
        finally:
            with self.cv:
                self.pausing.discard(k)
                self.running.remove(k)
                self.cv.notify_all()

    def transfer(self, m, t, part, side):
        size, chunk = m["size_bytes"], self.c.chunk
        blocks = self.blocks(m)
        todo = iter(i for i in range(math.ceil(size / chunk)) if i not in blocks)
        done = self.block_bytes(m, blocks)
        lock = threading.Lock()
        in_flight = {}
        last, previous = time.monotonic(), done
        failed = threading.Event()

        def report(i, received):
            nonlocal last, previous
            in_flight[i] = received
            current = done + sum(in_flight.values())
            elapsed = time.monotonic() - last
            if elapsed >= 0.5 or current == size:
                speed = max(0, int((current - previous) / max(0.001, elapsed)))
                self.set(t, bytes_done=current, speed_bps=speed, eta_sec=(size - current) // max(1, speed))
                last, previous = time.monotonic(), current

        def persist():
            atomic(side, json.dumps(dict(sha256=m["sha256"], chunk=chunk, blocks=sorted(blocks))))

        persist()
        with part.open("r+b" if part.exists() else "w+b") as f:
            if f.seek(0, 2) > size:
                f.truncate(size)

            def download():
                nonlocal done, last, previous
                while not failed.is_set():
                    with lock:
                        if m["id"] in self.pausing:
                            return
                        i = next(todo, None)
                    if i is None:
                        return
                    start, end = i * chunk, min((i + 1) * chunk, size) - 1
                    for attempt in range(6):
                        try:
                            if self.fetch is fetch:

                                def received(count):
                                    with lock:
                                        report(i, count)

                                block = self.fetch(m, start, end, received)
                            else:
                                block = self.fetch(m, start, end)
                            break
                        except Exception:
                            if attempt == 5:
                                failed.set()
                                raise
                            if failed.wait(1.5 * 2**attempt) or m["id"] in self.pausing:
                                return
                    with lock:
                        f.seek(start)
                        f.write(block)
                        f.flush()
                        os.fsync(f.fileno())
                        blocks.add(i)
                        persist()
                        done += len(block)
                        in_flight.pop(i, None)
                        report(i, 0)

            with ThreadPoolExecutor(max_workers=self.c.threads) as pool:
                futures = [pool.submit(download) for _ in range(self.c.threads)]
                for future in futures:
                    future.result()
        self.set(t, bytes_done=done)
        return done == size
