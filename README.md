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

进入游戏后点右下角「手势控制」→「开启」。独立手势面板在 `http://127.0.0.1:8766/`，可切换演示模型、调置信度、看实时预览（模型切换不影响游戏固定的最优模型）；面板中「可识别手势（18 类）」的卡片可点击查看该类典型示例图与手型说明。游戏内「打开手势面板 / 打开独立手势面板」按钮复用同一个命名窗口，多次点击只会聚焦已打开的面板，不会叠出多个窗口。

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
| `gesture14_resnet18.pth` | 44.8 MB | 可选深度模型（独立面板演示） |
| `traditional/svm_rbf/model.joblib` | 10.1 MB | 传统 HOG+LBP+SVM（独立面板演示对比） |
| `traditional/random_forest/model.joblib` | 10.1 MB | 传统 HOG+LBP+随机森林（独立面板演示对比） |

另外 `public/model/*.glb`（约 3.8 MB）是游戏中的 3D 障碍模型，同样需要完整克隆。

**模型选择说明**：独立手势面板（`http://127.0.0.1:8766/`）可选 4 个模型——MobileNetV2（18 类测试准确率 98.48%）、ResNet18（98.38%）、传统 HOG+LBP+SVM（85.96%）、传统 HOG+LBP+随机森林（76.36%）。面板切换只改变面板自身的演示/对比结果；**游戏识别固定使用最优的 MobileNetV2**，不受面板切换影响（服务端状态顶层字段只输出 MobileNetV2 结果，演示结果单独放在 `demo` 字段）。传统模型复用游戏检测框，SVM 置信度为决策函数经 Softmax 归一化，随机森林为投票概率。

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
5. **硬件性能**：手势服务默认按摄像头新帧处理（推理上限 60fps，向摄像头请求 60fps；本机实测摄像头实际输出约 30fps），无 GPU 的电脑推理帧率会明显低于此值，会感觉响应变慢；建议启用 CUDA 版 PyTorch 或关闭多余浏览器标签、独立面板。


## 五、手势映射设置与开始前速览

- 开始前界面会自动弹出「本局手势功能速览」：7 个动作（移动 / 跳跃 / 开始 / 重开 / 道具栏 1-3）分别显示当前绑定的手势与参考图；参考图优先取自统一测试集中该手势预测正确、清晰可辨的最高置信度样本，卡片角标显示置信度；握拳类因原最高样本过小偏糊，改取清晰候选（92.41%）。
- 进入游戏后速览自动收起为右下角「手势指南 / 映射设置」快捷入口，可随时点开查看。
- 「手势映射设置」支持为每个动作从 18 类手势中重新选择绑定，占用手势自动互换，修改立即生效并持久化到 localStorage；`useGesture.ts`、`GestureHud.tsx`、道具栏与重开提示均动态读取映射。
- 默认映射：张掌（`palm`）移动、握拳（`pause`）跳跃、`start` 开始、`dislike` 重新开始、`like` / `ok` / `vol_up` 对应道具栏 1 / 2 / 3；可在设置界面恢复默认。
- 其他界面按钮接入方式见 `app/routes/scene-three/gesture-mapping/README.md`（提供 `gestureMappingUi` 命令式 API、`GestureGuideButton` / `GestureMappingSettingsButton` 组件与 `useGestureMappingStore`）。
- 参考图资源位于 `public/gesture-covers/<类别>.jpg`。

## 六、控制面板手势示例与单窗口入口

- **手势示例灯箱**：独立面板「可识别手势（18 类）」改成带缩略图的可点击卡片，点击任意卡片弹出示例灯箱，展示该类典型样本图（320×320）、置信度角标、手型说明、默认用途与样本来源；支持 ← / → 切换、Esc 或点击遮罩关闭，识别中的手势会显示「当前识别中」标记。示例资料见 `gesture/gesture_guide.json`，缩略图在 `public/gesture-covers/`，由手势服务通过 `GET /api/gestures` 与 `GET /covers/<label>.jpg` 提供（需重启手势服务使新路由生效）。
- **单窗口复用**：`app/routes/scene-three/input/gestureConsole.ts` 封装 `openGestureConsole()`，以固定窗口名 `gameByReact-gesture-console` 打开面板；再次点击会聚焦已有窗口，仅在窗口被关闭后重新打开。其他界面按钮可直接导入调用。
