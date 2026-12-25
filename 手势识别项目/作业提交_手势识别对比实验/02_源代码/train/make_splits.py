# -*- coding: utf-8 -*-
"""扫描 dataset/ 下的图片与标注，生成/更新 splits.csv（train/val/test 划分）。

用法（在交接包根目录）：
  python train/make_splits.py                 # 默认 preserve：老样本保持原划分，新加样本按比例自动分配
  python train/make_splits.py --mode rebuild  # 全部重新按类别分层 70/15/15（seed=42）
  python train/make_splits.py --mode preserve --val 0.15 --test 0.15

目录约定：
  dataset/images/<类别>/*.jpg|png   图片（类别名必须出现在 models/labels.json 的 classes 中）
  dataset/labels/<类别>/<同名>.txt  YOLO 标注（手部框，类别 id 会被自动纠正为文件夹类别）
"""
from __future__ import annotations

import argparse
from collections import Counter
from datetime import datetime
from pathlib import Path

import numpy as np
import pandas as pd

from dataset_utils import (
    DATA_DIR,
    IMG_EXTS,
    MODELS_DIR,
    dump_json,
    ensure_dir,
    imread_unicode,
    load_labels,
    parse_yolo_label,
    stable_hash_float,
)


def _rebuild_counts(n: int, val_ratio: float, test_ratio: float):
    if n <= 0:
        return 0, 0, 0
    if n == 1:
        return 1, 0, 0
    if n == 2:
        return 1, 0, 1
    n_test = max(1, int(round(n * test_ratio)))
    n_val = max(1, int(round(n * val_ratio)))
    n_train = n - n_test - n_val
    while n_train < 1:
        if n_test >= n_val and n_test > 1:
            n_test -= 1
        elif n_val > 1:
            n_val -= 1
        else:
            break
        n_train = n - n_test - n_val
    return n_train, n_val, n_test


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=DATA_DIR)
    ap.add_argument("--labels", type=Path, default=MODELS_DIR / "labels.json")
    ap.add_argument("--mode", choices=["preserve", "rebuild"], default="preserve")
    ap.add_argument("--val", type=float, default=0.15)
    ap.add_argument("--test", type=float, default=0.15)
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    data_dir = args.data.resolve()
    info = load_labels(args.labels)
    classes: list[str] = info["classes"]
    c2i = {c: i for i, c in enumerate(classes)}
    img_root = data_dir / "images"
    lbl_root = data_dir / "labels"
    if not img_root.is_dir():
        raise SystemExit(f"找不到图片目录：{img_root}")

    # 旧划分映射（preserve 模式保留旧样本划分）
    old_map: dict[str, dict] = {}
    old_path = data_dir / "splits.csv"
    if old_path.is_file():
        old_df = pd.read_csv(old_path, encoding="utf-8", dtype=str)
        for r in old_df.itertuples(index=False):
            old_map[r.rel_path] = {"split": r.split, "source": getattr(r, "source", "dataset"),
                                   "derived": getattr(r, "derived", "no")}

    records = []
    missing, invalid, unknown_dirs = [], [], []
    subdirs = sorted([d for d in img_root.iterdir() if d.is_dir()])
    for d in subdirs:
        if d.name not in c2i:
            unknown_dirs.append(d.name)
            continue
        cls_name = d.name
        cls_idx = c2i[cls_name]
        for ip in sorted(d.iterdir()):
            if not ip.is_file() or ip.suffix.lower() not in IMG_EXTS:
                continue
            img = imread_unicode(ip)
            if img is None:
                invalid.append(f"{ip} (无法解码)")
                continue
            h, w = img.shape[:2]
            lp = lbl_root / cls_name / (ip.stem + ".txt")
            parsed = parse_yolo_label(lp, w, h)
            if parsed is None:
                missing.append(str(lp))
                continue
            _, bbox = parsed
            rel = str(ip.relative_to(data_dir)).replace("\\", "/")
            rel_lbl = f"labels/{cls_name}/{ip.stem}.txt"
            records.append({
                "rel_path": rel, "label_file": rel_lbl, "label": cls_name, "label_idx": cls_idx,
                "x1": bbox[0], "y1": bbox[1], "x2": bbox[2], "y2": bbox[3],
                "width": int(w), "height": int(h),
            })
    if unknown_dirs:
        print(f"[警告] 忽略未在 labels.json 中定义的类别目录：{unknown_dirs}")
    if invalid:
        print("[错误] 以下图片无法解码：\n  " + "\n  ".join(invalid[:20]))
    if missing:
        print(f"[错误] 有 {len(missing)} 张图片缺少标注文件（示例）：\n  " + "\n  ".join(missing[:10]))
        print("解决：把 YOLO txt 放到对应 dataset/labels/<类别>/ 下，或运行：python train/auto_bbox.py --class <类别>（用当前手部检测器自动补框）")
    if missing or invalid:
        raise SystemExit(1)
    if not records:
        raise SystemExit("dataset/images/ 下没有找到任何图片。")

    current_rels = {r["rel_path"] for r in records}
    mode = args.mode
    if mode == "preserve" and not old_map:
        print("[提示] 没有旧 splits.csv，自动改为 rebuild 分层划分。")
        mode = "rebuild"

    if mode == "preserve":
        new_rels = []
        for r in records:
            old = old_map.get(r["rel_path"])
            if old and old["split"] in {"train", "val", "test"}:
                r["split"] = old["split"]
                r["source"] = old.get("source", "dataset") or "dataset"
                r["derived"] = old.get("derived", "no") or "no"
            else:
                u = stable_hash_float(r["rel_path"] + f"::{args.seed}")
                if u < (1.0 - args.val - args.test):
                    r["split"] = "train"
                elif u < (1.0 - args.test):
                    r["split"] = "val"
                else:
                    r["split"] = "test"
                r["source"] = "added"
                r["derived"] = "no"
                new_rels.append(r["rel_path"])
        removed = [k for k in old_map if k not in current_rels]
        print(f"保留旧划分 {len(records) - len(new_rels)} 张；新样本 {len(new_rels)} 张按比例自动分配；已移除旧样本 {len(removed)} 张。")
        if new_rels:
            print("  新样本示例：" + ", ".join(f"{p} -> {next(r['split'] for r in records if r['rel_path'] == p)}" for p in new_rels[:6]))
    else:
        rng = np.random.RandomState(args.seed)
        by_cls: dict[str, list[dict]] = {c: [] for c in classes}
        for r in records:
            r["source"] = (old_map.get(r["rel_path"], {}) or {}).get("source", "dataset") or "dataset"
            r["derived"] = (old_map.get(r["rel_path"], {}) or {}).get("derived", "no") or "no"
            by_cls[r["label"]].append(r)
        for c in classes:
            recs = by_cls[c]
            rng.shuffle(recs)
            n_train, n_val, n_test = _rebuild_counts(len(recs), args.val, args.test)
            for i, r in enumerate(recs):
                r["split"] = "train" if i < n_train else ("val" if i < n_train + n_val else "test")
        print(f"已全部重新分层划分（seed={args.seed}，{1 - args.val - args.test:.0%}/{args.val:.0%}/{args.test:.0%}）。")

    df = pd.DataFrame(records)
    order = {"train": 0, "val": 1, "test": 2}
    df["_o"] = df["split"].map(order)
    df = df.sort_values(["_o", "label_idx", "rel_path"]).drop(columns=["_o"]).reset_index(drop=True)
    df.to_csv(data_dir / "splits.csv", index=False, encoding="utf-8")
    df.to_csv(data_dir / "manifest.csv", index=False, encoding="utf-8")

    table = pd.crosstab(df["label"], df["split"]).reindex(index=classes, columns=["train", "val", "test"], fill_value=0)
    summary = {
        "total": int(len(df)),
        "mode": mode,
        "seed": int(args.seed),
        "split_counts": {k: int((df["split"] == k).sum()) for k in ["train", "val", "test"]},
        "source_counts": dict(Counter(df["source"])),
        "derived_rows": int((df["derived"] != "no").sum()),
        "per_class": {c: {k: int(table.loc[c, k]) for k in ["train", "val", "test"]} for c in classes},
        "updated_at": datetime.now().isoformat(timespec="seconds"),
    }
    dump_json(summary, data_dir / "split_summary.json")
    print("=" * 72)
    print(f"划分完成：总样本 {len(df)} -> train {summary['split_counts']['train']} / val {summary['split_counts']['val']} / test {summary['split_counts']['test']}")
    print(table.to_string())
    print(f"已写入：{data_dir / 'splits.csv'}、manifest.csv、split_summary.json")
    print("=" * 72)


if __name__ == "__main__":
    main()
