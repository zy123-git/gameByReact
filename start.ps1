# 一键启动：手势识别服务 + 游戏开发服务器（后台运行，自动打开浏览器）
param([switch]$NoBrowser)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$logs = Join-Path $Root 'logs'
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$pidFile = Join-Path $logs 'dev-all.pid'
$outLog = Join-Path $logs 'dev-all.log'
$errLog = Join-Path $logs 'dev-all.err.log'

function Test-Port([int]$Port) {
    try {
        $c = Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction Stop
        return [bool]$c
    } catch {
        return $false
    }
}

# 如果已经在运行，直接提示
if (Test-Path $pidFile) {
    $oldPidText = (Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($oldPidText -and $oldPidText.Trim() -match '^\d+$') {
        $oldPid = [int]$oldPidText.Trim()
        if (Get-Process -Id $oldPid -ErrorAction SilentlyContinue) {
            Write-Host "服务已在运行（PID $oldPid）。如需重启，请先运行 stop.bat。" -ForegroundColor Yellow
            exit 0
        }
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}

$nodeCmd = Get-Command node -ErrorAction SilentlyContinue
if (-not $nodeCmd) {
    Write-Host "未找到 node，请先安装 Node.js 并确保它在 PATH 中。" -ForegroundColor Red
    exit 1
}
$node = $nodeCmd.Source

$gesturePorts = @(8765, 8785, 8786, 8787, 8788, 8789)
$beforePorts = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $_.LocalPort -ge 5173 -and $_.LocalPort -le 5185 } |
    Select-Object -ExpandProperty LocalPort -Unique)
$beforeGesturePorts = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
    Where-Object { $gesturePorts -contains $_.LocalPort } |
    Select-Object -ExpandProperty LocalPort -Unique)

Write-Host "正在启动手势服务 + 游戏开发服务器（首次加载模型约需 20~30 秒）..." -ForegroundColor Cyan
$proc = Start-Process -FilePath $node -ArgumentList @('scripts/dev-all.mjs') `
    -WorkingDirectory $Root -RedirectStandardOutput $outLog -RedirectStandardError $errLog `
    -WindowStyle Hidden -PassThru
Set-Content -Path $pidFile -Value $proc.Id -Encoding ASCII

$deadline = (Get-Date).AddSeconds(120)
$gestureReady = $false
$gesturePort = 8765
$vitePort = $null
while ((Get-Date) -lt $deadline) {
    Start-Sleep -Milliseconds 700
    if (-not (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue)) { break }

    if (-not $gestureReady) {
        $foundGesture = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
            Where-Object { $gesturePorts -contains $_.LocalPort -and $beforeGesturePorts -notcontains $_.LocalPort } |
            Select-Object -ExpandProperty LocalPort -Unique | Sort-Object)
        if ($foundGesture.Count -gt 0) {
            $gestureReady = $true
            $gesturePort = $foundGesture[0]
            Write-Host "手势服务已就绪: ws://127.0.0.1:$gesturePort" -ForegroundColor Green
        }
    }

    if ($gestureReady) {
        $nowPorts = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
            Where-Object { $_.LocalPort -ge 5173 -and $_.LocalPort -le 5185 } |
            Select-Object -ExpandProperty LocalPort -Unique)
        $newPort = $nowPorts | Where-Object { $beforePorts -notcontains $_ } | Sort-Object | Select-Object -First 1
        if ($newPort) {
            $vitePort = $newPort
            break
        }
    }
}

if (-not $vitePort) {
    Write-Host "启动失败或超时，最近日志：" -ForegroundColor Red
    if (Test-Path $errLog) { Get-Content $errLog -Tail 20 -ErrorAction SilentlyContinue }
    if (Test-Path $outLog) { Get-Content $outLog -Tail 30 -ErrorAction SilentlyContinue }
    if (Get-Process -Id $proc.Id -ErrorAction SilentlyContinue) {
        & taskkill /PID $proc.Id /T /F 2>$null | Out-Null
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
    exit 1
}

$url = "http://localhost:$vitePort"
Write-Host "启动成功！游戏地址: $url" -ForegroundColor Green
Write-Host "手势服务: ws://127.0.0.1:$gesturePort"
Write-Host "独立手势面板 / 排行榜 API: http://127.0.0.1:8766/（端口被占时自动顺延，实际端口见日志）" -ForegroundColor Cyan
Write-Host "日志文件: $outLog"
if (-not $NoBrowser) {
    Start-Process $url
}
