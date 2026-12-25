# -*- coding: utf-8 -*-
"""统一 18 类手势识别 —— 自包含推理模块（start/pause/next/vol_up 4 个命令手势 + 14 个 HaGRID 静态手势）。

类别定义见 `models/labels.json`；原 0-9 数字手势已移除。
可选的「上一首 / 音量-10」等挥动动作由 `gesture_rules.py` 的 MediaPipe 手势规则模块补充（默认关闭）。

依赖：torch, torchvision, opencv-python, numpy, pillow, ultralytics（均已在本机 cv 环境装好）
用法：
    from recognizer import GestureRecognizer
    rec = GestureRecognizer.load()                          # 默认 MobileNetV2 + 手部检测器
    out = rec.recognize(frame_bgr)                          # 检测手部 → 18 类分类 → 语义动作
    print(out["label"], out["label_cn"], out["confidence"], out["action"])
    # out = {"label": "palm", "label_cn": "张掌", "group": "hagrid",
    #        "confidence": 0.98, "action": {"type": "none"},
    #        "bbox": [x1,y1,x2,y2], "det_confidence": 0.95, "probs": {...}, "latency_ms": 12.3}
    # 未检测到手：{"label": None, "label_cn": "未检测到手", "action": {"type": "none"}, ...}

模型与类别说明见 `gesture/models/labels.json` 与 `操作手势说明.md`。
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import cv2
import numpy as np
import torch
import torch.nn as nn

PKG_ROOT = Path(__file__).resolve().parent
MODELS_DIR = PKG_ROOT / "models"
BASE_SIZE = 256
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]
MODEL_FILES = {
    "realtime": "gesture14_mobilenetv2.pth",
    "mobilenet_v2": "gesture14_mobilenetv2.pth",
    "best": "gesture14_efficientnet_b0.pth",
    "efficientnet_b0": "gesture14_efficientnet_b0.pth",
    "resnet18": "gesture14_resnet18.pth",
}
DEFAULT_DETECTOR = "hand_detector14.pt"


# ---------------------------------------------------------------------------
# 图像处理（与训练时严格一致）
# ---------------------------------------------------------------------------
def crop_hand_roi(img: np.ndarray, bbox, margin: float = 0.20) -> np.ndarray:
    h, w = img.shape[:2]
    x1, y1, x2, y2 = [float(v) for v in bbox]
    if x2 < x1:
        x1, x2 = x2, x1
    if y2 < y1:
        y1, y2 = y2, y1
    x1, x2 = max(0.0, min(w, x1)), max(0.0, min(w, x2))
    y1, y2 = max(0.0, min(h, y1)), max(0.0, min(h, y2))
    bw, bh = x2 - x1, y2 - y1
    if bw < 2 or bh < 2:
        roi = img
    else:
        cx, cy = (x1 + x2) / 2.0, (y1 + y2) / 2.0
        side = max(bw, bh) * (1.0 + 2.0 * margin)
        nx1, ny1 = max(0, int(round(cx - side / 2))), max(0, int(round(cy - side / 2)))
        nx2, ny2 = min(w, int(round(cx + side / 2))), min(h, int(round(cy + side / 2)))
        roi = img if (nx2 - nx1 < 2 or ny2 - ny1 < 2) else img[ny1:ny2, nx1:nx2]
    rh, rw = roi.shape[:2]
    s = max(rh, rw)
    top, left = (s - rh) // 2, (s - rw) // 2
    if top or left or (s - rh - top) or (s - rw - left):
        roi = cv2.copyMakeBorder(roi, top, s - rh - top, left, s - rw - left,
                                 cv2.BORDER_CONSTANT, value=0)
    return roi


def center_square_crop(img: np.ndarray) -> np.ndarray:
    h, w = img.shape[:2]
    s = min(h, w)
    y0, x0 = (h - s) // 2, (w - s) // 2
    return img[y0:y0 + s, x0:x0 + s]


def preprocess_for_model(roi_bgr: np.ndarray, img_size: int, mean, std) -> np.ndarray:
    if roi_bgr.shape[0] != BASE_SIZE or roi_bgr.shape[1] != BASE_SIZE:
        roi_bgr = cv2.resize(roi_bgr, (BASE_SIZE, BASE_SIZE), interpolation=cv2.INTER_AREA)
    rgb = cv2.cvtColor(roi_bgr, cv2.COLOR_BGR2RGB)
    if img_size != BASE_SIZE:
        rgb = cv2.resize(rgb, (img_size, img_size), interpolation=cv2.INTER_AREA)
    x = rgb.astype(np.float32) / 255.0
    mean_a = np.asarray(mean, dtype=np.float32).reshape(1, 1, 3)
    std_a = np.asarray(std, dtype=np.float32).reshape(1, 1, 3)
    x = (x - mean_a) / std_a
    return np.ascontiguousarray(x.transpose(2, 0, 1))


# ---------------------------------------------------------------------------
# 模型定义
# ---------------------------------------------------------------------------
def build_model(arch: str, num_classes: int) -> nn.Module:
    from torchvision import models as tv

    if arch == "mobilenet_v2":
        m = tv.mobilenet_v2(weights=None)
        m.classifier[1] = nn.Linear(m.classifier[1].in_features, num_classes)
        return m
    if arch == "resnet18":
        m = tv.resnet18(weights=None)
        m.fc = nn.Linear(m.fc.in_features, num_classes)
        return m
    if arch == "efficientnet_b0":
        m = tv.efficientnet_b0(weights=None)
        m.classifier[1] = nn.Linear(m.classifier[1].in_features, num_classes)
        return m
    raise ValueError(f"不支持的模型架构: {arch}")


class HandDetector:
    """YOLOv8n 单类手部检测器（由统一 18 类数据集标注框训练）。"""

    def __init__(self, weights: str | Path, conf: float = 0.15, iou: float = 0.5,
                 imgsz: int = 320, device: str = "auto"):
        from ultralytics import YOLO

        weights = Path(weights)
        if not weights.is_file():
            raise FileNotFoundError(f"找不到手部检测器权重：{weights}")
        self.model = YOLO(str(weights))
        self.conf = float(conf)
        self.iou = float(iou)
        self.imgsz = int(imgsz)
        # "auto" 必须显式解析为 cuda:0：Ultralytics 加载权重时默认落在 CPU，
        # 仅靠 predict 不传 device 不会自动迁移，检测器会一直跑在 CPU 上
        self.device = (
            ("cuda:0" if torch.cuda.is_available() else "cpu")
            if str(device).lower() == "auto"
            else device
        )
        self.model.to(self.device)

    def detect(self, frame_bgr: np.ndarray, conf: float | None = None) -> dict | None:
        if frame_bgr is None or getattr(frame_bgr, "size", 0) == 0:
            return None
        t0 = time.perf_counter()
        kwargs = dict(imgsz=self.imgsz, conf=self.conf if conf is None else float(conf),
                      iou=self.iou, verbose=False)
        kwargs["device"] = self.device
        res = self.model.predict(frame_bgr, **kwargs)
        if not res or res[0].boxes is None or len(res[0].boxes) == 0:
            return None
        xyxy = res[0].boxes.xyxy.cpu().numpy()
        confs = res[0].boxes.conf.cpu().numpy()
        k = int(np.argmax((xyxy[:, 2] - xyxy[:, 0]) * (xyxy[:, 3] - xyxy[:, 1])))
        return {
            "bbox": [float(v) for v in xyxy[k]],
            "confidence": float(confs[k]),
            "latency_ms": float((time.perf_counter() - t0) * 1000.0),
        }

    def warmup(self, frame_shape=(480, 640, 3)) -> None:
        try:
            self.model.predict(np.zeros(frame_shape, dtype=np.uint8), imgsz=self.imgsz,
                               conf=0.25, verbose=False, device=self.device)
        except Exception:
            pass


# ---------------------------------------------------------------------------
# 统一识别器
# ---------------------------------------------------------------------------
class GestureRecognizer:
    def __init__(self, model, classes, task_map, arch: str, img_size: int, mean, std,
                 crop_margin: float, device: torch.device, detector: HandDetector | None,
                 model_path: str, display_name: str = ""):
        self.model = model
        self.classes = list(classes)
        self.task_map = task_map
        self.arch = arch
        self.display_name = display_name or arch
        self.img_size = int(img_size)
        self.mean = list(mean)
        self.std = list(std)
        self.crop_margin = float(crop_margin)
        self.device = device
        self.detector = detector
        self.model_path = model_path

    @classmethod
    def load(cls, model: str | Path | None = None, detector: str | Path | None = "auto",
             device: str = "auto", conf: float = 0.15) -> "GestureRecognizer":
        """加载识别器。

        model: None / "realtime"（默认 MobileNetV2）/ "best"（EfficientNet-B0）/ 具体 .pth 路径
        detector: "auto"（默认 models/hand_detector14.pt）/ "none"（不使用检测器，整帧中心裁剪）/ 具体路径
        """
        labels_path = MODELS_DIR / "labels.json"
        labels = json.loads(labels_path.read_text(encoding="utf-8"))
        classes = labels["classes"]
        task_map = labels["task_map"]
        crop_margin = float(labels.get("crop_margin", 0.20))

        if model is None:
            mp = MODELS_DIR / MODEL_FILES["realtime"]
        else:
            key = str(model)
            if key in MODEL_FILES:
                mp = MODELS_DIR / MODEL_FILES[key]
            else:
                mp = Path(model)
        if not mp.is_file():
            raise FileNotFoundError(f"找不到模型文件：{mp}")
        with open(mp, "rb") as f:
            ckpt = torch.load(f, map_location="cpu", weights_only=False)
        arch = ckpt["arch"]
        classes = ckpt.get("classes", classes)
        net = build_model(arch, len(classes))
        net.load_state_dict(ckpt["state_dict"], strict=True)
        dev = torch.device("cuda" if (device == "auto" and torch.cuda.is_available()) else
                           ("cpu" if device == "auto" else device))
        net.to(dev).eval()

        det_obj = None
        if detector is None or str(detector).lower() == "auto":
            dp = MODELS_DIR / DEFAULT_DETECTOR
            if dp.is_file():
                det_obj = HandDetector(dp, conf=conf, device="auto" if device == "auto" else device)
            else:
                # 静默降级为整帧中心裁剪会让准确率大幅下降，必须显式提示
                print(
                    f"[recognizer] 警告：缺少手部检测权重 {dp}，已降级为整帧中心裁剪，"
                    "识别准确度会明显下降。请确认 gesture/models/hand_detector14.pt 已随仓库提交。",
                    flush=True,
                )
        elif str(detector).lower() != "none":
            dp = Path(detector)
            if not dp.is_file():
                raise FileNotFoundError(f"找不到手部检测器权重：{dp}")
            det_obj = HandDetector(dp, conf=conf, device="auto" if device == "auto" else device)

        return cls(
            model=net, classes=classes, task_map=task_map, arch=arch,
            img_size=int(ckpt["img_size"]), mean=list(ckpt["mean"]), std=list(ckpt["std"]),
            crop_margin=float(ckpt.get("crop_margin", crop_margin)), device=dev, detector=det_obj,
            model_path=str(mp.resolve()), display_name=str(ckpt.get("display_name", arch)),
        )

    def predict_probs(self, frame_bgr: np.ndarray, bbox=None) -> np.ndarray:
        """分类核心：传入 bbox 则按框裁剪 ROI；bbox=None 用整帧中心正方形区域。"""
        if bbox is None:
            roi = center_square_crop(frame_bgr)
        else:
            roi = crop_hand_roi(frame_bgr, bbox, margin=self.crop_margin)
        arr = preprocess_for_model(roi, self.img_size, self.mean, self.std)
        x = torch.from_numpy(arr).unsqueeze(0).to(self.device)
        with torch.inference_mode():
            logits = self.model(x)
            return torch.softmax(logits.float(), dim=1)[0].cpu().numpy()

    def recognize(self, frame_bgr: np.ndarray, bbox=None, use_detector: bool = True) -> dict:
        """识别一帧（BGR）。返回类别、置信度、语义动作、检测框、各阶段耗时。"""
        if frame_bgr is None or getattr(frame_bgr, "size", 0) == 0:
            raise ValueError("frame_bgr 为空")
        t0 = time.perf_counter()
        det_res = None
        if bbox is None and use_detector and self.detector is not None:
            det_res = self.detector.detect(frame_bgr)
            if det_res is None:
                return {
                    "label": None, "label_cn": "未检测到手", "group": "none",
                    "confidence": 0.0, "action": {"type": "none"}, "bbox": None,
                    "det_confidence": None, "probs": {},
                    "det_latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                    "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                }
            bbox = det_res["bbox"]

        probs = self.predict_probs(frame_bgr, bbox)
        idx = int(np.argmax(probs))
        label = self.classes[idx]
        meta = self.task_map.get(label, {})
        t = time.perf_counter()
        out = {
            "label": label,
            "label_cn": meta.get("display_cn", label),
            "group": meta.get("group", ""),
            "confidence": float(probs[idx]),
            "action": meta.get("action", {"type": "unknown"}),
            "bbox": [float(v) for v in bbox] if bbox is not None else None,
            "det_confidence": det_res["confidence"] if det_res else None,
            "probs": {c: float(probs[i]) for i, c in enumerate(self.classes)},
            "det_latency_ms": float(det_res["latency_ms"]) if det_res else 0.0,
            "latency_ms": round((t - t0) * 1000.0, 2),
        }
        return out

    def warmup(self, frame_shape=(480, 640, 3)) -> None:
        dummy = np.zeros(frame_shape, dtype=np.uint8)
        if self.detector is not None:
            self.detector.warmup(frame_shape)
        try:
            self.predict_probs(dummy, None)
        except Exception:
            pass

    @property
    def info(self) -> dict:
        return {
            "display_name": self.display_name,
            "arch": self.arch,
            "model_path": self.model_path,
            "num_classes": len(self.classes),
            "classes": self.classes,
            "img_size": self.img_size,
            "crop_margin": self.crop_margin,
            "device": str(self.device),
            "detector": "enabled" if self.detector is not None else "disabled",
        }


if __name__ == "__main__":
    import sys

    rec = GestureRecognizer.load()
    print("识别器信息:", json.dumps(rec.info, ensure_ascii=False, indent=2))
    if len(sys.argv) >= 2:
        img = cv2.imdecode(np.fromfile(sys.argv[1], dtype=np.uint8), cv2.IMREAD_COLOR)
        print(json.dumps(rec.recognize(img), ensure_ascii=False, indent=2))
