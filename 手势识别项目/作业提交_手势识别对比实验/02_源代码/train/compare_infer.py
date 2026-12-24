# -*- coding: utf-8 -*-
"""同图对比演示：传统方法（SVM / 随机森林）与深度方法（MobileNetV2 / ResNet18）。

用法（交接包根目录）：
  python train/compare_infer.py --test-index 0
  python train/compare_infer.py --image path/to/image.jpg --bbox x1 y1 x2 y2
"""
from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

import cv2
import joblib
import numpy as np
import torch

from dataset_utils import CODE_DIR, DATA_DIR, MODELS_DIR, RUNS_DIR, imread_unicode, load_labels
from traditional_infer import load_test_row, predict_traditional

if str(CODE_DIR) not in sys.path:
    sys.path.insert(0, str(CODE_DIR))
from recognizer import build_model, crop_hand_roi, preprocess_for_model  # noqa: E402


def predict_deep(ckpt_path: Path, image_bgr: np.ndarray, bbox, margin: float, classes, device):
    ckpt = torch.load(str(ckpt_path), map_location="cpu", weights_only=False)
    model = build_model(ckpt["arch"], len(ckpt.get("classes", classes)))
    model.load_state_dict(ckpt["state_dict"], strict=True)
    model.to(device).eval()
    img_size = int(ckpt["img_size"])
    mean, std = list(ckpt["mean"]), list(ckpt["std"])

    t0 = time.perf_counter()
    roi = crop_hand_roi(image_bgr, bbox, margin=margin)
    arr = preprocess_for_model(roi, img_size, mean, std)
    x = torch.from_numpy(arr).unsqueeze(0).to(device)
    with torch.inference_mode():
        if device.type == "cuda":
            torch.cuda.synchronize()
        logits = model(x)
        probs = torch.softmax(logits, dim=1)[0]
        conf, pred = torch.max(probs, dim=0)
        if device.type == "cuda":
            torch.cuda.synchronize()
    latency_ms = (time.perf_counter() - t0) * 1000.0
    return {
        "pred_idx": int(pred.item()),
        "pred_label": classes[int(pred.item())],
        "score": round(float(conf.item()), 4),
        "latency_ms": round(latency_ms, 3),
    }


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--image", type=Path, default=None)
    ap.add_argument("--bbox", nargs=4, type=float, default=None, metavar=("X1", "Y1", "X2", "Y2"))
    ap.add_argument("--test-index", type=int, default=0)
    ap.add_argument("--data", type=Path, default=DATA_DIR)
    ap.add_argument("--labels", type=Path, default=MODELS_DIR / "labels.json")
    args = ap.parse_args()

    info = load_labels(args.labels)
    classes = info["classes"]
    margin = float(info.get("crop_margin", 0.20))
    data_dir = args.data.resolve()

    true_label = None
    bbox = args.bbox
    image_path = args.image
    if image_path is None:
        row = load_test_row(args.test_index, data_dir)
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

    print(f"图片: {image_path}")
    print(f"真实标签: {true_label or '未知'}")
    print("-" * 78)
    print(f"{'方法':<10}{'模型':<26}{'预测类别':<18}{'分数':>8}{'耗时(ms)':>10}")
    print("-" * 78)

    rows = []
    for name in ["svm_rbf", "random_forest"]:
        mp = RUNS_DIR / "traditional" / name / "model.joblib"
        if not mp.is_file():
            continue
        model = joblib.load(mp)
        res = predict_traditional(model, img, bbox, margin, 96, classes)
        res.update({"method": "传统", "model": "HOG+LBP + " + ("SVM(RBF)" if name == "svm_rbf" else "RandomForest")})
        rows.append(res)

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    for arch, display in [("mobilenet_v2", "MobileNetV2（迁移）"), ("resnet18", "ResNet18（迁移）")]:
        cp = RUNS_DIR / "classifier" / arch / "best.pth"
        if not cp.is_file():
            continue
        ck = torch.load(str(cp), map_location="cpu", weights_only=False)
        if len(ck.get("classes", [])) != len(classes):
            continue
        res = predict_deep(cp, img, bbox, margin, classes, device)
        res.update({"method": "深度", "model": display})
        rows.append(res)

    for r in rows:
        label = r["pred_label"]
        label_cn = info.get("task_map", {}).get(label, {}).get("display_cn", label)
        score = "-" if r["score"] is None else f"{r['score']:.4f}"
        print(f"{r['method']:<10}{r['model']:<26}{label + ' / ' + label_cn:<18}{score:>8}{r['latency_ms']:>10.2f}")
    print("-" * 78)
    print("注：传统 SVM 分数为 decision_function 最大间隔（非概率）；随机森林/深度模型为概率。")


if __name__ == "__main__":
    main()
