# -*- coding: utf-8 -*-
"""在交接包内重训 14 类分类模型（默认 MobileNetV2 / EfficientNet-B0，可加 ResNet18）。

用法（在交接包根目录，先确保已执行 make_splits.py）：
  python train/train_classifier.py                                  # 训 MobileNetV2 + EfficientNet-B0，各 12 轮
  python train/train_classifier.py --archs mobilenet_v2 --epochs 12 --install
  python train/train_classifier.py --archs all --epochs 12 --install --device 0
输出：
  runs/classifier/<arch>/{best.pth, metrics.json, history.json, training_curves.png, confusion_matrix.png}
  --install 时自动备份旧模型到 models/_backup/<时间>/ 并复制为 models/gesture14_<arch>.pth
"""
from __future__ import annotations

import argparse
import json
import random
import sys
import time
from pathlib import Path

import cv2
import numpy as np
import pandas as pd
import torch
import torch.nn as nn
from torch.utils.data import DataLoader, Dataset
from torchvision import transforms as T
from torchvision.transforms import InterpolationMode
from tqdm import tqdm

from dataset_utils import (
    CODE_DIR,
    DATA_DIR,
    MODELS_DIR,
    PRETRAINED_DIR,
    RUNS_DIR,
    backup_existing,
    dump_json,
    ensure_dir,
    load_labels,
    stable_hash_float,
)

if str(CODE_DIR) not in sys.path:
    sys.path.insert(0, str(CODE_DIR))
from recognizer import crop_hand_roi, preprocess_for_model  # noqa: E402

BASE_SIZE = 256
IMAGENET_MEAN = [0.485, 0.456, 0.406]
IMAGENET_STD = [0.229, 0.224, 0.225]
ARCHS = {
    "mobilenet_v2": {
        "display": "MobileNetV2（迁移）", "img_size": 224, "mean": IMAGENET_MEAN, "std": IMAGENET_STD,
        "lr": 3e-4, "weight_file": "mobilenet_v2-b0353104.pth", "install_name": "gesture14_mobilenetv2.pth",
    },
    "resnet18": {
        "display": "ResNet18（迁移）", "img_size": 224, "mean": IMAGENET_MEAN, "std": IMAGENET_STD,
        "lr": 3e-4, "weight_file": "resnet18-f37072fd.pth", "install_name": "gesture14_resnet18.pth",
    },
    "efficientnet_b0": {
        "display": "EfficientNet-B0（迁移）", "img_size": 224, "mean": IMAGENET_MEAN, "std": IMAGENET_STD,
        "lr": 3e-4, "weight_file": "efficientnet_b0_rwightman-7f5810bc.pth",
        "install_name": "gesture14_efficientnet_b0.pth",
    },
}


def build_pretrained(arch: str, num_classes: int, pretrained_dir: Path) -> nn.Module:
    from torchvision import models as tv

    wpath = pretrained_dir / ARCHS[arch]["weight_file"]
    if not wpath.is_file():
        raise FileNotFoundError(f"缺少离线预训练权重：{wpath}（应随包提供在 pretrained/ 下）")
    state = torch.load(str(wpath), map_location="cpu", weights_only=True)
    if arch == "mobilenet_v2":
        m = tv.mobilenet_v2(weights=None)
        m.load_state_dict(state, strict=True)
        m.classifier[1] = nn.Linear(m.classifier[1].in_features, num_classes)
    elif arch == "resnet18":
        m = tv.resnet18(weights=None)
        m.load_state_dict(state, strict=True)
        m.fc = nn.Linear(m.fc.in_features, num_classes)
    elif arch == "efficientnet_b0":
        m = tv.efficientnet_b0(weights=None)
        m.load_state_dict(state, strict=True)
        m.classifier[1] = nn.Linear(m.classifier[1].in_features, num_classes)
    else:
        raise ValueError(arch)
    return m


def set_seed(seed: int) -> None:
    random.seed(seed); np.random.seed(seed); torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)


class CropDataset(Dataset):
    def __init__(self, df: pd.DataFrame, data_dir: Path, margin: float, cfg: dict, train: bool):
        self.labels = df["label_idx"].to_numpy(dtype=np.int64)
        self.train = train
        self.img_size = int(cfg["img_size"])
        self.mean, self.std = list(cfg["mean"]), list(cfg["std"])
        self.crops: list[np.ndarray] = []
        for r in tqdm(df.itertuples(index=False), total=len(df),
                      desc=f"预加载 {'train' if train else 'eval'} 裁剪图", ncols=80, leave=False):
            img = cv2.imdecode(np.fromfile(str(data_dir / r.rel_path), dtype=np.uint8), cv2.IMREAD_COLOR)
            if img is None:
                raise RuntimeError(f"图片读取失败: {data_dir / r.rel_path}")
            roi = crop_hand_roi(img, [r.x1, r.y1, r.x2, r.y2], margin=margin)
            roi = cv2.resize(roi, (BASE_SIZE, BASE_SIZE), interpolation=cv2.INTER_AREA)
            self.crops.append(roi)
        if train:
            self.tf = T.Compose([
                T.RandomResizedCrop(self.img_size, scale=(0.80, 1.0), ratio=(0.92, 1.08),
                                    interpolation=InterpolationMode.BILINEAR),
                T.RandomRotation(10, interpolation=InterpolationMode.BILINEAR, fill=0),
                T.ColorJitter(brightness=0.25, contrast=0.25, saturation=0.20, hue=0.02),
                T.ToTensor(),
                T.Normalize(self.mean, self.std),
                T.RandomErasing(p=0.15, scale=(0.02, 0.10), value=0.0),
            ])

    def __len__(self):
        return len(self.crops)

    def __getitem__(self, idx):
        roi = self.crops[idx]
        if self.train:
            rgb = cv2.cvtColor(roi, cv2.COLOR_BGR2RGB)
            x = self.tf(T.ToPILImage()(rgb))
        else:
            x = torch.from_numpy(preprocess_for_model(roi, self.img_size, self.mean, self.std))
        return x, int(self.labels[idx])


def run_epoch(model, loader, criterion, device, optimizer=None):
    training = optimizer is not None
    model.train(training)
    total_loss = correct = total = 0
    if training:
        for x, y in loader:
            x, y = x.to(device, non_blocking=True), y.to(device, non_blocking=True)
            optimizer.zero_grad(set_to_none=True)
            logits = model(x)
            loss = criterion(logits, y)
            loss.backward(); optimizer.step()
            total_loss += loss.item() * x.size(0)
            correct += (logits.argmax(1) == y).sum().item(); total += x.size(0)
    else:
        with torch.inference_mode():
            for x, y in loader:
                x, y = x.to(device, non_blocking=True), y.to(device, non_blocking=True)
                logits = model(x)
                loss = criterion(logits, y)
                total_loss += loss.item() * x.size(0)
                correct += (logits.argmax(1) == y).sum().item(); total += x.size(0)
    return total_loss / max(1, total), correct / max(1, total)


def predict(model, loader, device, num_classes):
    model.eval(); ys = []; ps = []; probs = []
    with torch.inference_mode():
        for x, y in loader:
            x = x.to(device, non_blocking=True)
            logits = model(x)
            p = torch.softmax(logits.float(), dim=1).cpu().numpy()
            probs.append(p); ps.append(p.argmax(1)); ys.append(y.numpy())
    return np.concatenate(ys).astype(int), np.concatenate(ps).astype(int), np.concatenate(probs, axis=0)


def setup_plt():
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    plt.rcParams["font.sans-serif"] = ["Microsoft YaHei", "SimHei", "DejaVu Sans"]
    plt.rcParams["axes.unicode_minus"] = False
    return plt


def plot_curves(history, best_epoch, title, path):
    plt = setup_plt()
    ep = [h["epoch"] for h in history]
    fig, axes = plt.subplots(1, 2, figsize=(10.5, 4.0), dpi=150)
    ax = axes[0]
    ax.plot(ep, [h["train_loss"] for h in history], marker="o", ms=3, label="训练损失")
    ax.plot(ep, [h["val_loss"] for h in history], marker="s", ms=3, label="验证损失")
    ax.axvline(best_epoch, color="#7F8C8D", ls="--", lw=1, label=f"最佳轮次 {best_epoch}")
    ax.set_xlabel("Epoch"); ax.set_ylabel("Loss"); ax.set_title("损失曲线"); ax.grid(alpha=0.3); ax.legend(fontsize=8)
    ax = axes[1]
    ax.plot(ep, [h["train_acc"] * 100 for h in history], marker="o", ms=3, label="训练准确率")
    ax.plot(ep, [h["val_acc"] * 100 for h in history], marker="s", ms=3, label="验证准确率")
    ax.axvline(best_epoch, color="#7F8C8D", ls="--", lw=1, label=f"最佳轮次 {best_epoch}")
    ax.set_xlabel("Epoch"); ax.set_ylabel("Accuracy (%)"); ax.set_title("准确率曲线"); ax.grid(alpha=0.3); ax.legend(fontsize=8)
    fig.suptitle(title, fontsize=12); fig.tight_layout(); fig.savefig(path); plt.close(fig)


def plot_cm(cm, classes, title, path):
    plt = setup_plt()
    n = len(classes)
    side = max(6.0, 0.42 * n + 2.2)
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


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", type=Path, default=DATA_DIR)
    ap.add_argument("--labels", type=Path, default=MODELS_DIR / "labels.json")
    ap.add_argument("--pretrained-dir", type=Path, default=PRETRAINED_DIR)
    ap.add_argument("--out", type=Path, default=RUNS_DIR / "classifier")
    ap.add_argument("--archs", type=str, default="mobilenet_v2,efficientnet_b0",
                    help="逗号分隔：mobilenet_v2,resnet18,efficientnet_b0 或 all")
    ap.add_argument("--epochs", type=int, default=12)
    ap.add_argument("--batch-size", type=int, default=32)
    ap.add_argument("--lr", type=float, default=None)
    ap.add_argument("--weight-decay", type=float, default=1e-4)
    ap.add_argument("--label-smoothing", type=float, default=0.1)
    ap.add_argument("--patience", type=int, default=8)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--num-workers", type=int, default=0)
    ap.add_argument("--device", type=str, default="auto")
    ap.add_argument("--install", action="store_true", help="训练后备份旧模型并复制到 models/")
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
    if len(train_df) == 0 or len(test_df) == 0 or len(val_df) == 0:
        raise SystemExit(f"数据划分不完整：train={len(train_df)} val={len(val_df)} test={len(test_df)}，请先运行 train/make_splits.py")

    device = torch.device("cuda" if (args.device == "auto" and torch.cuda.is_available()) else
                          ("cpu" if args.device == "auto" else args.device))
    if device.type == "cuda":
        torch.backends.cudnn.benchmark = True
    archs = list(ARCHS) if args.archs == "all" else [a.strip() for a in args.archs.split(",") if a.strip()]
    for a in archs:
        if a not in ARCHS:
            raise SystemExit(f"未知架构 {a}，可选 {list(ARCHS)}")

    from sklearn.metrics import accuracy_score, classification_report, confusion_matrix, f1_score, precision_recall_fscore_support

    for arch in archs:
        cfg = ARCHS[arch]
        print("\n" + "=" * 74)
        print(f"[{arch}] {cfg['display']} | epochs={args.epochs} bs={args.batch_size} device={device}")
        print("=" * 74)
        set_seed(args.seed)
        tr_ds = CropDataset(train_df, data_dir, margin, cfg, True)
        va_ds = CropDataset(val_df, data_dir, margin, cfg, False)
        te_ds = CropDataset(test_df, data_dir, margin, cfg, False)
        g = torch.Generator(); g.manual_seed(args.seed)
        tr_loader = DataLoader(tr_ds, batch_size=args.batch_size, shuffle=True, num_workers=args.num_workers, generator=g)
        va_loader = DataLoader(va_ds, batch_size=args.batch_size, shuffle=False, num_workers=args.num_workers)
        te_loader = DataLoader(te_ds, batch_size=args.batch_size, shuffle=False, num_workers=args.num_workers)

        set_seed(args.seed)
        model = build_pretrained(arch, num_classes, args.pretrained_dir.resolve()).to(device)
        lr = float(args.lr if args.lr is not None else cfg["lr"])
        criterion = nn.CrossEntropyLoss(label_smoothing=float(args.label_smoothing))
        optimizer = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=lr, weight_decay=args.weight_decay)
        scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=max(1, args.epochs), eta_min=1e-6)

        history = []
        best_val_acc, best_val_loss, best_epoch, best_state = -1.0, 1e9, 0, None
        no_improve = 0
        t0_train = time.perf_counter()
        for epoch in range(1, args.epochs + 1):
            te = time.perf_counter()
            tr_loss, tr_acc = run_epoch(model, tr_loader, criterion, device, optimizer)
            va_loss, va_acc = run_epoch(model, va_loader, criterion, device, None)
            scheduler.step()
            history.append({"epoch": epoch, "lr": round(optimizer.param_groups[0]["lr"], 6),
                            "train_loss": float(tr_loss), "train_acc": float(tr_acc),
                            "val_loss": float(va_loss), "val_acc": float(va_acc),
                            "epoch_time_s": round(time.perf_counter() - te, 2)})
            improved = (va_acc > best_val_acc + 1e-9) or (abs(va_acc - best_val_acc) <= 1e-9 and va_loss < best_val_loss)
            if improved:
                best_val_acc, best_val_loss, best_epoch = float(va_acc), float(va_loss), epoch
                best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
                no_improve = 0; mark = " *"
            else:
                no_improve += 1; mark = ""
            print(f"  epoch {epoch:02d}/{args.epochs} | train {tr_loss:.4f} {tr_acc*100:5.2f}% | val {va_loss:.4f} {va_acc*100:5.2f}% | {time.perf_counter()-te:.1f}s{mark}")
            if no_improve >= args.patience and epoch >= 5:
                print(f"  验证集 {args.patience} 轮未提升，早停（最佳 epoch={best_epoch}）"); break
        train_time = time.perf_counter() - t0_train
        if best_state is None:
            best_state = {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}; best_epoch = len(history)

        model.load_state_dict(best_state)
        y_true, y_pred, proba = predict(model, te_loader, device, num_classes)
        test_acc = float(accuracy_score(y_true, y_pred))
        macro_f1 = float(f1_score(y_true, y_pred, average="macro", zero_division=0))
        prec, rec, f1, sup = precision_recall_fscore_support(y_true, y_pred, labels=list(range(num_classes)), zero_division=0)
        cm = confusion_matrix(y_true, y_pred, labels=list(range(num_classes)))
        run_dir = ensure_dir(Path(args.out) / arch)
        ckpt = {
            "kind": "deep", "arch": arch, "display_name": cfg["display"], "classes": classes,
            "num_classes": num_classes, "img_size": int(cfg["img_size"]), "mean": list(cfg["mean"]),
            "std": list(cfg["std"]), "crop_margin": margin, "state_dict": best_state,
            "val_accuracy": best_val_acc, "test_accuracy": test_acc, "best_epoch": best_epoch, "seed": args.seed,
        }
        best_path = run_dir / "best.pth"
        with open(best_path, "wb") as f:
            torch.save(ckpt, f)
        pred_df = test_df[["rel_path", "label", "label_idx"]].copy()
        pred_df["pred_idx"] = y_pred
        pred_df["pred_label"] = [classes[i] for i in y_pred]
        pred_df["confidence"] = proba.max(axis=1)
        pred_df.to_csv(run_dir / "predictions.csv", index=False, encoding="utf-8")
        metrics = {
            "arch": arch, "display_name": cfg["display"], "classes": classes,
            "n_train": int(len(train_df)), "n_val": int(len(val_df)), "n_test": int(len(test_df)),
            "accuracy": test_acc, "macro_f1": macro_f1, "val_accuracy": best_val_acc,
            "best_epoch": best_epoch, "epochs_run": len(history), "train_time_s": round(train_time, 2),
            "params": int(sum(p.numel() for p in model.parameters())),
            "model_size_mb": round(best_path.stat().st_size / 1024 / 1024, 3),
            "per_class": {c: {"precision": float(prec[i]), "recall": float(rec[i]),
                              "f1": float(f1[i]), "support": int(sup[i])} for i, c in enumerate(classes)},
            "confusion_matrix": cm.tolist(),
        }
        dump_json(metrics, run_dir / "metrics.json")
        dump_json(history, run_dir / "history.json")
        plot_curves(history, best_epoch, f"{cfg['display']} 训练曲线（最佳 epoch {best_epoch}，测试准确率 {test_acc:.2%}）",
                    run_dir / "training_curves.png")
        plot_cm(cm, classes, f"{cfg['display']}（测试准确率 {test_acc:.2%}）", run_dir / "confusion_matrix.png")
        print(f"[{arch}] best_epoch={best_epoch} val_acc={best_val_acc:.4f} test_acc={test_acc:.4f} macro_f1={macro_f1:.4f} size={metrics['model_size_mb']:.2f}MB")

        if args.install:
            target = MODELS_DIR / cfg["install_name"]
            bk = backup_existing(target)
            if bk:
                print(f"  旧模型已备份到：{bk}")
            import shutil
            shutil.copy2(best_path, target)
            print(f"  已安装新模型到：{target}")
        del model
        if torch.cuda.is_available():
            torch.cuda.empty_cache()

    print("\n训练完成。重训后请运行：python train/evaluate.py  （更新 eval/ 指标）")
    if not args.install:
        print("提示：本次未加 --install，models/ 中的推理模型未更新；确认效果后可加 --install 重跑或手动复制 best.pth。")


if __name__ == "__main__":
    main()
