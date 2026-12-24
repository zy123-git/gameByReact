# -*- coding: utf-8 -*-
"""MediaPipe 手部关键点挥动规则：可选的动态手势补充（上一首 / 音量-10）。

当前静态分类模型为 18 类（start/pause/next/vol_up 4 个命令手势 + 14 个 HaGRID 静态手势），
本模块用 MediaPipe Hands 的手掌中心轨迹额外识别以下挥动动作（默认关闭，可在独立面板开启）：

    屏幕方向向右挥手（→）  →  上一首（previous）
    屏幕方向向下挥手（↓）  →  音量 -10（volume_step -10）

方向以“画面坐标”为准（与 demo 窗口显示一致，未做镜像）。
规则基于手掌中心（腕部 0 + 四个掌指关节 5/9/13/17 的平均）在最近 ~0.45 秒内的净位移，
要求位移幅度、主轴占比和轨迹方向一致性同时达标，并带冷却时间，避免误触发。

用法：
    from gesture_rules import MotionRuleDetector
    rules = MotionRuleDetector()                 # 可用 mapping 自定义方向→动作
    out = rules.process(frame_bgr)
    if out["event"]:
        ev = out["event"]        # {"label":"prev","label_cn":"上一首","action":{...},"gesture":"swipe_right",...}
    print(out["hand"], out["bbox"], out["trail"])
"""
from __future__ import annotations

import time
from collections import deque

import numpy as np

DEFAULT_MAPPING = {
    "swipe_right": {"label": "prev", "label_cn": "上一首", "action": {"type": "previous"}},
    "swipe_down": {"label": "vol_down", "label_cn": "音量 -10",
                   "action": {"type": "volume_step", "delta": -10}},
}

PALM_IDX = (0, 5, 9, 13, 17)


def mediapipe_available() -> bool:
    try:
        import mediapipe as mp  # noqa: F401
        return hasattr(mp, "solutions") and hasattr(mp.solutions, "hands")
    except Exception:
        return False


class MotionRuleDetector:
    def __init__(
        self,
        mapping: dict | None = None,
        swipe_threshold: float = 0.16,
        swipe_window: float = 0.45,
        cooldown: float = 0.9,
        max_num_hands: int = 1,
        min_detection_confidence: float = 0.5,
        min_tracking_confidence: float = 0.5,
        model_complexity: int = 0,
    ):
        import mediapipe as mp

        if not hasattr(mp, "solutions") or not hasattr(mp.solutions, "hands"):
            raise RuntimeError(
                "当前 mediapipe 版本没有 solutions.hands API；请安装 mediapipe==0.10.21（见 README 环境说明）。"
            )
        self.mp = mp
        self.hands = mp.solutions.hands.Hands(
            static_image_mode=False,
            max_num_hands=int(max_num_hands),
            model_complexity=int(model_complexity),
            min_detection_confidence=float(min_detection_confidence),
            min_tracking_confidence=float(min_tracking_confidence),
        )
        self.mapping = dict(mapping) if mapping is not None else dict(DEFAULT_MAPPING)
        self.swipe_threshold = float(swipe_threshold)
        self.swipe_window = float(swipe_window)
        self.cooldown = float(cooldown)
        self.traj: deque[tuple[float, float, float]] = deque(maxlen=90)
        self.last_sample_t = 0.0
        self.last_fire_t = -1e9
        self._track_start_t = 0.0
        self.warm = False

    # ------------------------------------------------------------------
    def reset(self) -> None:
        self.traj.clear()

    def warmup(self, frame_shape=(480, 640, 3)) -> None:
        """预热 MediaPipe 追踪器，避免首帧卡顿计入延迟。"""
        try:
            dummy = np.zeros(tuple(frame_shape), dtype=np.uint8)
            for _ in range(3):
                self.hands.process(dummy)
            self.reset()
            self.last_fire_t = -1e9
            self.warm = True
        except Exception:
            pass

    def _direction(self, dx: float, dy: float) -> str | None:
        th = self.swipe_threshold
        if abs(dx) >= th and abs(dx) >= 1.6 * abs(dy) + 1e-6:
            return "swipe_right" if dx > 0 else "swipe_left"
        if abs(dy) >= th and abs(dy) >= 1.6 * abs(dx) + 1e-6:
            return "swipe_down" if dy > 0 else "swipe_up"
        return None

    def process(self, frame_bgr: np.ndarray) -> dict:
        """处理一帧，返回手部信息 + 可能触发的挥动事件（每帧最多一个）。"""
        t0 = time.perf_counter()
        empty = {"event": None, "hand": False, "bbox": None, "landmarks": None,
                 "trail": [], "motion": None, "latency_ms": 0.0, "gesture_ready": False}
        if frame_bgr is None or getattr(frame_bgr, "size", 0) == 0:
            return empty
        h, w = frame_bgr.shape[:2]
        rgb = frame_bgr[:, :, ::-1]  # BGR -> RGB（只读视图，交给 mediapipe 前保持连续）
        rgb = np.ascontiguousarray(rgb)
        res = self.hands.process(rgb)
        now = time.perf_counter()

        if not res.multi_hand_landmarks:
            if self.traj and now - self.last_sample_t > 0.35:
                self.traj.clear()
                self._track_start_t = 0.0
            out = dict(empty)
            out["latency_ms"] = round((now - t0) * 1000.0, 2)
            return out

        lms = res.multi_hand_landmarks[0].landmark
        pts = np.array([[float(p.x) * w, float(p.y) * h] for p in lms], dtype=np.float32)
        cx = float(np.mean(pts[list(PALM_IDX), 0])) / w
        cy = float(np.mean(pts[list(PALM_IDX), 1])) / h
        x1, y1 = float(pts[:, 0].min()), float(pts[:, 1].min())
        x2, y2 = float(pts[:, 0].max()), float(pts[:, 1].max())

        if self.traj and now - self.last_sample_t > 0.35:
            self.traj.clear()
        if not self.traj:
            self._track_start_t = now
        self.traj.append((now, cx, cy))
        self.last_sample_t = now
        # 丢弃过旧轨迹（保留 2 倍窗口用于参考点选择）
        while len(self.traj) > 2 and now - self.traj[0][0] > self.swipe_window * 2.0:
            self.traj.popleft()

        event = None
        motion = None
        # 选一个约 swipe_window 秒前的参考点（若轨迹不够长，则用最早点；至少间隔 0.08s）
        ref = None
        if len(self.traj) >= 2:
            target_age = self.swipe_window
            best = min(self.traj, key=lambda s: abs((now - s[0]) - target_age))
            if now - best[0] >= 0.08:
                ref = best
        if ref is not None:
            dx = float(cx - ref[1])
            dy = float(cy - ref[2])
            motion = [round(dx, 4), round(dy, 4)]
            direction = self._direction(dx, dy)
            if (direction is not None and direction in self.mapping
                    and now - self.last_fire_t >= self.cooldown and now - self._track_start_t >= 0.12):
                # 轨迹方向一致性：参考点到当前点之间的各步在净位移方向上的投影应大多为正
                seg = [(s[0], s[1], s[2]) for s in self.traj if s[0] >= ref[0] - 1e-6]
                norm = (dx * dx + dy * dy) ** 0.5
                good = 0
                steps = 0
                for a, b in zip(seg, seg[1:]):
                    vx, vy = b[1] - a[1], b[2] - a[2]
                    L = (vx * vx + vy * vy) ** 0.5
                    if L < 1e-5:
                        continue
                    steps += 1
                    if (vx * dx + vy * dy) / (L * norm + 1e-9) > 0.2:
                        good += 1
                consistency = good / max(1, steps)
                if steps >= 2 and consistency >= 0.65:
                    conf = float(min(0.99, max(0.55, norm / (self.swipe_threshold * 1.6))))
                    spec = self.mapping[direction]
                    event = {
                        "label": spec.get("label", direction),
                        "label_cn": spec.get("label_cn", direction),
                        "action": dict(spec.get("action", {"type": "none"})),
                        "gesture": direction,
                        "confidence": round(conf, 4),
                        "delta_xy": [round(dx, 4), round(dy, 4)],
                        "consistent": round(consistency, 3),
                        "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
                    }
                    self.last_fire_t = now
                    self.traj.clear()
                    self.traj.append((now, cx, cy))  # 事件后保留当前点作为下一次的起点
                    self._track_start_t = now

        trail = [(int(p[1]), int(p[2])) for p in list(self.traj)[-14:]]
        return {
            "event": event,
            "hand": True,
            "bbox": [round(x1, 1), round(y1, 1), round(x2, 1), round(y2, 1)],
            "landmarks": [(int(p[0]), int(p[1])) for p in pts],
            "trail": trail,
            "motion": motion,
            "gesture_ready": ref is not None,
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 2),
        }

    def close(self) -> None:
        try:
            self.hands.close()
        except Exception:
            pass


if __name__ == "__main__":
    print("mediapipe_available:", mediapipe_available())
    det = MotionRuleDetector()
    print("mapping:", det.mapping)
    det.close()
