# -*- coding: utf-8 -*-
"""手势识别服务：摄像头 -> 静态手势分类 + 挥手规则 -> WebSocket 推送。

- WebSocket：ws://127.0.0.1:8765，默认约 28fps 推送 JSON 状态；
- 独立控制面板：http://127.0.0.1:8766/（模型切换、置信度调节、实时预览，不依赖游戏页面）。

协议（客户端 -> 服务端）：
  {"type": "subscribe", "preview": true}      # 订阅预览图（游戏 HUD / 独立面板均可订阅）
  {"type": "set_config", "model": "resnet18", "conf_threshold": 0.8,
   "det_conf": 0.2, "rules_enabled": true}    # 修改模型/阈值/规则
  {"type": "get_config"}

协议（服务端 -> 客户端）：
  {"type": "ready", ...config}
  {"type": "config", "model": ..., "available_models": [...], "conf_threshold": 0.75,
   "det_conf": 0.15, "rules_enabled": true, "rules_available": true, "classes": [...],
   "display_cn": {...}, "fps": 28}
  {"type": "state", "ts": ..., "hand": true, "bbox": [...], "label": "start" | null,
   "label_cn": "...", "confidence": 0.93, "raw_label": "start", "raw_confidence": 0.93,
   "swipe": null, "dx": 0.18, "dy": -0.04, "latency_ms": 15.2, "preview": null}
  预览图以独立二进制 WebSocket 帧（JPEG 字节）发送给已订阅客户端，不占用 JSON/base64。
"""
from __future__ import annotations

import argparse
import asyncio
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
from recognizer import DEFAULT_DETECTOR, MODEL_FILES, GestureRecognizer

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"
CONSOLE_FILE = BASE_DIR / "console.html"

# 手位置 EMA 平滑系数（0~1，越大越跟手）
POS_SMOOTH_ALPHA = 0.6
# 类别概率 EMA 平滑系数：抑制不同摄像头/光照造成的单帧抖动，越大越跟手
PROB_SMOOTH_ALPHA = 0.6
# 客户端断开后摄像头空闲轮询间隔
IDLE_SLEEP = 0.03

MODEL_CHOICES = [
    ("realtime", "MobileNetV2（18类）"),
    ("resnet18", "ResNet18（18类）"),
]


def list_available_models() -> list[dict]:
    out = []
    for key, label in MODEL_CHOICES:
        fname = MODEL_FILES.get(key)
        if fname and (MODELS_DIR / fname).is_file():
            out.append({"key": key, "label": label})
    return out or [{"key": "realtime", "label": "MobileNetV2"}]


def open_camera(index: int, width: int, height: int) -> cv2.VideoCapture:
    cap = cv2.VideoCapture(index, cv2.CAP_DSHOW)
    if not cap.isOpened():
        cap.release()
        cap = cv2.VideoCapture(index)
    if not cap.isOpened():
        raise RuntimeError(
            f"无法打开摄像头 {index}。请检查摄像头是否被其他程序占用，或用 --camera 指定其它编号。"
        )
    cap.set(cv2.CAP_PROP_FRAME_WIDTH, width)
    cap.set(cv2.CAP_PROP_FRAME_HEIGHT, height)
    # 丢掉前几帧，等自动曝光稳定
    for _ in range(5):
        cap.read()
    return cap


def encode_preview(frame_bgr: np.ndarray, bbox, preview_width: int) -> bytes:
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
    ok, buf = cv2.imencode(".jpg", img, [int(cv2.IMWRITE_JPEG_QUALITY), 68])
    if not ok:
        return b""
    return buf.tobytes()


def start_console_server(host: str, port: int):
    """启动独立控制面板的静态 HTTP 服务（stdlib，不占用事件循环）。"""
    html_path = CONSOLE_FILE

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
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
            else:
                self.send_error(404)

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


async def run_bridge(args: argparse.Namespace) -> None:
    # 启动前校验必需权重，避免他人克隆后因模型文件缺失静默降级、误以为识别不准
    required_files = [MODELS_DIR / "labels.json", MODELS_DIR / DEFAULT_DETECTOR]
    if str(args.model) in MODEL_FILES:
        required_files.append(MODELS_DIR / MODEL_FILES[str(args.model)])
    else:
        required_files.append(Path(str(args.model)))
    missing = [str(p) for p in required_files if not p.is_file()]
    if missing:
        raise RuntimeError(
            "缺少手势识别模型文件：\n  - " + "\n  - ".join(missing)
            + "\n请确认克隆了含权重的完整仓库（gesture/models/*.pth 与 *.pt 需随仓库提交），"
            "或按 README 中的模型清单补齐。"
        )

    print("[gesture] 正在加载手势识别模型...", flush=True)
    rec = GestureRecognizer.load(
        model=args.model, detector="auto", device=args.device, conf=args.det_conf
    )
    available_models = list_available_models()
    current_model = args.model if any(m["key"] == args.model for m in available_models) else available_models[0]["key"]
    conf_threshold = float(args.conf_threshold)
    det_conf = float(args.det_conf)
    print(
        f"[gesture] 分类模型: {rec.display_name} | 类别数: {len(rec.classes)} | 设备: {rec.device} | "
        f"手部检测器: {'启用' if rec.detector is not None else '关闭'} | 阈值: {conf_threshold:.2f}",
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

    cap = open_camera(args.camera, args.width, args.height)
    actual_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)) or args.width
    actual_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)) or args.height
    print(f"[gesture] 摄像头 {args.camera}: {actual_w}x{actual_h}", flush=True)

    rec.warmup((actual_h, actual_w, 3))
    if rules is not None:
        rules.warmup((actual_h, actual_w, 3))

    ui_server = start_console_server(args.ui_host, args.ui_port)
    if ui_server is not None:
        print(f"[gesture] 手势控制面板: http://{args.ui_host}:{args.ui_port}/", flush=True)

    clients: set = set()
    preview_clients: set = set()
    config_lock = asyncio.Lock()
    smooth_dx = 0.0
    smooth_dy = 0.0
    smooth_probs = None
    last_preview_t = 0.0
    frame_interval = 1.0 / max(1.0, float(args.fps))
    preview_interval = 1.0 / max(1.0, float(args.preview_fps))

    def config_message() -> dict:
        return {
            "type": "config",
            "model": current_model,
            "available_models": available_models,
            "conf_threshold": round(conf_threshold, 3),
            "det_conf": round(det_conf, 3),
            "rules_enabled": bool(rules_enabled),
            "rules_available": rules is not None,
            "classes": rec.classes,
            "display_cn": {
                c: rec.task_map.get(c, {}).get("display_cn", c) for c in rec.classes
            },
            "fps": args.fps,
            "preview_fps": args.preview_fps,
        }

    async def send_json(ws, obj: dict) -> None:
        try:
            await ws.send(json.dumps(obj, ensure_ascii=False))
        except Exception:
            pass

    async def broadcast_config() -> None:
        msg = json.dumps(config_message(), ensure_ascii=False)
        for ws in list(clients):
            try:
                await ws.send(msg)
            except Exception:
                clients.discard(ws)
                preview_clients.discard(ws)

    async def apply_config(ws, data: dict) -> None:
        nonlocal rec, current_model, conf_threshold, det_conf, rules_enabled, smooth_probs
        async with config_lock:
            requested_model = data.get("model")
            if requested_model and requested_model != current_model:
                if not any(m["key"] == requested_model for m in available_models):
                    await send_json(ws, {"type": "error", "message": f"未知模型: {requested_model}"})
                    return
                try:
                    new_rec = await asyncio.to_thread(
                        GestureRecognizer.load,
                        model=requested_model,
                        detector="auto",
                        device=args.device,
                        conf=det_conf,
                    )
                    new_rec.warmup((actual_h, actual_w, 3))
                except Exception as exc:
                    await send_json(ws, {"type": "error", "message": f"模型切换失败: {exc}"})
                    return
                rec = new_rec
                smooth_probs = None
                current_model = requested_model
                print(f"[gesture] 已切换分类模型: {rec.display_name}", flush=True)

            if "conf_threshold" in data:
                try:
                    conf_threshold = max(0.05, min(0.99, float(data["conf_threshold"])))
                except (TypeError, ValueError):
                    pass
            if "det_conf" in data:
                try:
                    det_conf = max(0.02, min(0.95, float(data["det_conf"])))
                except (TypeError, ValueError):
                    pass
                if rec.detector is not None:
                    rec.detector.conf = det_conf
            if "rules_enabled" in data:
                rules_enabled = bool(data["rules_enabled"]) and rules is not None
            print(
                f"[gesture] 配置更新: model={current_model}, conf_threshold={conf_threshold:.2f}, "
                f"det_conf={det_conf:.2f}, rules={rules_enabled}",
                flush=True,
            )
            await broadcast_config()

    async def handler(ws) -> None:
        clients.add(ws)
        print(f"[gesture] 前端已连接（当前 {len(clients)} 个）", flush=True)
        ready = config_message()
        ready["type"] = "ready"
        ready["rules"] = rules is not None
        await send_json(ws, ready)
        try:
            async for raw in ws:
                try:
                    data = json.loads(raw)
                except Exception:
                    continue
                msg_type = data.get("type")
                if msg_type == "subscribe":
                    if data.get("preview"):
                        preview_clients.add(ws)
                    else:
                        preview_clients.discard(ws)
                elif msg_type == "set_config":
                    await apply_config(ws, data)
                elif msg_type == "get_config":
                    await send_json(ws, config_message())
        except Exception:
            pass
        finally:
            clients.discard(ws)
            preview_clients.discard(ws)
            print(f"[gesture] 前端已断开（当前 {len(clients)} 个）", flush=True)

    try:
        async with serve(handler, args.host, args.port, max_size=4 * 1024 * 1024, ping_interval=20):
            print(f"[gesture] WebSocket 服务已就绪: ws://{args.host}:{args.port}", flush=True)
            print("[gesture] 按 Ctrl+C 停止", flush=True)
            while True:
                tick = time.perf_counter()

                ok, frame = cap.read()
                if not ok or frame is None:
                    await asyncio.sleep(0.05)
                    continue

                if not clients:
                    smooth_dx = smooth_dy = 0.0
                    await asyncio.sleep(IDLE_SLEEP)
                    continue

                out = rec.recognize(frame)
                raw_label = out.get("label")
                raw_conf = float(out.get("confidence", 0.0)) if raw_label is not None else 0.0
                hand = raw_label is not None
                bbox = out.get("bbox")

                # 18 类概率做 EMA 平滑：抑制不同摄像头/光照导致的单帧抖动
                if hand and out.get("probs"):
                    probs = out["probs"]
                    vec = np.array([probs.get(c, 0.0) for c in rec.classes], dtype=np.float32)
                    smooth_probs = vec if smooth_probs is None else (
                        smooth_probs + (vec - smooth_probs) * PROB_SMOOTH_ALPHA
                    )
                    s_idx = int(np.argmax(smooth_probs))
                    raw_label = rec.classes[s_idx]
                    raw_conf = float(smooth_probs[s_idx])
                else:
                    smooth_probs = None

                swipe = None
                if rules is not None and rules_enabled:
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
                    smooth_dx += (raw_dx - smooth_dx) * POS_SMOOTH_ALPHA
                    smooth_dy += (raw_dy - smooth_dy) * POS_SMOOTH_ALPHA
                    dx, dy = float(smooth_dx), float(smooth_dy)
                else:
                    smooth_dx = smooth_dy = 0.0
                    dx = dy = 0.0

                # 统一在服务端应用置信度阈值，游戏端与独立面板看到的结果一致
                if hand and raw_label is not None and raw_conf >= conf_threshold:
                    label = raw_label
                    label_cn = rec.task_map.get(raw_label, {}).get("display_cn", raw_label)
                elif hand and raw_label is not None:
                    label = None
                    label_cn = "置信度不足"
                elif hand:
                    label = None
                    label_cn = "未识别手势"
                else:
                    label = None
                    label_cn = "未检测到手"

                now = time.perf_counter()
                preview_bytes = b""
                if preview_clients and now - last_preview_t >= preview_interval:
                    last_preview_t = now
                    preview_bytes = encode_preview(frame, bbox if hand else None, args.preview_width)

                base = {
                    "type": "state",
                    "ts": time.time(),
                    "hand": bool(hand),
                    "bbox": [float(v) for v in bbox] if bbox is not None else None,
                    "label": label,
                    "label_cn": label_cn,
                    "confidence": raw_conf,
                    "raw_label": raw_label,
                    "raw_confidence": raw_conf,
                    "swipe": swipe,
                    "dx": round(dx, 4),
                    "dy": round(dy, 4),
                    "latency_ms": out.get("latency_ms", 0.0),
                    "preview": None,
                }
                plain_msg = json.dumps(base, ensure_ascii=False)
                for ws in list(clients):
                    try:
                        await ws.send(plain_msg)
                    except Exception:
                        clients.discard(ws)
                        preview_clients.discard(ws)
                # 预览图以二进制帧单独发送，前端可交给 createImageBitmap 解码，避免 base64/主线程开销
                if preview_bytes:
                    for ws in list(preview_clients):
                        try:
                            await ws.send(preview_bytes)
                        except Exception:
                            clients.discard(ws)
                            preview_clients.discard(ws)

                elapsed = time.perf_counter() - tick
                if elapsed < frame_interval:
                    await asyncio.sleep(frame_interval - elapsed)
    finally:
        cap.release()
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
    ap.add_argument("--camera", type=int, default=0)
    ap.add_argument("--width", type=int, default=640)
    ap.add_argument("--height", type=int, default=480)
    ap.add_argument("--fps", type=float, default=28.0, help="推理/推送帧率")
    ap.add_argument("--preview-fps", type=float, default=16.0, help="预览图帧率")
    ap.add_argument("--preview-width", type=int, default=320, help="预览图宽度，0 表示不缩放")
    ap.add_argument("--model", default="realtime", help="realtime(MobileNetV2) / resnet18 / 权重路径")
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
