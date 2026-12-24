# 一键停止：结束手势识别服务与游戏开发服务器
$ErrorActionPreference = 'SilentlyContinue'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$logs = Join-Path $Root 'logs'
$pidFile = Join-Path $logs 'dev-all.pid'
$stopped = $false

function Stop-ProcessTree([int]$TargetPid) {
    & taskkill /PID $TargetPid /T /F 2>$null | Out-Null
}

# 1) 通过 PID 文件停止 dev-all 进程树（会连同 Python 手势服务和 Vite 一起结束）
if (Test-Path $pidFile) {
    $pidText = Get-Content $pidFile -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($pidText -and $pidText.Trim() -match '^\d+$') {
        $targetPid = [int]$pidText.Trim()
        if (Get-Process -Id $targetPid -ErrorAction SilentlyContinue) {
            Write-Host "停止 dev-all 进程树（PID $targetPid）..." -ForegroundColor Yellow
            Stop-ProcessTree $targetPid
            $stopped = $true
        }
    }
    Remove-Item $pidFile -Force -ErrorAction SilentlyContinue
}

# 2) 清理残留的桥接服务 / 开发服务器进程
$procs = Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.Name -match '^(python|pythonw|node)\.exe$' -and $_.CommandLine -and (
        ($_.CommandLine -like '*bridge_server.py*') -or
        ($_.CommandLine -like '*dev-all.mjs*') -or
        ($_.CommandLine -like '*react-router*' -and $_.CommandLine -like '*gameByReact-main*')
    )
}
foreach ($p in $procs) {
    Write-Host "清理残留进程: $($p.Name)（PID $($p.ProcessId)）" -ForegroundColor Yellow
    Stop-ProcessTree ([int]$p.ProcessId)
    $stopped = $true
}

# 3) 按端口兜底：8765（手势服务）与 5173~5180（Vite）
$ports = @(8765, 5173, 5174, 5175, 5176, 5177, 5178, 5179, 5180)
foreach ($port in $ports) {
    $conns = Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue
    foreach ($c in $conns) {
        $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($c.OwningProcess)" -ErrorAction SilentlyContinue
        if ($p -and $p.CommandLine -and (
                $p.CommandLine -like '*bridge_server.py*' -or
                $p.CommandLine -like '*dev-all.mjs*' -or
                $p.CommandLine -like '*react-router*'
            )) {
            Write-Host "停止端口 $port 上的服务（PID $($p.ProcessId)）..." -ForegroundColor Yellow
            Stop-ProcessTree ([int]$p.ProcessId)
            $stopped = $true
        }
    }
}

if ($stopped) {
    Write-Host "已停止所有手势识别与游戏服务。" -ForegroundColor Green
} else {
    Write-Host "没有发现运行中的手势识别或游戏服务。" -ForegroundColor Yellow
}
