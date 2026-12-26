# -*- coding: utf-8 -*-
"""把 HaGRID 30k 小样本中的 18 类手势并入现有命令手势数据集。

- 现有 4 类命令手势：start / pause / next / vol_up
- HaGRID 中语义相同的 4 类合并进已有类别：
    fist -> pause, one -> start, peace -> next, rock -> vol_up
- 其余 14 类作为新类别加入
- 每类从 HaGRID 小样包中抽取 N 张（默认 300），按标注 JSON 生成 YOLO 手部框

用法（在交接包根目录）：
  python train/prepare_hagrid_mix.py --count 300
之后执行：
  python train/make_splits.py --mode rebuild
"""
from __future__ import annotations

import argparse
import json
import random
import zipfile
from collections import Counter
from datetime import datetime
from pathlib import Path

import cv2
import numpy as np

from dataset_utils import DATA_DIR, MODELS_DIR, dump_json, ensure_dir, load_labels, write_yolo_label

PKG_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_ZIP = PKG_ROOT.parent / "hagrid-sample-30k-384p.zip"
ZIP_PREFIX = "hagrid-sample-30k-384p/hagrid_30k/train_val_"
ANN_PREFIX = "hagrid-sample-30k-384p/ann_train_val/"

# HaGRID 源类别 -> 目标类别（现有 4 类合并，其余同名新增）
HAGRID_TO_TARGET = {
    "one": "start",
    "fist": "pause",
    "peace": "next",
    "rock": "vol_up",
    "call": "call",
    "dislike": "dislike",
    "four": "four",
    "like": "like",
    "mute": "mute",
    "ok": "ok",
    "palm": "palm",
    "peace_inverted": "peace_inverted",
    "stop": "stop",
    "stop_inverted": "stop_inverted",
    "three": "three",
    "three2": "three2",
    "two_up": "two_up",
    "two_up_inverted": "two_up_inverted",
}

CLASSES = [
    "start", "pause", "next", "vol_up",
    "call", "dislike", "four", "like", "mute", "ok", "palm",
    "peace_inverted", "stop", "stop_inverted", "three", "three2",
    "two_up", "two_up_inverted",
]

DISPLAY_CN = {
    "start": "开始", "pause": "暂停", "next": "下一首", "vol_up": "音量 +10",
    "call": "打电话", "dislike": "拇指向下", "four": "四", "like": "点赞",
    "mute": "静音", "ok": "OK", "palm": "张掌", "peace_inverted": "反手剪刀手",
    "stop": "停止", "stop_inverted": "反手停止", "three": "三",
    "three2": "三（另一姿势）", "two_up": "双指向上", "two_up_inverted": "反手双指向上",
}

TASK_MAP = {
    "start": {"display_cn": "开始", "group": "command", "source": "archive begin + HaGRID one",
              "action": {"type": "play"}},
    "pause": {"display_cn": "暂停", "group": "command", "source": "archive pause + HaGRID fist",
              "action": {"type": "pause"}},
    "next": {"display_cn": "下一首", "group": "command", "source": "archive switch + HaGRID peace",
             "action": {"type": "next"}},
    "vol_up": {"display_cn": "音量 +10", "group": "command", "source": "archive volume + HaGRID rock",
               "action": {"type": "volume_step", "delta": 10}},
}
for c in CLASSES[4:]:
    TASK_MAP[c] = {
        "display_cn": DISPLAY_CN[c],
        "group": "hagrid",
        "source": f"HaGRID {c}",
        "action": {"type": "none"},
    }


def write_labels_json() -> None:
    old = load_labels()
    info = {
        "classes": CLASSES,
        "class_to_idx": {c: i for i, c in enumerate(CLASSES)},
        "num_classes": len(CLASSES),
        "crop_margin": float(old.get("crop_margin", 0.20)),
        "task_map": TASK_MAP,
        "notes": {
            "dataset": "自建 18 类手势数据集：现有 4 类命令手势 + HaGRID 30k 小样本 18 类"
                       "（其中 fist/one/peace/rock 分别并入 pause/start/next/vol_up）",
            "removed_digits": "原 0-9 数字手势（vol_0~vol_90）已移除，备份在 _backup_14类_去数字前_20261222/",
            "updated_at": datetime.now().isoformat(timespec="seconds"),
        },
    }
    dump_json(info, MODELS_DIR / "labels.json")
    (DATA_DIR / "classes.txt").write_text("\n".join(CLASSES) + "\n", encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--zip", type=Path, default=DEFAULT_ZIP)
    ap.add_argument("--count", type=int, default=300, help="每个 HaGRID 源类别抽取张数")
    ap.add_argument("--seed", type=int, default=42)
    args = ap.parse_args()

    if not args.zip.is_file():
        raise SystemExit(f"找不到小样包：{args.zip}")

    write_labels_json()
    classes = CLASSES
    c2i = {c: i for i, c in enumerate(classes)}
    rng = random.Random(args.seed)

    added = Counter()
    skipped = Counter()
    with zipfile.ZipFile(args.zip) as z:
        all_names = z.namelist()
        for src_cls, dst_cls in HAGRID_TO_TARGET.items():
            prefix = ZIP_PREFIX + src_cls + "/"
            img_names = [n for n in all_names if n.startswith(prefix) and n.lower().endswith((".jpg", ".jpeg", ".png"))]
            rng.shuffle(img_names)
            ann_path = ANN_PREFIX + src_cls + ".json"
            ann = json.loads(z.read(ann_path)) if ann_path in all_names else {}
            img_dir = ensure_dir(DATA_DIR / "images" / dst_cls)
            lbl_dir = ensure_dir(DATA_DIR / "labels" / dst_cls)
            got = 0
            for name in img_names:
                if got >= args.count:
                    break
                stem = Path(name).stem
                rec = ann.get(stem) or ann.get(stem + ".jpg")
                if not rec:
                    skipped[src_cls] += 1
                    continue
                bboxes = rec.get("bboxes") or []
                labels = rec.get("labels") or []
                cand = []
                for i, lab in enumerate(labels):
                    if lab == src_cls and i < len(bboxes):
                        x, y, bw, bh = bboxes[i]
                        cand.append((bw * bh, x, y, bw, bh))
                if not cand:
                    skipped[src_cls] += 1
                    continue
                _, x, y, bw, bh = max(cand, key=lambda t: t[0])
                data = z.read(name)
                img = cv2.imdecode(np.frombuffer(data, np.uint8), cv2.IMREAD_COLOR)
                if img is None:
                    skipped[src_cls] += 1
                    continue
                h, w = img.shape[:2]
                bbox_px = [x * w, y * h, (x + bw) * w, (y + bh) * h]
                out_name = f"hagrid_{src_cls}_{stem}.jpg"
                out_img = img_dir / out_name
                out_img.write_bytes(data)
                write_yolo_label(lbl_dir / (out_img.stem + ".txt"), c2i[dst_cls], bbox_px, w, h)
                got += 1
            added[(src_cls, dst_cls)] = got
            print(f"[{src_cls} -> {dst_cls}] 抽取 {got} 张（跳过 {skipped[src_cls]}）")

    summary = {
        "total_added": int(sum(added.values())),
        "count_per_source_class": args.count,
        "seed": args.seed,
        "mapping": {f"{k}->{v}": int(n) for (k, v), n in added.items()},
        "classes": classes,
        "updated_at": datetime.now().isoformat(timespec="seconds"),
    }
    dump_json(summary, DATA_DIR / "hagrid_added_summary.json")
    print("=" * 72)
    print(f"HaGRID 共加入 {summary['total_added']} 张；类别数 {len(classes)}")
    print("=" * 72)


if __name__ == "__main__":
    main()
