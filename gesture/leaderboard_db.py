"""关卡排行榜数据库（SQLite，纯 Python 标准库，零第三方依赖）。

设计目标：其他电脑克隆项目后无需安装数据库或配置账号，首次写入时自动创建
`data/leaderboard.sqlite3`。所有 SQL 集中在此文件，方便修改表结构或添加字段。

直接调用示例：
    from leaderboard_db import LeaderboardDB
    db = LeaderboardDB()
    db.add_record("level-1", "小明", 15400, 80)
    print(db.get_records("level-1"))

独立启动 HTTP 接口：
    python gesture/leaderboard_api.py --port 8767
"""
from __future__ import annotations

import re
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "leaderboard.sqlite3"

# 每个固定关卡按通关时间升序保留的名次数
DEFAULT_LIMIT = 10
MAX_NAME_LENGTH = 16
# 最短有效通关时间：少于 1 秒只可能由重开/计时 bug 产生，直接拒绝并清理历史脏数据
MIN_VALID_TIME_MS = 1000
LEVEL_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{1,40}$")

# 如需扩展字段（如关卡版本、手势模式），在此修改表结构并在 LeaderboardDB 中
# 增加对应参数；HTTP 接口只做参数转发，无需改动。
SCHEMA_SQL = """
CREATE TABLE IF NOT EXISTS records (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    level_id TEXT NOT NULL,
    player_name TEXT NOT NULL,
    time_ms INTEGER NOT NULL,
    health INTEGER NOT NULL,
    created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_records_level_rank
    ON records(level_id, time_ms ASC, health DESC, id ASC);
"""


def validate_level_id(level_id: str) -> str:
    value = str(level_id).strip()
    if not LEVEL_ID_PATTERN.match(value):
        raise ValueError("关卡 ID 不合法")
    return value


def validate_player_name(name: str) -> str:
    value = "".join(ch for ch in str(name) if ch.isprintable()).strip()
    if not value:
        raise ValueError("请填写昵称")
    return value[:MAX_NAME_LENGTH]


def validate_score(time_ms: object, health: object) -> tuple[int, int]:
    try:
        elapsed = int(time_ms)
        remain = int(health)
    except (TypeError, ValueError) as exc:
        raise ValueError("成绩数据格式不正确") from exc
    if elapsed < MIN_VALID_TIME_MS or elapsed > 86_400_000:
        raise ValueError("通关时间超出合理范围（至少 1 秒）")
    if remain < 0 or remain > 100:
        raise ValueError("剩余血量超出合理范围")
    return elapsed, remain


class LeaderboardDB:
    """线程安全的排行榜读写封装；每个请求独立连接，避免跨线程共享 sqlite3 连接。"""

    def __init__(self, db_path: str | Path | None = None):
        self.db_path = Path(db_path) if db_path else DEFAULT_DB_PATH
        self.init()

    @contextmanager
    def _connect(self):
        """每次请求独立连接并确保关闭，避免 Windows 下句柄泄漏与跨线程共享。"""
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), timeout=10.0)
        conn.row_factory = sqlite3.Row
        try:
            conn.execute("PRAGMA journal_mode=WAL")
            yield conn
            conn.commit()
        finally:
            conn.close()

    def init(self) -> None:
        with self._connect() as conn:
            conn.executescript(SCHEMA_SQL)
            # 清理此前计时 bug 产生的 0 秒级脏记录（幂等，老数据库升级时自动生效）
            conn.execute("DELETE FROM records WHERE time_ms < ?", (MIN_VALID_TIME_MS,))

    def get_records(self, level_id: str | None = None, limit: int = DEFAULT_LIMIT) -> list[dict] | dict[str, list[dict]]:
        """不传 level_id 时返回所有关卡的排行榜字典，传则返回单个关卡的列表。"""
        limit = max(1, min(int(limit), 100))
        with self._connect() as conn:
            if level_id is None:
                rows = conn.execute(
                    """
                    SELECT id, level_id, player_name, time_ms, health, created_at
                    FROM records
                    ORDER BY time_ms ASC, health DESC, id ASC
                    """
                ).fetchall()
                result: dict[str, list[dict]] = {}
                for row in rows:
                    result.setdefault(row["level_id"], []).append(self._to_dict(row))
                return {k: v[:limit] for k, v in result.items()}

            lid = validate_level_id(level_id)
            rows = conn.execute(
                """
                SELECT id, level_id, player_name, time_ms, health, created_at
                FROM records
                WHERE level_id = ?
                ORDER BY time_ms ASC, health DESC, id ASC
                LIMIT ?
                """,
                (lid, limit),
            ).fetchall()
            return [self._to_dict(row) for row in rows]

    def add_record(
        self,
        level_id: str,
        player_name: str,
        time_ms: int | str,
        health: int | str,
        limit: int = DEFAULT_LIMIT,
    ) -> tuple[int | None, list[dict]]:
        """写入一条通关成绩，返回 (名次, 该关卡当前排行榜)；名次从 1 开始，未进榜为 None。"""
        lid = validate_level_id(level_id)
        name = validate_player_name(player_name)
        elapsed, remain = validate_score(time_ms, health)
        now_ms = int(time.time() * 1000)
        limit = max(1, min(int(limit), 100))

        with self._connect() as conn:
            cursor = conn.execute(
                """
                INSERT INTO records (level_id, player_name, time_ms, health, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (lid, name, elapsed, remain, now_ms),
            )
            record_id = cursor.lastrowid
            rows = conn.execute(
                """
                SELECT id, level_id, player_name, time_ms, health, created_at
                FROM records
                WHERE level_id = ?
                ORDER BY time_ms ASC, health DESC, id ASC
                LIMIT ?
                """,
                (lid, limit),
            ).fetchall()
            records = [self._to_dict(row) for row in rows]
            rank = next((i + 1 for i, r in enumerate(records) if r["id"] == record_id), None)
            return rank, records

    @staticmethod
    def _to_dict(row: sqlite3.Row) -> dict:
        return {
            "id": row["id"],
            "levelId": row["level_id"],
            "playerName": row["player_name"],
            "timeMs": row["time_ms"],
            "health": row["health"],
            "createdAt": row["created_at"],
        }
