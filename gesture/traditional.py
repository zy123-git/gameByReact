# -*- coding: utf-8 -*-
"""传统手势分类模型（HOG + LBP + SVM / 随机森林）的实时推理封装。

仅用于独立手势面板的「演示对比」：
- 游戏识别固定使用最优的 MobileNetV2（realtime），不受面板模型切换影响；
- 传统模型复用游戏侧 YOLOv8n 手部检测框（不重复检测），按与训练/离线评估完全一致的
  流程裁剪 96×96 灰度 ROI 并提取 HOG(4356 维) + LBP(944 维) = 5300 维特征；
- SVM 无概率输出，使用 decision_function 经固定温度 Softmax 转成可读的置信度展示；
  随机森林直接使用 predict_proba。两者仅作演示，不参与游戏逻辑。
"""
from __future__ import annotations

import json
import time
from pathlib import Path

import cv2
import joblib
import numpy as np
from skimage.feature import hog, local_binary_pattern

from recognizer import crop_hand_roi

BASE_DIR = Path(__file__).resolve().parent
MODELS_DIR = BASE_DIR / "models"

TRADITIONAL_MODELS = {
    "svm_rbf": {
        "file": "traditional/svm_rbf/model.joblib",
        "display_name": "传统 HOG+LBP+SVM（RBF）",
    },
    "random_forest": {
        "file": "traditional/random_forest/model.joblib",
        "display_name": "传统 HOG+LBP+随机森林",
    },
}

# SVM 的 decision_function 无概率语义，用 Softmax(decision / T) 映射为可读置信度。
# T=0.4 时在本项目 18 类测试样本上，正确分类样本置信度中位数约 0.92，便于面板展示。
SVM_SOFTMAX_TEMPERATURE = 0.4
IMG_SIZE = 96


def traditional_model_path(model_key: str) -> Path:
    meta = TRADITIONAL_MODELS.get(model_key)
    if meta is None:
        raise ValueError(f"未知传统模型: {model_key}")
    return MODELS_DIR / meta["file"]


def extract_feature(gray: np.ndarray, img_size: int = IMG_SIZE) -> np.ndarray:
    """对 96×96 灰度手部 ROI 提取 HOG + LBP 特征（与训练脚本 traditional_baseline.py 一致）。"""
    hog_feat = hog(
        gray,
        orientations=9,
        pixels_per_cell=(8, 8),
        cells_per_block=(2, 2),
        block_norm="L2-Hys",
        feature_vector=True,
    )
    lbp = local_binary_pattern(gray, P=8, R=1, method="uniform")
    # 4×4 空间网格 LBP 直方图（每个网格 59 bins，归一化）
    grid = 4
    h, w = lbp.shape
    cells = []
    for i in range(grid):
        for j in range(grid):
            patch = lbp[i * h // grid:(i + 1) * h // grid, j * w // grid:(j + 1) * w // grid]
            hist, _ = np.histogram(patch, bins=np.arange(0, 60), density=False)
            cells.append(hist.astype(np.float32) / max(1, patch.size))
    return np.concatenate([hog_feat.astype(np.float32), np.concatenate(cells)]).astype(np.float32)


class TraditionalGestureRecognizer:
    """与 GestureRecognizer 的推理输出协议保持一致的轻量封装（不包含手部检测器）。"""

    def __init__(
        self,
        model,
        model_key: str,
        classes: list[str],
        task_map: dict,
        crop_margin: float,
        model_path: Path,
        display_name: str,
    ):
        self.model = model
        self.model_key = model_key
        self.classes = list(classes)
        self.task_map = task_map
        self.crop_margin = float(crop_margin)
        self.model_path = str(model_path)
        self.display_name = display_name
        self.kind = "traditional"
        self.device = "cpu"
        self.arch = model_key
        self.img_size = IMG_SIZE
        # 接口兼容：传统模型复用主流程的检测框，不持有独立检测器
        self.detector = None

    @classmethod
    def load(cls, model_key: str) -> "TraditionalGestureRecognizer":
        meta = TRADITIONAL_MODELS.get(model_key)
        if meta is None:
            raise ValueError(f"未知传统模型: {model_key}")
        path = traditional_model_path(model_key)
        if not path.is_file():
            raise FileNotFoundError(f"找不到传统模型文件：{path}")
        labels = json.loads((MODELS_DIR / "labels.json").read_text(encoding="utf-8"))
        model = joblib.load(path)
        return cls(
            model=model,
            model_key=model_key,
            classes=labels["classes"],
            task_map=labels["task_map"],
            crop_margin=float(labels.get("crop_margin", 0.20)),
            model_path=path,
            display_name=meta["display_name"],
        )

    def warmup(self, frame_shape=(480, 640, 3)) -> None:
        """传统模型无 GPU 预热需求；首次推理已在加载后足够快（joblib 已反序列化）。"""
        return None

    def predict_probs(self, frame_bgr: np.ndarray, bbox) -> np.ndarray:
        roi = crop_hand_roi(frame_bgr, bbox, margin=self.crop_margin)
        roi = cv2.resize(roi, (self.img_size, self.img_size), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        feat = extract_feature(gray, self.img_size).reshape(1, -1)

        probs = None
        if hasattr(self.model, "predict_proba"):
            try:
                probs = np.asarray(self.model.predict_proba(feat)[0], dtype=np.float32)
            except Exception:
                probs = None
        if probs is None:
            margins = np.asarray(self.model.decision_function(feat), dtype=np.float32)
            if margins.ndim > 1:
                margins = margins[0]
            z = margins / SVM_SOFTMAX_TEMPERATURE
            z -= float(z.max())
            ex = np.exp(z)
            probs = (ex / float(ex.sum())).astype(np.float32)

        # 若分类器 classes_ 不是 0..N-1 的连续排序，按类别索引重新对齐到 labels 顺序
        classes_attr = getattr(self.model, "classes_", None)
        if classes_attr is not None and len(classes_attr) == len(self.classes):
            if not np.array_equal(np.asarray(classes_attr), np.arange(len(self.classes))):
                aligned = np.zeros(len(self.classes), dtype=np.float32)
                for src_idx, cls_idx in enumerate(classes_attr):
                    if isinstance(cls_idx, (int, np.integer)) and 0 <= int(cls_idx) < len(aligned):
                        aligned[int(cls_idx)] = probs[src_idx]
                probs = aligned
        return probs

    def recognize(self, frame_bgr: np.ndarray, bbox=None, use_detector: bool = True) -> dict:
        """用主流程检测到的 bbox 分类；bbox 为空时返回「未检测到手」。"""
        t0 = time.perf_counter()
        if bbox is None:
            return {
                "label": None,
                "label_cn": "未检测到手",
                "group": "none",
                "confidence": 0.0,
                "action": {"type": "none"},
                "bbox": None,
                "det_confidence": None,
                "probs": {},
                "det_latency_ms": 0.0,
                "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
            }
        probs = self.predict_probs(frame_bgr, bbox)
        idx = int(np.argmax(probs))
        label = self.classes[idx]
        meta = self.task_map.get(label, {})
        return {
            "label": label,
            "label_cn": meta.get("display_cn", label),
            "group": meta.get("group", ""),
            "confidence": float(probs[idx]),
            "action": meta.get("action", {"type": "unknown"}),
            "bbox": [float(v) for v in bbox],
            "det_confidence": None,
            "probs": {c: float(probs[i]) for i, c in enumerate(self.classes)},
            "det_latency_ms": 0.0,
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        }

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
            "device": self.device,
            "detector": "disabled",
        }
