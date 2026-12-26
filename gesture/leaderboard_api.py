"""排行榜 HTTP API（Python 标准库，零第三方依赖）。

两种用法：
1. 随手势服务一起启动：bridge_server.py 会把 /api/leaderboard 挂到控制面板端口（默认 8766）。
2. 独立启动（不跑摄像头也能用）：
       python gesture/leaderboard_api.py --port 8767

接口：
  GET  /api/leaderboard                  -> {"ok": true, "records": {"level-1": [...]}}
  GET  /api/leaderboard?level_id=level-1 -> {"ok": true, "levelId": "level-1", "records": [...]}
  POST /api/leaderboard                  body: {"levelId": "level-1", "playerName": "小明",
                                                "timeMs": 15400, "health": 80}
                                         -> {"ok": true, "rank": 2, "records": [...]}
  GET  /health                           -> {"ok": true}

每条成绩字段：id / levelId / playerName / timeMs / health / createdAt。
要增加接口或改数据结构，只需修改本文件和 leaderboard_db.py，前端调用见
app/routes/scene-three/interface/leaderboard.ts。
"""
from __future__ import annotations

import argparse
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import parse_qs, urlparse

from leaderboard_db import DEFAULT_DB_PATH, LeaderboardDB

API_PATH = "/api/leaderboard"
MAX_BODY_BYTES = 8192


def _send_json(handler: BaseHTTPRequestHandler, status: int, payload: dict) -> None:
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(data)))
    handler.send_header("Cache-Control", "no-store")
    handler.send_header("Access-Control-Allow-Origin", "*")
    handler.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    handler.send_header("Access-Control-Allow-Headers", "Content-Type")
    handler.end_headers()
    handler.wfile.write(data)


def _read_json_body(handler: BaseHTTPRequestHandler) -> dict:
    try:
        length = int(handler.headers.get("Content-Length", "0"))
    except ValueError as exc:
        raise ValueError("Content-Length 不合法") from exc
    if length <= 0 or length > MAX_BODY_BYTES:
        raise ValueError("请求体为空或过大")
    raw = handler.rfile.read(length)
    try:
        body = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("请求体不是合法的 JSON") from exc
    if not isinstance(body, dict):
        raise ValueError("请求体必须是 JSON 对象")
    return body


def handle_api(
    handler: BaseHTTPRequestHandler,
    db: LeaderboardDB,
    method: str,
    raw_path: str,
) -> bool:
    """处理 API 路由；命中返回 True，未命中返回 False 交给原有静态服务处理。"""
    parsed = urlparse(raw_path)
    path = parsed.path.rstrip("/") or "/"
    if path not in (API_PATH, "/health"):
        return False

    if method == "OPTIONS":
        _send_json(handler, 200, {"ok": True})
        return True

    if path == "/health":
        _send_json(handler, 200, {"ok": True, "db": str(db.db_path)})
        return True

    try:
        if method == "GET":
            query = parse_qs(parsed.query)
            level_id = query.get("level_id", [None])[0]
            limit = int(query.get("limit", [10])[0])
            result = db.get_records(level_id, limit)
            if level_id:
                _send_json(handler, 200, {"ok": True, "levelId": level_id, "records": result})
            else:
                _send_json(handler, 200, {"ok": True, "records": result})
            return True

        if method == "POST":
            body = _read_json_body(handler)
            rank, records = db.add_record(
                body.get("levelId", ""),
                body.get("playerName", ""),
                body.get("timeMs"),
                body.get("health"),
            )
            _send_json(handler, 201, {"ok": True, "rank": rank, "records": records})
            return True

        _send_json(handler, 405, {"ok": False, "error": "不支持的请求方法"})
        return True
    except ValueError as exc:
        _send_json(handler, 400, {"ok": False, "error": str(exc)})
        return True
    except Exception as exc:  # noqa: BLE001 - 保证 API 异常不会打断控制面板服务
        _send_json(handler, 500, {"ok": False, "error": f"服务器错误: {exc}"})
        return True


def make_handler(db: LeaderboardDB):
    """生成可挂载到任意 ThreadingHTTPServer 的 Handler 类。"""

    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            if not handle_api(self, db, "GET", self.path):
                self.send_error(404)

        def do_POST(self):
            if not handle_api(self, db, "POST", self.path):
                self.send_error(404)

        def do_OPTIONS(self):
            if not handle_api(self, db, "OPTIONS", self.path):
                self.send_error(404)

        def log_message(self, fmt, *args):
            pass

    return Handler


def start_api_server(host: str, port: int, db: LeaderboardDB):
    """独立启动排行榜 HTTP 服务，返回 (httpd, thread)；端口冲突时返回 (None, None)。"""
    try:
        httpd = ThreadingHTTPServer((host, port), make_handler(db))
    except OSError as exc:
        print(f"[leaderboard] 端口 {port} 启动失败: {exc}", flush=True)
        return None, None
    thread = Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, thread


def main() -> None:
    ap = argparse.ArgumentParser(description="排行榜 SQLite HTTP API（可独立运行）")
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8767)
    ap.add_argument("--db", default=str(DEFAULT_DB_PATH), help="SQLite 数据库文件路径")
    args = ap.parse_args()

    db = LeaderboardDB(Path(args.db))
    httpd, _ = start_api_server(args.host, args.port, db)
    if httpd is None:
        raise SystemExit(1)
    print(f"[leaderboard] 数据库: {db.db_path}", flush=True)
    print(f"[leaderboard] API: http://{args.host}:{args.port}{API_PATH}", flush=True)
    print("[leaderboard] 按 Ctrl+C 停止", flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        httpd.server_close()


if __name__ == "__main__":
    main()
