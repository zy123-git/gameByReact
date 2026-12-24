# -*- coding: utf-8 -*-
"""传统方法基线：HOG + LBP 手工特征 + SVM / 随机森林。

流程：
  1. 按 splits.csv 的 bbox 裁剪手部 ROI（与深度方法完全相同的裁剪逻辑）
  2. 灰度化并缩放到 96×96
  3. 提取 HOG（9 方向、8×8 cell、2×2 block）+ LBP（uniform, P=8,R=1, 4×4 空间直方图）
  4. 训练两个分类器：
       - SVM：StandardScaler + PCA(256) + SVC(RBF)
       - RandomForest：200 棵树
  5. 在统一测试集上评估准确率 / 宏 F1 / 单张耗时 / 模型大小，并保存到 runs/traditional/

用法（交接包根目录）：
  python train/traditional_baseline.py
  python train/traditional_baseline.py --pca-components 256 --rf-trees 200
"""
from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import cv2
import joblib
import numpy as np
import pandas as pd
from skimage.feature import hog, local_binary_pattern
from sklearn.decomposition import PCA
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import (
    accuracy_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_recall_fscore_support,
)
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from tqdm import tqdm

from dataset_utils import CODE_DIR, DATA_DIR, MODELS_DIR, RUNS_DIR, dump_json, ensure_dir, imread_unicode, load_labels
import sys

if str(CODE_DIR) not in sys.path:
    sys.path.insert(0, str(CODE_DIR))
from recognizer import crop_hand_roi  # noqa: E402


def setup_plt():
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False
    return plt


def plot_cm(cm, classes, title, path):
    plt = setup_plt()
    n = len(classes)
    side = max(7.0, 0.45 * n + 2.5)
    fig, ax = plt.subplots(figsize=(side, side * 0.86), dpi=140)
    im = ax.imshow(cm, cmap="Blues")
    ax.set_xticks(range(n)); ax.set_yticks(range(n))
    ax.set_xticklabels(classes, rotation=45, ha="right", fontsize=7)
    ax.set_yticklabels(classes, fontsize=7)
    ax.set_xlabel("预测类别"); ax.set_ylabel("真实类别"); ax.set_title(title, fontsize=10)
    th = cm.max() / 2 if cm.size and cm.max() > 0 else 0
    for i in range(n):
        for j in range(n):
            if cm[i, j] > 0:
                ax.text(j, i, str(int(cm[i, j])), ha="center", va="center", fontsize=6,
                        color="white" if cm[i, j] > th else "black")
    fig.colorbar(im, ax=ax, fraction=0.046, pad=0.04)
    fig.tight_layout(); fig.savefig(path); plt.close(fig)


def extract_feature(gray: np.ndarray, img_size: int = 96) -> np.ndarray:
    """对 96×96 灰度手部 ROI 提取 HOG + LBP 特征。"""
    hog_feat = hog(
        gray, orientations=9, pixels_per_cell=(8, 8), cells_per_block=(2, 2),
        block_norm="L2-Hys", feature_vector=True,
    )
    lbp = local_binary_pattern(gray, P=8, R=1, method="uniform")
    # 4×4 空间网格 LBP 直方图（59 bins / cell）
    g = 4
    h, w = lbp.shape
    cells = []
    for i in range(g):
        for j in range(g):
            patch = lbp[i * h // g:(i + 1) * h // g, j * w // g:(j + 1) * w // g]
            hist, _ = np.histogram(patch, bins=np.arange(0, 60), density=False)
            hist = hist.astype(np.float32) / max(1, patch.size)
            cells.append(hist)
    return np.concatenate([hog_feat.astype(np.float32), np.concatenate(cells)]).astype(np.float32)


def preload_rois(df: pd.DataFrame, data_dir: Path, margin: float, img_size: int):
    """预加载 BGR 手部 ROI（与深度方法一致），返回灰度特征图列表与耗时。"""
    grays = []
    t0 = time.perf_counter()
    for r in tqdm(df.itertuples(index=False), total=len(df), desc="读取并裁剪手部 ROI", ncols=80, leave=False):
        img = imread_unicode(data_dir / r.rel_path)
        if img is None:
            raise RuntimeError(f"图片读取失败: {data_dir / r.rel_path}")
        roi = crop_hand_roi(img, [r.x1, r.y1, r.x2, r.y2], margin=margin)
        roi = cv2.resize(roi, (img_size, img_size), interpolation=cv2.INTER_AREA)
        grays.append(cv2.cvtColor(roi, cv2.COLOR_BGR2GRAY))
    return grays, time.perf_counter() - t0


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=DATA_DIR)
    ap.add_argument("--labels", type=Path, default=MODELS_DIR / "labels.json")
    ap.add_argument("--out", type=Path, default=RUNS_DIR / "traditional")
    ap.add_argument("--img-size", type=int, default=96)
    ap.add_argument("--pca-components", type=int, default=256)
    ap.add_argument("--rf-trees", type=int, default=200)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    data_dir = args.data.resolve()
    info = load_labels(args.labels)
    classes = info["classes"]
    num_classes = len(classes)
    margin = float(info.get("crop_margin", 0.20))
    df = pd.read_csv(data_dir / "splits.csv", encoding="utf-8", dtype={"label": str, "source": str, "derived": str})
    for c in ["x1", "y1", "x2", "y2"]:
        df[c] = df[c].astype(float)
    train_df = df[df["split"] == "train"].reset_index(drop=True)
    val_df = df[df["split"] == "val"].reset_index(drop=True)
    test_df = df[df["split"] == "test"].reset_index(drop=True)

    print(f"数据集：{len(df)} 张，train={len(train_df)} val={len(val_df)} test={len(test_df)}，类别数={num_classes}")

    # 预加载 ROI（灰度）
    tr_rois, tr_load_s = preload_rois(train_df, data_dir, margin, args.img_size)
    va_rois, va_load_s = preload_rois(val_df, data_dir, margin, args.img_size)
    te_rois, te_load_s = preload_rois(test_df, data_dir, margin, args.img_size)

    # 特征提取（记录耗时，用于统计单张特征耗时）
    def build_features(rois, name):
        t0 = time.perf_counter()
        feats = [extract_feature(g, args.img_size) for g in tqdm(rois, desc=f"提取 HOG+LBP 特征 ({name})", ncols=80, leave=False)]
        dt = time.perf_counter() - t0
        return np.stack(feats), dt

    X_train, tr_feat_s = build_features(tr_rois, "train")
    X_val, va_feat_s = build_features(va_rois, "val")
    X_test, te_feat_s = build_features(te_rois, "test")
    y_train = train_df["label_idx"].to_numpy(dtype=np.int64)
    y_val = val_df["label_idx"].to_numpy(dtype=np.int64)
    y_test = test_df["label_idx"].to_numpy(dtype=np.int64)
    print(f"特征维度：{X_train.shape[1]}；特征提取耗时 train={tr_feat_s:.2f}s val={va_feat_s:.2f}s test={te_feat_s:.2f}s")

    models = {
        "svm_rbf": Pipeline([
            ("scaler", StandardScaler()),
            ("pca", PCA(n_components=min(args.pca_components, X_train.shape[0] - 1, X_train.shape[1]),
                        svd_solver="randomized", random_state=args.seed)),
            ("svc", SVC(kernel="rbf", C=10.0, gamma="scale", cache_size=1024)),
        ]),
        "random_forest": RandomForestClassifier(
            n_estimators=args.rf_trees, max_features="sqrt", n_jobs=-1,
            random_state=args.seed, min_samples_leaf=2,
        ),
    }

    out_root = ensure_dir(Path(args.out))
    for name, model in models.items():
        print("\n" + "=" * 74)
        print(f"[{name}] 开始训练")
        print("=" * 74)
        t0 = time.perf_counter()
        model.fit(X_train, y_train)
        train_fit_s = time.perf_counter() - t0

        val_pred = model.predict(X_val)
        val_acc = float(accuracy_score(y_val, val_pred))
        y_pred = model.predict(X_test)
        test_acc = float(accuracy_score(y_test, y_pred))
        macro_f1 = float(f1_score(y_test, y_pred, average="macro", zero_division=0))
        prec, rec, f1, sup = precision_recall_fscore_support(
            y_test, y_pred, labels=list(range(num_classes)), zero_division=0)
        cm = confusion_matrix(y_test, y_pred, labels=list(range(num_classes)))

        # 单张推理耗时（ROI 已加载在内存；特征提取 + 分类）
        times = []
        for gray in te_rois:
            t = time.perf_counter()
            x = extract_feature(gray, args.img_size).reshape(1, -1)
            _ = model.predict(x)
            times.append((time.perf_counter() - t) * 1000.0)
        infer_ms = float(np.mean(times))
        infer_ms_std = float(np.std(times))
        feat_ms = float(te_feat_s / max(1, len(te_rois)) * 1000.0)

        run_dir = ensure_dir(out_root / name)
        model_path = run_dir / "model.joblib"
        joblib.dump(model, model_path, compress=3)
        model_size_mb = round(model_path.stat().st_size / 1024 / 1024, 3)

        pred_df = test_df[["rel_path", "label", "label_idx"]].copy()
        pred_df["pred_idx"] = y_pred
        pred_df["pred_label"] = [classes[i] for i in y_pred]
        pred_df.to_csv(run_dir / "predictions.csv", index=False, encoding="utf-8")

        metrics = {
            "method": "traditional",
            "model": name,
            "display_name": "HOG+LBP + SVM(RBF)" if name == "svm_rbf" else "HOG+LBP + RandomForest",
            "classes": classes,
            "n_train": int(len(train_df)), "n_val": int(len(val_df)), "n_test": int(len(test_df)),
            "feature_dim": int(X_train.shape[1]),
            "img_size": args.img_size,
            "val_accuracy": val_acc,
            "accuracy": test_acc,
            "macro_f1": macro_f1,
            "train_time_s": round(train_fit_s, 2),
            "feature_extract_time_s": round(tr_feat_s, 2),
            "feature_ms_per_image": round(feat_ms, 3),
            "infer_ms_per_image": round(infer_ms, 3),
            "infer_ms_std": round(infer_ms_std, 3),
            "model_size_mb": model_size_mb,
            "per_class": {
                c: {"precision": float(prec[i]), "recall": float(rec[i]),
                    "f1": float(f1[i]), "support": int(sup[i])}
                for i, c in enumerate(classes)
            },
            "confusion_matrix": cm.tolist(),
        }
        dump_json(metrics, run_dir / "metrics.json")
        plot_cm(cm, classes, f"{metrics['display_name']}（测试准确率 {test_acc:.2%}）", run_dir / "confusion_matrix.png")
        print(f"[{name}] val_acc={val_acc:.4f} test_acc={test_acc:.4f} macro_f1={macro_f1:.4f} "
              f"train={train_fit_s:.2f}s infer={infer_ms:.2f}ms/img size={model_size_mb:.2f}MB")

    print("\n传统方法训练完成，结果目录：", out_root)


if __name__ == "__main__":
    main()
