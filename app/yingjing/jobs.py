import asyncio
import json
import threading
import time
import traceback
from concurrent.futures import ThreadPoolExecutor

from .core import Fault, now, uid
from .engine import run_graph
from .graph import validate


TERMINAL = {"cancelled", "succeeded", "failed"}


class Jobs:
    def __init__(self, c, db, comfy):
        self.c, self.db, self.comfy = c, db, comfy
        self.pool = ThreadPoolExecutor(max_workers=1, thread_name_prefix="workflow")
        self.lock = threading.RLock()
        self.cancels = {}
        for j in db.all("job"):
            if j["state"] not in TERMINAL:
                j.update(
                    state="failed",
                    stage="服务已重启",
                    ended_at=now(),
                    error={"message": "任务中断", "raw": "Backend restarted"},
                )
                db.put("job", j["job_id"], j)

    def start(self, body):
        graph, info, types = validate(body, self.comfy)
        key = uid()
        j = dict(
            job_id=key,
            state="queued",
            progress=0,
            stage="等待执行",
            node_states=dict.fromkeys(graph, "idle"),
            started_at=now(),
            outputs=[],
            type="pipeline",
        )
        if body.get("workflow_id"):
            j["workflow_id"] = body["workflow_id"]
        # 存下原始工作流与来源信息，重试时才不用让用户重新说一遍。
        # meta 里放的是「用户原本说了什么、带了什么素材」，供前端重试时回到对话页复现。
        j["workflow"] = graph
        if body.get("meta"):
            j["meta"] = body["meta"]
        with self.lock:
            self.db.put("job", key, j)
            self.db.put("log", key, [])
            self.db.put("events", key, [])
            cancel = self.cancels[key] = threading.Event()
            self.pool.submit(self.run, j, graph, info, types, cancel, "nodes" in body)
        return key

    def retry(self, key):
        """用原任务的工作流重新提交一次，返回新任务 id。"""
        job = self.db.get("job", key)
        if not job:
            raise Fault("NOT_FOUND", "记录不存在", detail=key, status=404)
        graph = job.get("workflow")
        if not graph:
            raise Fault("GRAPH_INVALID", "这个任务没有保存工作流，无法重试")
        body = {"workflow": graph, "meta": job.get("meta") or {}}
        if job.get("workflow_id"):
            body["workflow_id"] = job["workflow_id"]
        return self.start(body)

    def cancel(self, key):
        with self.lock:
            job = self.db.get("job", key)
            if key in self.cancels:
                self.cancels[key].set()
                if job["state"] == "queued":
                    job.update(state="cancelled", stage="已取消", ended_at=now())
                    self.db.put("job", key, job)

    def close(self):
        with self.lock:
            for event in self.cancels.values():
                event.set()
        self.pool.shutdown(wait=True)

    def run(self, j, graph, info, types, cancel, canvas):
        key = j["job_id"]
        logs, events = [], []
        updated = 0

        def event(typ, k, val):
            nonlocal updated
            with self.lock:
                if typ in ("progress", "fraction"):
                    j["progress"] = max(j["progress"], round(val, 1))
                    if time.monotonic() - updated < 0.35:
                        return
                if typ == "running":
                    j["stage"] = f"{k} · {graph[k]['class_type']}"
                    j["node_states"][k] = "running"
                    logs.append(f"{now()} 开始 {j['stage']}")
                elif typ == "done":
                    j["node_states"][k] = "done"
                    data = {"job_id": key, "node_id": k}
                    if val:
                        data["output"] = val
                    if val or not canvas:
                        events.append(data)
                        self.db.put("events", key, events)
                    logs.append(f"{now()} 完成 {k}")
                elif typ == "log":
                    logs.append(f"{now()} {val}")
                if typ not in ("progress", "fraction"):
                    self.db.put("log", key, logs)
                self.db.put("job", key, j)
                updated = time.monotonic()

        try:
            with self.lock:
                if cancel.is_set():
                    raise Fault("JOB_CANCELLED", "任务已取消")
                j.update(state="running", stage="正在执行")
                self.db.put("job", key, j)
            outs = run_graph(self.c, self.comfy, graph, info, types, cancel, event, key)
            j.update(state="succeeded", progress=100, stage="已完成", outputs=outs)
        except Exception as exc:
            cancelled = cancel.is_set() or isinstance(exc, Fault) and exc.code == "JOB_CANCELLED"
            code = exc.code if isinstance(exc, Fault) else "INTERNAL"
            raw = exc.data.get("raw", str(exc)) if isinstance(exc, Fault) else traceback.format_exc()
            error = dict(message=str(exc), raw=raw, code="JOB_CANCELLED" if cancelled else code)
            active = [k for k, s in j["node_states"].items() if s == "running"]
            if active:
                error["node_id"] = active[-1]
                for k in active:
                    j["node_states"][k] = "idle" if cancelled else "error"
            j.update(
                state="cancelled" if cancelled else "failed",
                stage="已取消" if cancelled else "执行失败",
                error=error,
            )
            logs.append(raw)
        finally:
            with self.lock:
                j["ended_at"] = now()
                self.db.put("job", key, j)
                self.db.put("log", key, logs)
                self.cancels.pop(key, None)

    async def stream(self, key, cursor):
        def frame(typ, data, seq=None):
            prefix = "" if seq is None else f"id: {seq}\n"
            return f"{prefix}event: {typ}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n"

        while True:
            with self.lock:
                j = self.db.get("job", key)
                events = self.db.get("events", key, False) or []
            yield frame(
                "progress", {k: j[k] for k in ("job_id", "progress", "stage", "node_states", "state")}
            )
            for i in range(cursor, len(events)):
                yield frame("node_done", events[i], i + 1)
            cursor = len(events)
            if j["state"] in TERMINAL:
                yield frame("finished", {k: j[k] for k in ("job_id", "state", "outputs", "error") if k in j})
                return
            await asyncio.sleep(1)
