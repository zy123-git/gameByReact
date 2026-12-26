# 手势控制 3D 滚球游戏

基于 18 类静态手势识别的 3D 跑酷游戏。前端为 React Router + React Three Fiber + Rapier，手势服务为 Python（YOLOv8n 手部检测 + MobileNetV2/ResNet18 分类）通过 WebSocket 推送状态。

详细操作见 [`操作手势说明.md`](./操作手势说明.md)。

## 一、环境要求

- **Node.js** ≥ 20（前端）
- **Python** 3.10 ~ 3.11（手势服务；numpy 1.26.x 与 torch 2.4 / opencv / mediapipe 兼容性最好）
- 摄像头（建议 25~40 cm 距离、光线充足）

## 二、快速启动

### 1. 前端依赖

```bash
npm install
```

### 2. Python 依赖（跨机器请严格锁版本）

建议先建独立虚拟环境，避免与系统包冲突：

```bash
python -m venv .venv-gesture
# Windows:
.venv-gesture\Scripts\activate
# Linux / macOS:
source .venv-gesture/bin/activate
```

按显卡选择 PyTorch 安装源，再安装其余依赖：

```bash
# 有 NVIDIA 显卡（需驱动支持 CUDA 12.4+，推理快约 3 倍）
pip install torch==2.4.1 torchvision==0.19.1 --index-url https://download.pytorch.org/whl/cu124

# 无 NVIDIA 显卡（CPU 推理）
pip install torch==2.4.1 torchvision==0.19.1 --index-url https://download.pytorch.org/whl/cpu

pip install -r gesture/requirements.txt
```

> **重要**：`websockets` 必须 ≥ 13（服务使用 `websockets.asyncio.server`）；`ultralytics`、`torchvision`、`numpy`、`opencv-python` 版本不一致会直接导致检测框与预处理差异、识别忽准忽不准。

### 3. 启动

- Windows：双击 `start.bat`（后台启动，自动打开浏览器；停止用 `stop.bat`）
- 命令行：

```bash
npm run dev:all          # 同时启动手势服务 + 游戏
npm run gesture          # 仅启动手势服务
```

进入游戏后点右下角「手势控制」→「开启」。独立手势面板在 `http://127.0.0.1:8766/`，可切换模型、调置信度、看实时预览。

若自动探测不到 Python 环境，可用环境变量指定解释器：

```bash
# Windows PowerShell
$env:GESTURE_PYTHON = "D:\path\to\python.exe"
npm run dev:all
```

其他可选环境变量：`GESTURE_CAMERA`（默认 `0`，摄像头编号）、`GESTURE_PORT`（默认 `8765`）、`GESTURE_UI_PORT`（默认 `8766`，控制面板与排行榜 API 端口）、`GESTURE_PYTHON`（手动指定 Python 解释器）。以上端口被其他程序占用时 `dev-all.mjs` 会自动换用备用端口，无需修改代码。

## 三、必需的模型文件（必须随仓库提交）

以下文件均位于 `gesture/models/`，是运行必需资产，**不能遗漏**；`.gitignore` 已放行这些文件：

| 文件 | 大小 | 用途 |
|---|---|---|
| `labels.json` | 4 KB | 18 类标签与中文名 |
| `hand_detector14.pt` | 6.5 MB | YOLOv8n 手部检测器 |
| `gesture14_mobilenetv2.pth` | 9.2 MB | 默认实时分类模型 |
| `gesture14_resnet18.pth` | 44.8 MB | 可选高精度分类模型 |

另外 `public/model/*.glb`（约 3.8 MB）是游戏中的 3D 障碍模型，同样需要完整克隆。

> 若缺少 `hand_detector14.pt`，识别器会静默降级为「整帧中心裁剪」，准确度和稳定性会大幅下降；服务启动时也会明确报出缺失文件。

## 四、选关与排行榜数据库

进入游戏先显示选关界面：顶部「开始游戏」按钮，下方 5 个固定关卡 + 1 个随机关卡。固定关卡使用固定随机种子，所有电脑地形与道具分布一致；随机关卡每次重新生成，不计榜。

- **签名登榜**：通关固定关卡后在结算页签上自己的名字，成绩写入 SQLite 数据库文件 `data/leaderboard.sqlite3`（首次运行自动创建，无需安装数据库或配置账号）。
- **排行榜展示**：选中固定关卡时右侧显示通关时间升序前 10 名（名次、玩家、通关时间、剩余血量）；数据从数据库实时读取，可点「刷新排行榜」。
- **无用户切换**：不再需要预先创建/切换用户，每次通关自由签名即可。
- **数据库文件**：已加入 `.gitignore`，不会随仓库上传；如需备份或汇总成绩，直接复制 `data/leaderboard.sqlite3` 即可（可用 DB Browser for SQLite 等工具打开）。

### 给二次开发者的调用方式

后端只有两个纯标准库 Python 文件，逐级解耦，改表结构或加字段不需要动前端：

| 文件 | 职责 |
|---|---|
| `gesture/leaderboard_db.py` | `LeaderboardDB` 类：建表、校验、查询、写入；改字段改 `SCHEMA_SQL` 与此类即可 |
| `gesture/leaderboard_api.py` | HTTP JSON 接口：可独立启动 `python gesture/leaderboard_api.py --port 8767`，也可由手势服务挂载 |
| `app/routes/scene-three/interface/leaderboard.ts` | 前端唯一 API 客户端：改接口地址/格式只需改此文件 |

HTTP 接口（默认挂在 `http://127.0.0.1:8766`，开发服务器已把 `/api` 代理过去）：

```bash
curl http://127.0.0.1:8766/api/leaderboard
curl "http://127.0.0.1:8766/api/leaderboard?level_id=level-1"
curl -X POST http://127.0.0.1:8766/api/leaderboard \
  -H "Content-Type: application/json" \
  -d '{"levelId":"level-1","playerName":"小明","timeMs":15400,"health":80}'
```

`records` 表字段：`id / level_id / player_name / time_ms / health / created_at`。
生产环境部署到其他主机时，可设置 `VITE_LEADERBOARD_API` 指向完整 API 基址（如 `http://127.0.0.1:8766/api`）。

## 五、识别不稳定的排查顺序

1. **模型文件是否齐全**：检查 `gesture/models/` 下 4 个文件与 `public/model/*.glb` 是否都在，单个文件最大约 45 MB（小于 GitHub 100 MB 单文件限制，无需 LFS）。
2. **Python 解释器是否正确**：`dev-all.mjs` 会自动寻找已装齐依赖的解释器；启动日志首行会打印实际使用的 Python 路径，确认不是缺依赖的系统 Python。
3. **依赖版本是否一致**：对照 `gesture/requirements.txt` 核对 `torch`、`torchvision`、`ultralytics`、`opencv-python`、`numpy`、`websockets`。
4. **摄像头差异**：不同摄像头的分辨率、曝光、镜像方向不同；可在 `http://127.0.0.1:8766/` 适当下调置信度阈值（默认 0.75），并确保手部完整入镜、光线均匀。
5. **硬件性能**：无 GPU 的电脑推理帧率会明显低于 28fps，前端确认手势需要连续 3 帧，会感觉响应变慢；建议启用 CUDA 版 PyTorch 或关闭多余浏览器标签、独立面板。
