# -*- coding: utf-8 -*-
"""为传统方法（HOG+LBP + SVM / 随机森林）生成学习曲线。

传统模型没有 epoch 概念，这里用「训练集规模 vs 训练/验证准确率」作为训练过程曲线，
与深度模型的 training_curves.png 对应。

用法（交接包根目录）：
  python train/traditional_learning_curve.py
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.base import clone
from sklearn.decomposition import PCA
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import accuracy_score
from sklearn.model_selection import StratifiedShuffleSplit
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC
from tqdm import tqdm

from dataset_utils import CODE_DIR, DATA_DIR, MODELS_DIR, RUNS_DIR, dump_json, ensure_dir, load_labels
from traditional_baseline import extract_feature, preload_rois, setup_plt

if str(CODE_DIR) not in sys.path:
    sys.path.insert(0, str(CODE_DIR))


def make_models(pca_components: int, rf_trees: int, seed: int, n_train: int, feat_dim: int):
    return {
        "svm_rbf": Pipeline([
            ("scaler", StandardScaler()),
            ("pca", PCA(n_components=min(pca_components, max(2, n_train - 1), feat_dim),
                        svd_solver="randomized", random_state=seed)),
            ("svc", SVC(kernel="rbf", C=10.0, gamma="scale", cache_size=1024)),
        ]),
        "random_forest": RandomForestClassifier(
            n_estimators=rf_trees, max_features="sqrt", n_jobs=-1,
            random_state=seed, min_samples_leaf=2,
        ),
    }


def plot_curves(curves: dict, out_path: Path):
    plt = setup_plt()
    fig, axes = plt.subplots(1, len(curves), figsize=(12, 4.2), dpi=150)
    if len(curves) == 1:
        axes = [axes]
    titles = {
        "svm_rbf": "HOG+LBP + SVM(RBF)",
        "random_forest": "HOG+LBP + RandomForest",
    }
    for ax, (name, rec) in zip(axes, curves.items()):
        sizes = rec["train_sizes"]
        ax.plot(sizes, np.array(rec["train_acc"]) * 100, marker="o", label="训练集准确率", color="#4C78A8")
        ax.plot(sizes, np.array(rec["val_acc"]) * 100, marker="s", label="验证集准确率", color="#F58518")
        for x, y in zip(sizes, rec["val_acc"]):
            ax.annotate(f"{y * 100:.1f}%", (x, y * 100), textcoords="offset points", xytext=(0, 8),
                        ha="center", fontsize=7)
        ax.set_title(titles.get(name, name), fontsize=10)
        ax.set_xlabel("训练样本数")
        ax.set_ylabel("准确率 (%)")
        ax.set_ylim(0, 105)
        ax.grid(alpha=0.3)
        ax.legend(fontsize=8)
    fig.suptitle("传统方法学习曲线（训练集规模 vs 准确率）", fontsize=12)
    fig.tight_layout()
    fig.savefig(out_path)
    plt.close(fig)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=DATA_DIR)
    ap.add_argument("--labels", type=Path, default=MODELS_DIR / "labels.json")
    ap.add_argument("--out", type=Path, default=RUNS_DIR / "traditional")
    ap.add_argument("--img-size", type=int, default=96)
    ap.add_argument("--pca-components", type=int, default=256)
    ap.add_argument("--rf-trees", type=int, default=200)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--fractions", default="0.2,0.4,0.6,0.8,1.0")
    args = ap.parse_args()

    data_dir = args.data.resolve()
    info = load_labels(args.labels)
    margin = float(info.get("crop_margin", 0.20))
    df = pd.read_csv(data_dir / "splits.csv", encoding="utf-8", dtype={"label": str})
    for c in ["x1", "y1", "x2", "y2"]:
        df[c] = df[c].astype(float)
    train_df = df[df["split"] == "train"].reset_index(drop=True)
    val_df = df[df["split"] == "val"].reset_index(drop=True)
    fractions = [float(v) for v in args.fractions.split(",") if v.strip()]

    print(f"加载 train={len(train_df)} val={len(val_df)}，提取 HOG+LBP 特征...")
    tr_rois, _ = preload_rois(train_df, data_dir, margin, args.img_size)
    va_rois, _ = preload_rois(val_df, data_dir, margin, args.img_size)

    t0 = time.perf_counter()
    X_train = np.stack([extract_feature(g, args.img_size) for g in tqdm(tr_rois, desc="train 特征", ncols=80)])
    X_val = np.stack([extract_feature(g, args.img_size) for g in tqdm(va_rois, desc="val 特征", ncols=80)])
    y_train = train_df["label_idx"].to_numpy(dtype=np.int64)
    y_val = val_df["label_idx"].to_numpy(dtype=np.int64)
    print(f"特征维度={X_train.shape[1]}，提取耗时 {time.perf_counter() - t0:.1f}s")

    out_root = ensure_dir(Path(args.out))
    curves = {name: {"train_sizes": [], "train_acc": [], "val_acc": [], "fit_time_s": []}
              for name in ["svm_rbf", "random_forest"]}

    for frac in fractions:
        if frac >= 1.0:
            idx = np.arange(len(y_train))
        else:
            splitter = StratifiedShuffleSplit(n_splits=1, train_size=frac, random_state=args.seed)
            idx, _ = next(splitter.split(X_train, y_train))
        X_sub, y_sub = X_train[idx], y_train[idx]
        print(f"\n--- 训练样本数 {len(y_sub)} ({frac:.0%}) ---")
        models = make_models(args.pca_components, args.rf_trees, args.seed, len(y_sub), X_train.shape[1])
        for name, model in models.items():
            t = time.perf_counter()
            model.fit(X_sub, y_sub)
            fit_s = time.perf_counter() - t
            tr_acc = float(accuracy_score(y_sub, model.predict(X_sub)))
            va_acc = float(accuracy_score(y_val, model.predict(X_val)))
            curves[name]["train_sizes"].append(int(len(y_sub)))
            curves[name]["train_acc"].append(round(tr_acc, 4))
            curves[name]["val_acc"].append(round(va_acc, 4))
            curves[name]["fit_time_s"].append(round(fit_s, 3))
            print(f"[{name}] train_acc={tr_acc:.4f} val_acc={va_acc:.4f} fit={fit_s:.2f}s")

    for name, rec in curves.items():
        dump_json(rec, out_root / name / "learning_curve.json")
        plot_curves({name: rec}, out_root / name / "learning_curve.png")
    plot_curves(curves, out_root / "learning_curve.png")
    print("\n学习曲线已保存到：", out_root)


if __name__ == "__main__":
    main()
