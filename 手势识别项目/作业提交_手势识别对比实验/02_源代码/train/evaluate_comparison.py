# -*- coding: utf-8 -*-
"""在统一测试集上评估并对比传统方法与深度学习方法。

输出：
  runs/comparison/comparison.json  全量指标
  runs/comparison/comparison.csv   汇总表
  runs/comparison/comparison.md    Markdown 对比表
  runs/comparison/comparison.png   准确率 / 耗时 / 模型大小 对比图
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import cv2
import joblib
import numpy as np
import pandas as pd
import torch
from sklearn.metrics import accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support
from tqdm import tqdm

from dataset_utils import CODE_DIR, DATA_DIR, MODELS_DIR, RUNS_DIR, dump_json, ensure_dir, imread_unicode, load_labels

if str(CODE_DIR) not in sys.path:
    sys.path.insert(0, str(CODE_DIR))
from recognizer import build_model, crop_hand_roi, preprocess_for_model  # noqa: E402
from traditional_baseline import extract_feature, setup_plt  # noqa: E402


def compute_metrics(y_true, y_pred, classes):
    acc = float(accuracy_score(y_true, y_pred))
    macro_f1 = float(f1_score(y_true, y_pred, average="macro", zero_division=0))
    prec, rec, f1, sup = precision_recall_fscore_support(
        y_true, y_pred, labels=list(range(len(classes))), zero_division=0)
    cm = confusion_matrix(y_true, y_pred, labels=list(range(len(classes))))
    per_class = {
        c: {"precision": float(prec[i]), "recall": float(rec[i]), "f1": float(f1[i]), "support": int(sup[i])}
        for i, c in enumerate(classes)
    }
    return acc, macro_f1, per_class, cm


def eval_traditional(name, model_path: Path, test_df, images, classes, margin, img_size):
    model = joblib.load(model_path)
    y_true = test_df["label_idx"].to_numpy(dtype=np.int64)
    y_pred = []
    times = []
    for img, r in zip(images, test_df.itertuples(index=False)):
        t0 = time.perf_counter()
        roi = crop_hand_roi(img, [r.x1, r.y1, r.x2, r.y2], margin=margin)
        roi = cv2.resize(roi, (img_size, img_size), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY)
        feat = extract_feature(gray, img_size).reshape(1, -1)
        pred = int(model.predict(feat)[0])
        times.append((time.perf_counter() - t0) * 1000.0)
        y_pred.append(pred)
    y_pred = np.asarray(y_pred)
    acc, macro_f1, per_class, cm = compute_metrics(y_true, y_pred, classes)
    return {
        "method": "traditional", "model": name,
        "display_name": "HOG+LBP + SVM(RBF)" if name == "svm_rbf" else "HOG+LBP + RandomForest",
        "accuracy": acc, "macro_f1": macro_f1,
        "infer_ms_per_image": float(np.mean(times)),
        "infer_ms_std": float(np.std(times)),
        "model_size_mb": round(model_path.stat().st_size / 1024 / 1024, 3),
        "per_class": per_class, "confusion_matrix": cm.tolist(),
    }


def eval_deep(arch, ckpt_path: Path, test_df, images, classes, margin):
    ckpt = torch.load(str(ckpt_path), map_location="cpu", weights_only=False)
    model = build_model(ckpt["arch"], len(classes))
    model.load_state_dict(ckpt["state_dict"], strict=True)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    model.to(device).eval()
    img_size = int(ckpt["img_size"])
    mean, std = list(ckpt["mean"]), list(ckpt["std"])

    # warmup
    dummy = np.zeros((256, 256, 3), dtype=np.uint8)
    arr = preprocess_for_model(dummy, img_size, mean, std)
    with torch.inference_mode():
        for _ in range(5):
            _ = model(torch.from_numpy(arr).unsqueeze(0).to(device))
    if device.type == "cuda":
        torch.cuda.synchronize()

    y_true = test_df["label_idx"].to_numpy(dtype=np.int64)
    y_pred = []
    times = []
    with torch.inference_mode():
        for img, r in zip(images, test_df.itertuples(index=False)):
            if device.type == "cuda":
                torch.cuda.synchronize()
            t0 = time.perf_counter()
            roi = crop_hand_roi(img, [r.x1, r.y1, r.x2, r.y2], margin=margin)
            arr = preprocess_for_model(roi, img_size, mean, std)
            x = torch.from_numpy(arr).unsqueeze(0).to(device)
            logits = model(x)
            pred = int(logits.argmax(1).item())
            if device.type == "cuda":
                torch.cuda.synchronize()
            times.append((time.perf_counter() - t0) * 1000.0)
            y_pred.append(pred)
    y_pred = np.asarray(y_pred)
    acc, macro_f1, per_class, cm = compute_metrics(y_true, y_pred, classes)
    return {
        "method": "deep", "model": arch,
        "display_name": str(ckpt.get("display_name", arch)),
        "accuracy": acc, "macro_f1": macro_f1,
        "infer_ms_per_image": float(np.mean(times)),
        "infer_ms_std": float(np.std(times)),
        "model_size_mb": round(ckpt_path.stat().st_size / 1024 / 1024, 3),
        "params": int(sum(p.numel() for p in model.parameters())),
        "device": str(device),
        "per_class": per_class, "confusion_matrix": cm.tolist(),
    }


def plot_comparison(rows, path):
    plt = setup_plt()
    names = [r["short"] for r in rows]
    fig, axes = plt.subplots(1, 3, figsize=(15, 4.2), dpi=150)
    colors = ["#4C78A8" if r["method"] == "traditional" else "#F58518" for r in rows]

    ax = axes[0]
    acc = [r["accuracy"] * 100 for r in rows]
    mf1 = [r["macro_f1"] * 100 for r in rows]
    x = np.arange(len(names)); w = 0.38
    ax.bar(x - w / 2, acc, w, label="测试准确率", color=colors, alpha=0.95)
    ax.bar(x + w / 2, mf1, w, label="宏 F1", color=colors, alpha=0.55)
    for i, v in enumerate(acc):
        ax.text(i - w / 2, v + 0.6, f"{v:.1f}", ha="center", fontsize=7)
    ax.set_ylim(0, 108); ax.set_xticks(x); ax.set_xticklabels(names, fontsize=7, rotation=15)
    ax.set_ylabel("百分比 (%)"); ax.set_title("准确率 / 宏 F1"); ax.grid(axis="y", alpha=0.3); ax.legend(fontsize=7)

    ax = axes[1]
    ms = [r["infer_ms_per_image"] for r in rows]
    ax.bar(x, ms, color=colors)
    for i, v in enumerate(ms):
        ax.text(i, v + max(ms) * 0.02, f"{v:.2f}", ha="center", fontsize=7)
    ax.set_xticks(x); ax.set_xticklabels(names, fontsize=7, rotation=15)
    ax.set_ylabel("ms / 张"); ax.set_title("单张识别耗时（内存图，不含读盘）"); ax.grid(axis="y", alpha=0.3)

    ax = axes[2]
    sz = [r["model_size_mb"] for r in rows]
    ax.bar(x, sz, color=colors)
    for i, v in enumerate(sz):
        ax.text(i, v + max(sz) * 0.02, f"{v:.2f}", ha="center", fontsize=7)
    ax.set_xticks(x); ax.set_xticklabels(names, fontsize=7, rotation=15)
    ax.set_ylabel("MB"); ax.set_title("模型文件大小"); ax.grid(axis="y", alpha=0.3)

    fig.suptitle("手势识别：传统方法 vs 深度学习方法（统一测试集）", fontsize=12)
    fig.tight_layout(); fig.savefig(path); plt.close(fig)


def main() -> None:
    info = load_labels()
    classes = info["classes"]
    margin = float(info.get("crop_margin", 0.20))
    df = pd.read_csv(DATA_DIR / "splits.csv", encoding="utf-8", dtype={"label": str})
    for c in ["x1", "y1", "x2", "y2"]:
        df[c] = df[c].astype(float)
    test_df = df[df["split"] == "test"].reset_index(drop=True)
    print(f"统一测试集：{len(test_df)} 张，{len(classes)} 类")

    images = []
    for r in tqdm(test_df.itertuples(index=False), total=len(test_df), desc="预加载测试集原图", ncols=80):
        img = imread_unicode(DATA_DIR / r.rel_path)
        if img is None:
            raise RuntimeError(f"读取失败: {r.rel_path}")
        images.append(img)

    out_dir = ensure_dir(RUNS_DIR / "comparison")
    rows = []

    # 传统方法
    for name in ["svm_rbf", "random_forest"]:
        mp = RUNS_DIR / "traditional" / name / "model.joblib"
        if mp.is_file():
            res = eval_traditional(name, mp, test_df, images, classes, margin, 96)
            rows.append(res)
            print(f"[traditional/{name}] acc={res['accuracy']:.4f} macro_f1={res['macro_f1']:.4f} "
                  f"infer={res['infer_ms_per_image']:.2f}ms size={res['model_size_mb']:.2f}MB")

    # 深度方法
    for arch in ["mobilenet_v2", "resnet18", "efficientnet_b0"]:
        cp = RUNS_DIR / "classifier" / arch / "best.pth"
        if not cp.is_file():
            continue
        # 只有类别数一致时才评估（避免旧 14 类模型混入）
        ck = torch.load(str(cp), map_location="cpu", weights_only=False)
        if len(ck.get("classes", [])) != len(classes):
            print(f"[skip] {arch} 类别数 {len(ck.get('classes', []))} != {len(classes)}，跳过")
            continue
        res = eval_deep(arch, cp, test_df, images, classes, margin)
        rows.append(res)
        print(f"[deep/{arch}] acc={res['accuracy']:.4f} macro_f1={res['macro_f1']:.4f} "
              f"infer={res['infer_ms_per_image']:.2f}ms size={res['model_size_mb']:.2f}MB")

    short_names = {
        "svm_rbf": "HOG+LBP\nSVM",
        "random_forest": "HOG+LBP\n随机森林",
        "mobilenet_v2": "MobileNetV2",
        "resnet18": "ResNet18",
        "efficientnet_b0": "EfficientNet-B0",
    }
    for r in rows:
        r["short"] = short_names.get(r["model"], r["model"])
        # 补充训练耗时（若存在对应 metrics.json）
        if r["method"] == "traditional":
            mj = RUNS_DIR / "traditional" / r["model"] / "metrics.json"
        else:
            mj = RUNS_DIR / "classifier" / r["model"] / "metrics.json"
        if mj.is_file():
            m = json.loads(mj.read_text(encoding="utf-8"))
            r["train_time_s"] = m.get("train_time_s")
            r["train_total_time_s"] = (m.get("train_time_s", 0) or 0) + (m.get("feature_extract_time_s", 0) or 0)
            r["feature_ms_per_image"] = m.get("feature_ms_per_image")
            r["epochs_run"] = m.get("epochs_run")
            r["best_epoch"] = m.get("best_epoch")
            r["params"] = m.get("params", r.get("params"))

    dump_json({"test_size": int(len(test_df)), "classes": classes, "results": rows}, out_dir / "comparison.json")

    table_rows = []
    for r in rows:
        table_rows.append({
            "方法": r["method"], "模型": r["display_name"],
            "测试准确率(%)": round(r["accuracy"] * 100, 2),
            "宏F1(%)": round(r["macro_f1"] * 100, 2),
            "单张耗时(ms)": round(r["infer_ms_per_image"], 2),
            "模型大小(MB)": round(r["model_size_mb"], 2),
            "训练耗时(s)": r.get("train_time_s"),
            "参数量": r.get("params"),
        })
    table = pd.DataFrame(table_rows)
    table.to_csv(out_dir / "comparison.csv", index=False, encoding="utf-8-sig")
    cols = list(table.columns)
    lines = ["# 统一测试集对比结果", "", "| " + " | ".join(cols) + " |",
             "| " + " | ".join(["---"] * len(cols)) + " |"]
    for row in table_rows:
        lines.append("| " + " | ".join(str(row[c]) for c in cols) + " |")
    (out_dir / "comparison.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    plot_comparison(rows, out_dir / "comparison.png")
    print("\n对比结果已保存到：", out_dir)
    print(table.to_string(index=False))


if __name__ == "__main__":
    main()
