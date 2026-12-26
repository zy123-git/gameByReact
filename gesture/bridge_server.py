"""手势识别服务：摄像头 -> 静态手势分类 + 挥手规则 -> WebSocket 推送。

- WebSocket：ws://127.0.0.1:8765，默认约 28fps 推送 JSON 状态；
- 预览图由独立线程编码，默认最高 30fps，跟随摄像头实际新帧率（不重复发送旧帧），按“最新帧覆盖”发送；
- 独立控制面板：http://127.0.0.1:8766/（模型切换、置信度调节、实时预览，不依赖游戏页面）；
  同端口提供排行榜 API：GET/POST /api/leaderboard（SQLite 数据库 data/leaderboard.sqlite3，
  封装见 leaderboard_db.py / leaderboard_api.py）。

协议（客户端 -> 服务端）：
  {"type": "subscribe", "preview": true}      # 订阅预览图（游戏 HUD / 独立面板均可订阅）
  {"type": "set_config", "model": "resnet18", "conf_threshold": 0.8,
   "det_conf": 0.2, "rules_enabled": true}    # 修改模型/阈值/规则
  {"type": "get_config"}

协议（服务端 -> 客户端）：
  {"type": "ready", ...config}
  {"type": "config", "model": ..., "available_models": [...], "conf_threshold": 0.75,
   "det_conf": 0.15, "rules_enabled": true, "rules_available": true, "classes": [...],
   "display_cn": {...}, "fps": 28, "preview_fps": 24}
  {"type": "state", "ts": ..., "hand": true, "bbox": [...], "label": "start" | null,
   "label_cn": "...", "confidence": 0.93, "raw_label": "start", "raw_confidence": 0.93,
   "instant_label": "palm", "instant_confidence": 0.97,   # 未平滑原始 top-1（跳跃快速通道）
   "swipe": null, "dx": 0.18, "dy": -0.04, "latency_ms": 15.2, "preview": null}
  预览图以独立二进制 WebSocket 帧（JPEG 字节）发送给已订阅客户端，不占用 JSON/base64。
"""
from __future__ import annotations

import argparse
import asyncio
from collections import deque
import json
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import cv2
import numpy as np
import torch
from websockets.asyncio.server import serve

from gesture_rules import MotionRuleDetector
from leaderboard_api import handle_api
from leaderboard_db import DEFAULT_DB_PATH, LeaderboardDB
from recognizer import DEFAULT_DETECTOR, MODEL_FILES, GestureRecognizer
from traditional import TRADITIONAL_MODELS, TraditionalGestureRecognizer, traditional_model_path

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"
CONSOLE_FILE = BASE_DIR / "console.html"
# 控制面板「可识别手势」点击查看典型样本用的资料与缩略图
GESTURE_GUIDE_FILE = BASE_DIR / "gesture_guide.json"
COVERS_DIR = BASE_DIR.parent / "public" / "gesture-covers"

# 手位置 EMA 平滑系数（0~1，越大越跟手）
POS_SMOOTH_ALPHA = 0.6
# 类别概率 EMA 平滑系数：抑制不同摄像头/光照造成的单帧抖动，越大越跟手
PROB_SMOOTH_ALPHA = 0.6
# 客户端断开后摄像头空闲轮询间隔
IDLE_SLEEP = 0.03
# 单个客户端最多缓存的状态消息数量，防止慢客户端无限堆积
MAX_STATE_QUEUE = 120

# 游戏识别始终使用最优模型 MobileNetV2（realtime，18 类测试准确率 98.48%）。
# 其余模型只作为独立控制面板的「演示对比」选项，切换它们不会影响游戏识别结果。
GAME_MODEL_KEY = "realtime"
MODEL_CHOICES = [
    {"key": "realtime", "label": "MobileNetV2 · 游戏默认", "kind": "deep", "game": True},
    {"key": "resnet18", "label": "ResNet18 · 仅演示", "kind": "deep", "game": False},
    {"key": "svm_rbf", "label": "传统 HOG+LBP+SVM · 仅演示", "kind": "traditional", "game": False},
    {"key": "random_forest", "label": "传统 HOG+LBP+随机森林 · 仅演示", "kind": "traditional", "game": False},
]

# 传统模型演示推理的节流间隔（按帧计数）：随机森林单帧约 30~40ms，每 4 帧算一次，避免拖慢游戏主模型
DEMO_EVERY_N_FRAMES = {"random_forest": 4}


def list_available_models() -> list[dict]:
    out = []
    for choice in MODEL_CHOICES:
        key = choice["key"]
        kind = choice["kind"]
        if kind == "traditional":
            try:
                exists = traditional_model_path(key).is_file()
            except Exception:
                exists = False
        else:
            fname = MODEL_FILES.get(key)
            exists = bool(fname and (MODELS_DIR / fname).is_file())
        if exists:
            out.append(dict(choice))
    return out or [{"key": GAME_MODEL_KEY, "label": "MobileNetV2", "kind": "deep", "game": True}]


def model_required_files(model_key: str) -> list[Path]:
    files = [MODELS_DIR / "labels.json"]
    if model_key in TRADITIONAL_MODELS:
        files.append(traditional_model_path(model_key))
    else:
        files.append(MODELS_DIR / DEFAULT_DETECTOR)
        fname = MODEL_FILES.get(model_key)
        files.append(MODELS_DIR / fname if fname else Path(model_key))
    return files


def load_classifier_model(model_key: str, device: str = "auto", det_conf: float = 0.15):
    if model_key in TRADITIONAL_MODELS:
        return TraditionalGestureRecognizer.load(model_key)
    return GestureRecognizer.load(model=model_key, detector="auto", device=device, conf=det_conf)


def open_camera(index: int, width: int, height: int, fps: float = 60.0) -> cv2.VideoCapture:
    cap = cv2.VideoCapture(index, cv2.CAP_DSHOW)
    if not cap.isOpened():
        cap.release()
        cap = cv2.VideoCapture(index)
    if not cap.isOpened():
        raise RuntimeError(
            f"无法打开摄像头 {index}。请检查摄像头是否被其他程序占用，或用 --camera 指定其它编号。"
        )
    # 先请求 MJPG，再设置分辨率与目标帧率（默认请求 60fps；摄像头不支持时由驱动回落到其最高帧率）
    cap.set(cv2.CAP_PROP_FOURCC, cv2.VideoWriter_fourcc(*"MJPG"))
    cap.set(cv2.CAP_PROP_FPS, max(1.0, float(fps)))
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
    cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
    # 确保自动曝光开启（避免其他程序/调试脚本遗留的手动曝光导致画面过暗、帧率异常）
    cap.set(cv2.CAP_PROP_AUTO_EXPOSURE, 0.75)
    # 丢掉前几帧，等自动曝光稳定
    for _ in range(5):
        cap.read()
    return cap


def encode_preview(frame_bgr: np.ndarray, bbox, preview_width: int, quality: int = 68) -> bytes:
    """生成水平镜像的 JPEG 预览（自拍视角），带手部框，返回 JPEG 字节。"""
    img = cv2.flip(frame_bgr, 1)
    h, w = img.shape[:2]
    if bbox is not None:
        x1, y1, x2, y2 = [int(round(float(v))) for v in bbox]
        mx1, mx2 = w - x2, w - x1
        cv2.rectangle(img, (mx1, y1), (mx2, y2), (80, 255, 160), 2)
        cx, cy = (mx1 + mx2) // 2, (y1 + y2) // 2
        cv2.circle(img, (cx, cy), 4, (80, 255, 160), -1)
    cv2.line(img, (w // 2 - 12, h // 2), (w // 2 + 12, h // 2), (200, 200, 200), 1)
    cv2.line(img, (w // 2, h // 2 - 12), (w // 2, h // 2 + 12), (200, 200, 200), 1)

    if preview_width > 0 and w > preview_width:
        scale = preview_width / float(w)
        img = cv2.resize(img, (preview_width, int(round(h * scale))), interpolation=cv2.INTER_AREA)
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), int(quality)])
    if not ok:
        return b""
    return buf.tobytes()


def start_console_server(host: str, port: int, db: LeaderboardDB):
    """启动独立控制面板 + 排行榜 API 的 HTTP 服务（stdlib，不占用事件循环）。"""
    html_path = CONSOLE_FILE

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if handle_api(self, db, "GET", self.path):
                return
            path = self.path.split("?", 1)[0]
            if path in ("/", "/index.html"):
                if not html_path.is_file():
                    self.send_error(404, "console.html not found")
                    return
                data = html_path.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(data)
            elif path == "/health":
                data = b'{"ok": true}'
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            elif path == "/api/gestures":
                self._send_gesture_guide()
            elif path.startswith("/covers/"):
                self._send_cover(path[len("/covers/"):])
            else:
                self.send_error(404)

        def do_POST(self):
            handle_api(self, db, "POST", self.path)

        def do_OPTIONS(self):
            handle_api(self, db, "OPTIONS", self.path)

        def _send_gesture_guide(self) -> None:
            """返回 18 类手势的典型样本资料（供面板点击卡片时展示示例灯箱）。"""
            try:
                guide = json.loads(GESTURE_GUIDE_FILE.read_text(encoding="utf-8"))
                gestures = guide.get("gestures", [])
                for item in gestures:
                    label = str(item.get("label", ""))
                    has_cover = bool(label) and (COVERS_DIR / f"{label}.jpg").is_file()
                    item["image"] = f"/covers/{label}.jpg" if has_cover else None
                payload = {"covers_base": guide.get("covers_base_url", "/covers/"), "gestures": gestures}
                data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            except Exception as exc:  # 资料缺失或损坏时返回明确错误，不影响面板其余功能
                data = json.dumps({"error": f"手势示例资料不可用: {exc}", "gestures": []}, ensure_ascii=False).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

        def _send_cover(self, name: str) -> None:
            """提供 public/gesture-covers/<label>.jpg（仅允许简单的类别文件名，防目录穿越）。"""
            if not name.endswith(".jpg"):
                self.send_error(404)
                return
            stem = name[:-4]
            if not stem or any(ch not in "abcdefghijklmnopqrstuvwxyz0123456789_" for ch in stem):
                self.send_error(404)
                return
            cover_path = COVERS_DIR / name
            if not cover_path.is_file():
                self.send_error(404)
                return
            data = cover_path.read_bytes()
            self.send_response(200)
            self.send_header("Content-Type", "image/jpeg")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "public, max-age=3600")
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, fmt, *args):
            pass

    try:
        httpd = ThreadingHTTPServer((host, port), Handler)
    except OSError as exc:
        print(f"[gesture] 控制面板端口 {port} 启动失败: {exc}", flush=True)
        return None
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd


class CameraReader:
    """后台线程持续读取摄像头，只保留最新帧，避免 cap.read() 阻塞推理或预览。"""

    def __init__(self, cap: cv2.VideoCapture):
        self.cap = cap
        self.cond = threading.Condition()
        self.frame: np.ndarray | None = None
        self.seq = 0
        self.read_count = 0
        self.stop_event = threading.Event()
        self.thread = threading.Thread(target=self._run, name="gesture-camera", daemon=True)

    def start(self) -> None:
        self.thread.start()

    def _run(self) -> None:
        try:
            while not self.stop_event.is_set():
                ok, frame = self.cap.read()
                if not ok or frame is None:
                    self.stop_event.wait(0.01)
                    continue
                with self.cond:
                    self.frame = frame
                    self.seq += 1
                    self.read_count += 1
                    self.cond.notify_all()
        finally:
            self.cap.release()

    def get_latest(self):
        with self.cond:
            return self.frame, self.seq

    def wait_for_new(self, last_seq: int, timeout: float = 0.1):
        with self.cond:
            if self.seq == last_seq:
                self.cond.wait(timeout=timeout)
            if self.seq == last_seq:
                return None, last_seq
            return self.frame, self.seq

    def get_count(self) -> int:
        with self.cond:
            return self.read_count

    def stop(self) -> None:
        self.stop_event.set()
        with self.cond:
            self.cond.notify_all()

    def join(self, timeout: float = 2.0) -> None:
        self.thread.join(timeout)


class ClientConnection:
    """单个 WebSocket 客户端的发送队列：状态按顺序，预览只保留最新一帧。"""

    def __init__(self, ws):
        self.ws = ws
        self.state_queue: deque[str] = deque()
        self.pending_preview: bytes | None = None
        self.wants_preview = False
        self.wake = asyncio.Event()
        self.closed = False
        # 客户端角色：game 只消费顶层最优模型结果；console 额外接收 demo 演示结果
        self.role = "game"


async def run_bridge(args: argparse.Namespace) -> None:
    available_models = list_available_models()
    available_keys = {m["key"] for m in available_models}
    requested_initial = str(args.model)
    initial_model = requested_initial if requested_initial in available_keys else GAME_MODEL_KEY

    # 游戏固定使用最优模型 MobileNetV2；演示模型按启动参数 / 独立面板选择
    required_files: list[Path] = []
    for key in dict.fromkeys([GAME_MODEL_KEY] + ([initial_model] if initial_model != GAME_MODEL_KEY else [])):
        required_files.extend(model_required_files(key))
    missing = sorted({str(path) for path in required_files if not path.is_file()})
    if missing:
        raise RuntimeError(
            "缺少手势识别模型文件：\n  - " + "\n  - ".join(missing)
            + "\n请确认克隆了含全部权重的完整仓库（gesture/models/ 下含 deep 与 traditional 权重），或按 README 中的模型清单补齐。"
        )

    print(f"[gesture] 正在加载游戏分类模型（固定最优）: {GAME_MODEL_KEY} ...", flush=True)
    game_rec = GestureRecognizer.load(
        model=GAME_MODEL_KEY, detector="auto", device=args.device, conf=args.det_conf
    )
    if initial_model == GAME_MODEL_KEY:
        demo_rec = game_rec
    else:
        print(f"[gesture] 正在加载演示模型: {initial_model} ...", flush=True)
        demo_rec = load_classifier_model(initial_model, args.device, args.det_conf)
    current_model = initial_model
    available_models = list_available_models()
    print(
        f"[gesture] 游戏模型: {game_rec.display_name} | 类别数: {len(game_rec.classes)} | 设备: {game_rec.device} | "
        f"手部检测器: {'启用' if game_rec.detector is not None else '关闭'} | 阈值: {args.conf_threshold:.2f}",
        flush=True,
    )
    print(
        f"[gesture] 演示模型: {demo_rec.display_name}"
        + ("（与游戏模型相同）" if demo_rec is game_rec else f"（仅独立面板演示；游戏固定使用 {game_rec.display_name}）"),
        flush=True,
    )

    rules = None
    if getattr(args, "enable_rules", False) and not args.no_rules:
        try:
            rules = MotionRuleDetector()
            print("[gesture] 挥手规则: 启用（MediaPipe）", flush=True)
        except Exception as exc:
            print(f"[gesture] 挥手规则不可用，已跳过: {exc}", flush=True)
    else:
        print("[gesture] 挥手规则: 关闭（默认，避免动作误触发）", flush=True)
    rules_enabled = rules is not None

    cap = open_camera(args.camera, args.width, args.height, args.camera_fps)
    actual_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or args.width
    actual_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or args.height
    reported_fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
    print(
        f"[gesture] 摄像头 {args.camera}: {actual_w}x{actual_h} | 请求帧率: {args.camera_fps:.0f}fps | "
        f"驱动报告: {reported_fps:.1f}fps（实际采集以摄像头硬件能力为准）",
        flush=True,
    )

    game_rec.warmup((actual_h, actual_w, 3))
    if demo_rec is not game_rec:
        demo_rec.warmup((actual_h, actual_w, 3))
    if rules is not None:
        rules.warmup((actual_h, actual_w, 3))

    leaderboard_db = LeaderboardDB(args.db)
    ui_server = start_console_server(args.ui_host, args.ui_port, leaderboard_db)
    if ui_server is not None:
        print(f"[gesture] 手势控制面板: http://{args.ui_host}:{args.ui_port}/", flush=True)
        print(f"[gesture] 排行榜 API: http://{args.ui_host}:{args.ui_port}/api/leaderboard", flush=True)
        print(f"[gesture] 排行榜数据库: {leaderboard_db.db_path}", flush=True)

    loop = asyncio.get_running_loop()
    stop_event = threading.Event()
    clients_active = threading.Event()
    preview_active = threading.Event()
    console_active = threading.Event()
    config_lock = asyncio.Lock()

    runtime_lock = threading.Lock()
    runtime = {
        "demo_rec": demo_rec,
        "model": current_model,
        "conf_threshold": float(args.conf_threshold),
        "det_conf": float(args.det_conf),
        "rules_enabled": bool(rules_enabled),
        "demo_version": 0,
    }

    bbox_lock = threading.Lock()
    latest_bbox = {"hand": False, "bbox": None}

    def set_latest_bbox(hand: bool, bbox) -> None:
        with bbox_lock:
            latest_bbox["hand"] = bool(hand)
            latest_bbox["bbox"] = [float(v) for v in bbox] if bbox is not None else None

    perf_lock = threading.Lock()
    perf = {
        "infer_frames": 0,
        "infer_ms": 0.0,
        "preview_frames": 0,
        "preview_ms": 0.0,
        "dropped_preview": 0,
        "preview_sent": 0,
    }

    def perf_add(key: str, value: float = 1.0) -> None:
        with perf_lock:
            perf[key] += value

    clients: dict = {}
    preview_clients: set = set()
    console_clients: set = set()

    def config_message() -> dict:
        with runtime_lock:
            rec_now = runtime["demo_rec"]
            model = runtime["model"]
            conf_threshold = runtime["conf_threshold"]
            det_conf = runtime["det_conf"]
            rules_on = runtime["rules_enabled"]
        return {
            "type": "config",
            "model": model,
            "game_model": GAME_MODEL_KEY,
            "model_kind": getattr(rec_now, "kind", "deep"),
            "available_models": available_models,
            "conf_threshold": round(conf_threshold, 3),
            "det_conf": round(det_conf, 3),
            "rules_enabled": bool(rules_on),
            "rules_available": rules is not None,
            "classes": game_rec.classes,
            "display_cn": {
                c: game_rec.task_map.get(c, {}).get("display_cn", c) for c in game_rec.classes
            },
            "fps": args.fps,
            "preview_fps": args.preview_fps,
        }

    def sleep_interruptible(seconds: float) -> None:
        """高精度可中断等待：Windows 上 Event.wait 计时粒度约 15.6ms，会拉低推理/预览帧率。"""
        if seconds <= 0:
            return
        deadline = time.perf_counter() + seconds
        while not stop_event.is_set():
            remaining = deadline - time.perf_counter()
            if remaining <= 0:
                return
            time.sleep(min(remaining, 0.02))

    def enqueue_text(client: ClientConnection, text: str) -> None:
        if client.closed:
            return
        client.state_queue.append(text)
        while len(client.state_queue) > MAX_STATE_QUEUE:
            client.state_queue.popleft()
        client.wake.set()

    def enqueue_json(client: ClientConnection, obj: dict) -> None:
        enqueue_text(client, json.dumps(obj, ensure_ascii=False))

    def broadcast_json(obj: dict) -> None:
        if not clients:
            return
        text = json.dumps(obj, ensure_ascii=False)
        for client in list(clients.values()):
            enqueue_text(client, text)

    async def broadcast_config() -> None:
        broadcast_json(config_message())

    def on_state_msg(msg: str) -> None:
        for client in list(clients.values()):
            enqueue_text(client, msg)

    def on_preview_encoded(data: bytes) -> None:
        if not data:
            return
        for ws in list(preview_clients):
            client = clients.get(ws)
            if client is None or not client.wants_preview:
                continue
            if client.pending_preview is not None:
                perf_add("dropped_preview", 1)
            client.pending_preview = data
            client.wake.set()

    async def write_client(client: ClientConnection) -> None:
        prefer_state = False
        try:
            while not client.closed:
                item = None
                if client.wants_preview and client.pending_preview is not None and not prefer_state:
                    item = client.pending_preview
                    client.pending_preview = None
                    perf_add("preview_sent", 1)
                    prefer_state = True
                elif client.state_queue:
                    item = client.state_queue.popleft()
                    prefer_state = False
                elif client.wants_preview and client.pending_preview is not None:
                    item = client.pending_preview
                    client.pending_preview = None
                    perf_add("preview_sent", 1)
                else:
                    client.wake.clear()
                    await client.wake.wait()
                    continue
                await client.ws.send(item)
        except Exception:
            client.closed = True

    async def apply_config(client: ClientConnection, data: dict) -> None:
        async with config_lock:
            requested_model = data.get("model")
            with runtime_lock:
                cur_model = runtime["model"]
                cur_det_conf = runtime["det_conf"]
            if requested_model and requested_model != cur_model:
                if not any(m["key"] == requested_model for m in available_models):
                    enqueue_json(client, {"type": "error", "message": f"未知模型: {requested_model}"})
                    return
                try:
                    if requested_model == GAME_MODEL_KEY:
                        new_rec = game_rec
                    else:
                        new_rec = await asyncio.to_thread(
                            load_classifier_model, requested_model, args.device, cur_det_conf
                        )
                        new_rec.warmup((actual_h, actual_w, 3))
                except Exception as exc:
                    enqueue_json(client, {"type": "error", "message": f"模型切换失败: {exc}"})
                    return
                with runtime_lock:
                    runtime["demo_rec"] = new_rec
                    runtime["model"] = requested_model
                    runtime["demo_version"] += 1
                print(
                    f"[gesture] 已切换演示模型: {new_rec.display_name}"
                    f"（仅独立面板演示；游戏固定使用 {game_rec.display_name}）",
                    flush=True,
                )

            if "conf_threshold" in data:
                try:
                    with runtime_lock:
                        runtime["conf_threshold"] = max(0.05, min(0.99, float(data["conf_threshold"])))
                except (TypeError, ValueError):
                    pass
            if "det_conf" in data:
                try:
                    new_det = max(0.02, min(0.95, float(data["det_conf"])))
                    with runtime_lock:
                        runtime["det_conf"] = new_det
                        demo_rec_now = runtime["demo_rec"]
                    if game_rec.detector is not None:
                        game_rec.detector.conf = new_det
                    demo_detector = getattr(demo_rec_now, "detector", None)
                    if demo_rec_now is not game_rec and demo_detector is not None:
                        demo_detector.conf = new_det
                except (TypeError, ValueError):
                    pass
            if "rules_enabled" in data:
                with runtime_lock:
                    runtime["rules_enabled"] = bool(data["rules_enabled"]) and rules is not None
            with runtime_lock:
                log_model = runtime["model"]
                log_conf = runtime["conf_threshold"]
                log_det = runtime["det_conf"]
                log_rules = runtime["rules_enabled"]
            print(
                f"[gesture] 配置更新: demo_model={log_model}, conf_threshold={log_conf:.2f}, "
                f"det_conf={log_det:.2f}, rules={log_rules}",
                flush=True,
            )
            await broadcast_config()

    async def handler(ws) -> None:
        client = ClientConnection(ws)
        clients[ws] = client
        clients_active.set()
        writer_task = asyncio.create_task(write_client(client))
        print(f"[gesture] 前端已连接（当前 {len(clients)} 个）", flush=True)
        ready = config_message()
        ready["type"] = "ready"
        ready["rules"] = rules is not None
        enqueue_json(client, ready)
        try:
            async for raw in ws:
                try:
                    data = json.loads(raw)
                except Exception:
                    continue
                msg_type = data.get("type")
                if msg_type == "subscribe":
                    role = data.get("role")
                    if role in ("game", "console"):
                        client.role = role
                    if client.role == "console":
                        console_clients.add(ws)
                        console_active.set()
                    if data.get("preview"):
                        client.wants_preview = True
                        preview_clients.add(ws)
                        preview_active.set()
                    else:
                        client.wants_preview = False
                        client.pending_preview = None
                        preview_clients.discard(ws)
                        if not preview_clients:
                            preview_active.clear()
                elif msg_type == "set_config":
                    await apply_config(client, data)
                elif msg_type == "get_config":
                    enqueue_json(client, config_message())
        except Exception:
            pass
        finally:
            client.closed = True
            client.wake.set()
            writer_task.cancel()
            await asyncio.gather(writer_task, return_exceptions=True)
            clients.pop(ws, None)
            preview_clients.discard(ws)
            console_clients.discard(ws)
            client.wants_preview = False
            if not clients:
                clients_active.clear()
            if not preview_clients:
                preview_active.clear()
            if not console_clients:
                console_active.clear()
            print(f"[gesture] 前端已断开（当前 {len(clients)} 个）", flush=True)

    reader = CameraReader(cap)
    reader.start()
    frame_interval = 1.0 / max(1.0, float(args.fps))

    def inference_worker() -> None:
        last_seq = 0
        game_smooth_probs = None
        game_smooth_dx = 0.0
        game_smooth_dy = 0.0
        demo_smooth_probs = None
        seen_demo_version = -1
        demo_frame_counter = 0
        demo_cache = None
        while not stop_event.is_set():
            if not clients_active.is_set():
                last_seq = 0
                game_smooth_probs = None
                demo_smooth_probs = None
                game_smooth_dx = game_smooth_dy = 0.0
                demo_cache = None
                stop_event.wait(0.05)
                continue
            frame, seq = reader.wait_for_new(last_seq, timeout=0.1)
            if frame is None:
                continue
            last_seq = seq
            with runtime_lock:
                demo_rec_now = runtime["demo_rec"]
                demo_model = runtime["model"]
                conf_threshold = runtime["conf_threshold"]
                rules_enabled_now = runtime["rules_enabled"]
                demo_version = runtime["demo_version"]
            if demo_version != seen_demo_version:
                seen_demo_version = demo_version
                demo_smooth_probs = None
                demo_cache = None

            frame_started = time.perf_counter()
            # 1) 游戏识别固定使用最优模型 MobileNetV2（检测 + 分类）
            out_game = game_rec.recognize(frame)
            game_infer_ms = (time.perf_counter() - frame_started) * 1000.0
            perf_add("infer_frames", 1)
            perf_add("infer_ms", game_infer_ms)

            game_raw_label = out_game.get("label")
            game_raw_conf = float(out_game.get("confidence", 0.0)) if game_raw_label is not None else 0.0
            hand = game_raw_label is not None
            bbox = out_game.get("bbox")

            # 平滑前的原始 top-1 预测：供前端跳跃手势走单帧快速通道，不必等概率 EMA 爬升
            instant_label = game_raw_label if hand else None
            instant_conf = float(game_raw_conf) if hand else 0.0

            # 游戏模型 18 类概率 EMA 平滑（原逻辑保持不变）
            if hand and out_game.get("probs"):
                probs = out_game["probs"]
                vec = np.array([probs.get(c, 0.0) for c in game_rec.classes], dtype=np.float32)
                game_smooth_probs = vec if game_smooth_probs is None else (
                    game_smooth_probs + (vec - game_smooth_probs) * PROB_SMOOTH_ALPHA
                )
                s_idx = int(np.argmax(game_smooth_probs))
                game_raw_label = game_rec.classes[s_idx]
                game_raw_conf = float(game_smooth_probs[s_idx])
            else:
                game_smooth_probs = None

            swipe = None
            if rules is not None and rules_enabled_now:
                rule_out = rules.process(frame)
                event = rule_out.get("event")
                if event is not None:
                    swipe = event.get("gesture")
                if not hand and rule_out.get("bbox") is not None:
                    bbox = rule_out["bbox"]
                    hand = True

            if hand and bbox is not None:
                x1, y1, x2, y2 = [float(v) for v in bbox]
                cx = (x1 + x2) / 2.0 / float(actual_w)
                cy = (y1 + y2) / 2.0 / float(actual_h)
                raw_dx = (0.5 - cx) * 2.0
                raw_dy = (0.5 - cy) * 2.0
                game_smooth_dx += (raw_dx - game_smooth_dx) * POS_SMOOTH_ALPHA
                game_smooth_dy += (raw_dy - game_smooth_dy) * POS_SMOOTH_ALPHA
                dx, dy = float(game_smooth_dx), float(game_smooth_dy)
            else:
                game_smooth_dx = game_smooth_dy = 0.0
                dx = dy = 0.0

            set_latest_bbox(hand, bbox)

            # 游戏模型统一置信度阈值（固定使用 realtime，游戏端只消费顶层字段）
            if hand and game_raw_label is not None and game_raw_conf >= conf_threshold:
                label = game_raw_label
                label_cn = game_rec.task_map.get(game_raw_label, {}).get("display_cn", game_raw_label)
            elif hand and game_raw_label is not None:
                label = None
                label_cn = "置信度不足"
            elif hand:
                label = None
                label_cn = "未识别手势"
            else:
                label = None
                label_cn = "未检测到手"

            # 2) 独立面板演示模型：仅当面板选择非游戏模型且存在 console 客户端时推理
            #    使用与游戏相同的检测框（不重复检测）；结果放在 demo 字段，顶层游戏字段保持不变
            demo_payload = None
            if demo_model == GAME_MODEL_KEY:
                demo_payload = {
                    "model": GAME_MODEL_KEY,
                    "display_name": game_rec.display_name,
                    "kind": "deep",
                    "hand": bool(hand),
                    "label": label,
                    "label_cn": label_cn,
                    "confidence": round(game_raw_conf, 4),
                    "raw_label": game_raw_label,
                    "raw_confidence": round(game_raw_conf, 4),
                    "latency_ms": round(float(out_game.get("latency_ms", game_infer_ms)), 2),
                }
            elif console_active.is_set():
                every = max(1, int(DEMO_EVERY_N_FRAMES.get(demo_model, 1)))
                need_compute = (
                    demo_cache is None
                    or bbox is None
                    or (demo_frame_counter % every == 0)
                )
                if need_compute:
                    demo_started = time.perf_counter()
                    if bbox is None:
                        out_demo = {
                            "label": None,
                            "label_cn": "未检测到手",
                            "confidence": 0.0,
                            "probs": {},
                            "latency_ms": 0.0,
                        }
                    else:
                        out_demo = demo_rec_now.recognize(frame, bbox=bbox, use_detector=False)
                    demo_elapsed_ms = (time.perf_counter() - demo_started) * 1000.0

                    demo_hand = out_demo.get("label") is not None
                    demo_raw_label = out_demo.get("label")
                    demo_raw_conf = float(out_demo.get("confidence", 0.0)) if demo_hand else 0.0
                    if demo_hand and out_demo.get("probs"):
                        probs_demo = out_demo["probs"]
                        vec_demo = np.array(
                            [probs_demo.get(c, 0.0) for c in demo_rec_now.classes], dtype=np.float32
                        )
                        demo_smooth_probs = vec_demo if demo_smooth_probs is None else (
                            demo_smooth_probs + (vec_demo - demo_smooth_probs) * PROB_SMOOTH_ALPHA
                        )
                        d_idx = int(np.argmax(demo_smooth_probs))
                        demo_raw_label = demo_rec_now.classes[d_idx]
                        demo_raw_conf = float(demo_smooth_probs[d_idx])
                    else:
                        demo_smooth_probs = None

                    # 演示模型不套用游戏置信度阈值，直接显示 top-1 与置信度，便于观察误差
                    if demo_hand and demo_raw_label is not None:
                        demo_label = demo_raw_label
                        demo_label_cn = demo_rec_now.task_map.get(demo_raw_label, {}).get(
                            "display_cn", demo_raw_label
                        )
                    elif demo_hand:
                        demo_label = None
                        demo_label_cn = "未识别手势"
                    else:
                        demo_label = None
                        demo_label_cn = "未检测到手"

                    demo_payload = {
                        "model": demo_model,
                        "display_name": demo_rec_now.display_name,
                        "kind": getattr(demo_rec_now, "kind", "deep"),
                        "hand": bool(demo_hand),
                        "label": demo_label,
                        "label_cn": demo_label_cn,
                        "confidence": round(demo_raw_conf, 4),
                        "raw_label": demo_raw_label,
                        "raw_confidence": round(demo_raw_conf, 4),
                        "latency_ms": round(float(out_demo.get("latency_ms", demo_elapsed_ms)), 2),
                    }
                    demo_cache = demo_payload
                else:
                    demo_payload = demo_cache
                demo_frame_counter += 1

            base = {
                "type": "state",
                "ts": time.time(),
                "hand": bool(hand),
                "bbox": [float(v) for v in bbox] if bbox is not None else None,
                "label": label,
                "label_cn": label_cn,
                "confidence": round(game_raw_conf, 4),
                "raw_label": game_raw_label,
                "raw_confidence": round(game_raw_conf, 4),
                "swipe": swipe,
                "dx": round(dx, 4),
                "dy": round(dy, 4),
                "instant_label": instant_label,
                "instant_confidence": round(instant_conf, 4),
                "latency_ms": out_game.get("latency_ms", 0.0),
                "preview": None,
                "game_model": GAME_MODEL_KEY,
                "demo": demo_payload,
            }
            try:
                loop.call_soon_threadsafe(on_state_msg, json.dumps(base, ensure_ascii=False))
            except RuntimeError:
                break

            wait = frame_interval - (time.perf_counter() - frame_started)
            if wait > 0:
                sleep_interruptible(wait)

    def preview_worker() -> None:
        interval = 1.0 / max(1.0, float(args.preview_fps))
        last_seq = 0
        last_encode_at = 0.0
        while not stop_event.is_set():
            if not preview_active.wait(timeout=0.05):
                last_seq = 0
                last_encode_at = 0.0
                continue
            # 只在摄像头真正产生新帧时编码预览，避免低帧率摄像头重复发送旧画面造成顿挫
            frame, seq = reader.wait_for_new(last_seq, timeout=0.1)
            if frame is None:
                continue
            last_seq = seq
            now = time.perf_counter()
            if last_encode_at > 0.0:
                wait = interval - (now - last_encode_at)
                if wait > 0:
                    sleep_interruptible(wait)
            frame, latest_seq = reader.get_latest()
            if frame is None:
                continue
            last_seq = max(last_seq, latest_seq)
            t0 = time.perf_counter()
            with bbox_lock:
                hand_now = latest_bbox["hand"]
                bbox_now = list(latest_bbox["bbox"]) if latest_bbox["bbox"] is not None else None
            data = encode_preview(
                frame,
                bbox_now if hand_now else None,
                args.preview_width,
                args.preview_quality,
            )
            encode_ms = (time.perf_counter() - t0) * 1000.0
            last_encode_at = t0
            if data:
                perf_add("preview_frames", 1)
                perf_add("preview_ms", encode_ms)
                try:
                    loop.call_soon_threadsafe(on_preview_encoded, data)
                except RuntimeError:
                    break

    async def perf_reporter() -> None:
        prev_time = time.perf_counter()
        prev_cam = reader.get_count()
        prev = {key: 0 for key in perf}
        prev["infer_ms"] = 0.0
        prev["preview_ms"] = 0.0
        while True:
            await asyncio.sleep(5.0)
            now = time.perf_counter()
            dt = max(1e-6, now - prev_time)
            with perf_lock:
                snap = dict(perf)
            cam_count = reader.get_count()
            infer_frames = snap["infer_frames"] - prev["infer_frames"]
            preview_frames = snap["preview_frames"] - prev["preview_frames"]
            infer_fps = infer_frames / dt
            preview_fps = preview_frames / dt
            infer_avg = (
                (snap["infer_ms"] - prev["infer_ms"]) / infer_frames if infer_frames else 0.0
            )
            preview_avg = (
                (snap["preview_ms"] - prev["preview_ms"]) / preview_frames if preview_frames else 0.0
            )
            cam_fps = (cam_count - prev_cam) / dt
            dropped = snap["dropped_preview"] - prev["dropped_preview"]
            if clients:
                print(
                    f"[gesture] 推理 {infer_fps:.1f}fps | 耗时 {infer_avg:.1f}ms | "
                    f"预览 {preview_fps:.1f}fps | 编码 {preview_avg:.1f}ms | "
                    f"摄像头 {cam_fps:.1f}fps | 客户端 {len(clients)} | 预览覆盖 {dropped}",
                    flush=True,
                )
            prev = snap
            prev_time = now
            prev_cam = cam_count

    inference_thread = threading.Thread(target=inference_worker, name="gesture-infer", daemon=True)
    preview_thread = threading.Thread(target=preview_worker, name="gesture-preview", daemon=True)
    inference_thread.start()
    preview_thread.start()

    try:
        async with serve(handler, args.host, args.port, max_size=4 * 1024 * 1024, ping_interval=20):
            print(f"[gesture] WebSocket 服务已就绪: ws://{args.host}:{args.port}", flush=True)
            print("[gesture] 按 Ctrl+C 停止", flush=True)
            reporter_task = asyncio.create_task(perf_reporter())
            try:
                await asyncio.Event().wait()
            finally:
                reporter_task.cancel()
                await asyncio.gather(reporter_task, return_exceptions=True)
    finally:
        stop_event.set()
        preview_active.clear()
        clients_active.clear()
        reader.stop()
        preview_thread.join(timeout=2.0)
        inference_thread.join(timeout=2.0)
        reader.join(timeout=2.0)
        if rules is not None:
            rules.close()
        if ui_server is not None:
            try:
                ui_server.shutdown()
                ui_server.server_close()
            except Exception:
                pass
        print("[gesture] 服务已停止", flush=True)


def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description="手势识别 WebSocket 服务 + 独立控制面板")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8765)
    ap.add_argument("--ui-host", default="127.0.0.1", help="独立控制面板 HTTP 监听地址")
    ap.add_argument("--ui-port", type=int, default=8766, help="独立控制面板 HTTP 端口")
    ap.add_argument("--db", default=str(DEFAULT_DB_PATH), help="排行榜 SQLite 数据库文件路径")
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--width", type=int, default=640)
    ap.add_argument("--height", type=int, default=480)
    ap.add_argument("--fps", type=float, default=60.0, help="推理/推送最高帧率（按摄像头实际新帧处理，默认 60）")
    ap.add_argument("--camera-fps", type=float, default=60.0, help="向摄像头请求的采集帧率（不支持时驱动自动回落）")
    ap.add_argument("--preview-fps", type=float, default=30.0, help="预览图最高帧率（摄像头较慢时自动跟随实际帧率）")
    ap.add_argument("--preview-width", type=int, default=320, help="预览图宽度，0 表示不缩放")
    ap.add_argument("--preview-quality", type=int, default=60, help="预览 JPEG 质量（1-100）")
    ap.add_argument("--model", default="realtime", help="演示模型：realtime(MobileNetV2) / resnet18 / svm_rbf / random_forest（游戏固定使用 realtime）")
    ap.add_argument("--device", default="auto", help="auto / cpu / cuda")
    ap.add_argument("--conf-threshold", type=float, default=0.75, help="识别置信度阈值")
    ap.add_argument("--det-conf", type=float, default=0.15, help="手部检测置信度阈值")
    ap.add_argument("--enable-rules", action="store_true", help="启用 MediaPipe 挥手规则（默认关闭，避免误触发）")
    ap.add_argument("--no-rules", action="store_true", help="兼容参数：保持挥手规则关闭（默认行为）")
    return ap.parse_args()


def raise_process_priority() -> None:
    """Windows 下将手势服务设为「高于正常」优先级，但不使用实时级别，避免影响预览编码。"""
    if sys.platform != "win32":
        return
    try:
        import ctypes

        handle = ctypes.windll.kernel32.GetCurrentProcess()
        # ABOVE_NORMAL_PRIORITY_CLASS = 0x00008000
        ctypes.windll.kernel32.SetPriorityClass(handle, 0x00008000)
    except Exception:
        pass


def main() -> None:
    args = parse_args()
    # 小模型用过多 CPU 线程反而更慢，限制为 2 线程以降低单帧推理耗时
    torch.set_num_threads(2)
    raise_process_priority()
    try:
        asyncio.run(run_bridge(args))
    except KeyboardInterrupt:
        print("\n[gesture] 收到中断信号，正在退出...", flush=True)
    except RuntimeError as exc:
        print(f"[gesture] 启动失败: {exc}", flush=True)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
