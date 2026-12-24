# -*- coding: utf-8 -*-
"""交接包内训练/评估脚本共用工具（路径、标签读写、图像读写、备份）。"""
from __future__ import annotations

import hashlib
import json
import shutil
import time
from pathlib import Path

import cv2
import numpy as np

TRAIN_DIR = Path(__file__).resolve().parent
PKG_ROOT = TRAIN_DIR.parent
CODE_DIR = PKG_ROOT / "code"
MODELS_DIR = PKG_ROOT / "models"
DATA_DIR = PKG_ROOT / "dataset"
PRETRAINED_DIR = PKG_ROOT / "pretrained"
RUNS_DIR = PKG_ROOT / "runs"
EVAL_DIR = PKG_ROOT / "eval"
DEFAULT_NEW_SAMPLES = PKG_ROOT / "新增素材"

IMG_EXTS = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}


def ensure_dir(p) -> Path:
    p = Path(p)
    p.mkdir(parents=True, exist_ok=True)
    return p


def load_labels(path=None) -> dict:
    p = Path(path) if path else MODELS_DIR / "labels.json"
    return json.loads(p.read_text(encoding="utf-8"))


def dump_json(obj, path) -> None:
    p = Path(path)
    ensure_dir(p.parent)
    p.write_text(json.dumps(obj, ensure_ascii=False, indent=2, default=_json_default), encoding="utf-8")


def _json_default(o):
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, np.ndarray):
        return o.tolist()
    if isinstance(o, Path):
        return str(o)
    raise TypeError(f"not JSON serializable: {type(o)}")


def imread_unicode(path, flags=cv2.IMREAD_COLOR):
    """支持中文路径的读图。"""
    try:
        data = np.fromfile(str(path), dtype=np.uint8)
        if data.size == 0:
            return None
        return cv2.imdecode(data, flags)
    except Exception:
        return None


def write_yolo_label(path, cls_id: int, bbox_px, width: float, height: float) -> None:
    x1, y1, x2, y2 = [float(v) for v in bbox_px]
    x1, x2 = max(0.0, min(width, x1)), max(0.0, min(width, x2))
    y1, y2 = max(0.0, min(height, y1)), max(0.0, min(height, y2))
    if x2 < x1:
        x1, x2 = x2, x1
    if y2 < y1:
        y1, y2 = y2, y1
    cx, cy = (x1 + x2) / 2.0 / width, (y1 + y2) / 2.0 / height
    bw, bh = (x2 - x1) / width, (y2 - y1) / height
    p = Path(path)
    ensure_dir(p.parent)
    p.write_text(f"{int(cls_id)} {cx:.6f} {cy:.6f} {bw:.6f} {bh:.6f}\n", encoding="utf-8")


def parse_yolo_label(path, img_w: int, img_h: int):
    """解析 YOLO txt，返回 (cls_id, [x1,y1,x2,y2] 像素) 或 None；多框时取面积最大的框。"""
    p = Path(path)
    if not p.is_file():
        return None
    best = None
    for ln in p.read_text(encoding="utf-8", errors="replace").splitlines():
        parts = ln.split()
        if len(parts) < 5:
            continue
        try:
            cls = int(float(parts[0]))
            cx, cy, bw, bh = [float(v) for v in parts[1:5]]
        except Exception:
            continue
        if bw <= 0 or bh <= 0:
            continue
        x1, y1 = (cx - bw / 2) * img_w, (cy - bh / 2) * img_h
        x2, y2 = (cx + bw / 2) * img_w, (cy + bh / 2) * img_h
        x1, x2 = max(0.0, min(float(img_w), x1)), max(0.0, min(float(img_w), x2))
        y1, y2 = max(0.0, min(float(img_h), y1)), max(0.0, min(float(img_h), y2))
        area = (x2 - x1) * (y2 - y1)
        if area < 1:
            continue
        if best is None or area > best[0]:
            best = (area, cls, [x1, y1, x2, y2])
    return (best[1], best[2]) if best else None


def backup_existing(target: Path, backup_root: Path | None = None) -> Path | None:
    """覆盖 models/ 下旧模型前先备份到 models/_backup/<timestamp>/。"""
    target = Path(target)
    if not target.is_file():
        return None
    broot = Path(backup_root) if backup_root else MODELS_DIR / "_backup"
    dst_dir = ensure_dir(broot / time.strftime("%Y%m%d_%H%M%S"))
    dst = dst_dir / target.name
    shutil.copy2(target, dst)
    return dst


def stable_hash_float(text: str) -> float:
    h = hashlib.md5(text.encode("utf-8")).hexdigest()[:8]
    return int(h, 16) / float(0xFFFFFFFF)
