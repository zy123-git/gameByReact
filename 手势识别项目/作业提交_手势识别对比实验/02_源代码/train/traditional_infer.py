# -*- coding: utf-8 -*-
"""传统方法（HOG+LBP + SVM / 随机森林）单张图片推理演示。

用法（交接包根目录）：
  python train/traditional_infer.py --image dataset/images/xxx.jpg --bbox x1 y1 x2 y2
  python train/traditional_infer.py --test-index 0            # 用测试集第 0 张（自动读取标注框）
  python train/traditional_infer.py --test-index 0 --model random_forest
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import cv2
import joblib
import numpy as np
import pandas as pd

from dataset_utils import CODE_DIR, DATA_DIR, MODELS_DIR, RUNS_DIR, imread_unicode, load_labels

if str(CODE_DIR) not in sys.path:
    sys.path.insert(0, str(CODE_DIR))
from recognizer import crop_hand_roi  # noqa: E402
from traditional_baseline import extract_feature  # noqa: E402


def load_test_row(index: int, data_dir: Path):
    df = pd.read_csv(data_dir / "splits.csv", encoding="utf-8", dtype={"label": str})
    test_df = df[df["split"] == "test"].reset_index(drop=True)
    r = test_df.iloc[index]
    return {
        "image": data_dir / r["rel_path"],
        "bbox": [float(r["x1"]), float(r["y1"]), float(r["x2"]), float(r["y2"])],
        "true_label": r["label"],
    }


def predict_traditional(model, image_bgr: np.ndarray, bbox, margin: float, img_size: int, classes):
    t0 = time.perf_counter()
    roi = crop_hand_roi(image_bgr, bbox, margin=margin)
    roi = cv2.resize(roi, (img_size, img_size), interpolation=cv2.INTER_AREA)
    gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
    feat = extract_feature(gray, img_size).reshape(1, -1)
    pred = int(model.predict(feat)[0])
    latency_ms = (time.perf_counter() - t0) * 1000.0
    score = None
    if hasattr(model, "predict_proba"):
        proba = model.predict_proba(feat)[0]
        score = float(np.max(proba))
    elif hasattr(model, "decision_function"):
        df = np.asarray(model.decision_function(feat))
        score = float(np.max(df) if df.ndim > 1 else abs(float(df)))
    return {
        "pred_idx": pred,
        "pred_label": classes[pred],
        "score": None if score is None else round(score, 4),
        "latency_ms": round(latency_ms, 3),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="svm_rbf", help="svm_rbf / random_forest 或 model.joblib 路径")
    ap.add_argument("--image", type=Path, default=None)
    ap.add_argument("--bbox", nargs=4, type=float, default=None, metavar=("X1", "Y1", "X2", "Y2"))
    ap.add_argument("--test-index", type=int, default=None, help="使用测试集第 N 张及标注框")
    ap.add_argument("--data", type=Path, default=DATA_DIR)
    ap.add_argument("--labels", type=Path, default=MODELS_DIR / "labels.json")
    ap.add_argument("--img-size", type=int, default=96)
    args = ap.parse_args()

    info = load_labels(args.labels)
    classes = info["classes"]
    margin = float(info.get("crop_margin", 0.20))
    data_dir = args.data.resolve()

    true_label = None
    bbox = args.bbox
    image_path = args.image
    if args.test_index is not None:
        row = load_test_row(args.test_index, data_dir)
        image_path = row["image"]
        bbox = row["bbox"]
        true_label = row["true_label"]
    if image_path is None:
        row = load_test_row(0, data_dir)
        image_path, bbox, true_label = row["image"], row["bbox"], row["true_label"]
    image_path = Path(image_path)
    if not image_path.is_absolute():
        image_path = (data_dir.parent / image_path).resolve()
    img = imread_unicode(image_path)
    if img is None:
        raise RuntimeError(f"图片读取失败: {image_path}")
    if bbox is None:
        h, w = img.shape[:2]
        bbox = [0.0, 0.0, float(w), float(h)]

    model_path = Path(args.model)
    if not model_path.is_file():
        model_path = RUNS_DIR / "traditional" / args.model / "model.joblib"
    if not model_path.is_file():
        raise FileNotFoundError(f"找不到模型: {model_path}")
    model = joblib.load(model_path)

    res = predict_traditional(model, img, bbox, margin, args.img_size, classes)
    res.update({
        "method": "traditional",
        "model": model_path.parent.name,
        "image": str(image_path),
        "true_label": true_label,
        "label_cn": info.get("task_map", {}).get(res["pred_label"], {}).get("display_cn", res["pred_label"]),
    })
    print(json.dumps(res, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
