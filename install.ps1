# Signal Trader - ek baar ka setup. Python dhoondo/install karo, agent download karo, auto-start lagao.
$ErrorActionPreference = "Stop"
$repo = "ghostji8791-bit/signal-trader-agent"
$ravi = "F:\Cloud session by Ravi\Trading Agent"
if (Test-Path "F:\") { New-Item -ItemType Directory -Force -Path $ravi | Out-Null; $base = Join-Path $ravi "SignalTrader" }
else { $base = Join-Path $env:USERPROFILE "Documents\SignalTrader" }
Write-Host "Agent ka folder: $base"
# purana chalta hua agent band karo (naya folder se chalega)
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'trader\\(run|brain)\.py' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }
Start-Sleep 2
$app  = Join-Path $base "app"
Write-Host "== Signal Trader setup ==" -ForegroundColor Cyan

function Find-Python {
  foreach ($c in @("py","python")) {
    try { $p = & $c -c "import sys;print(sys.executable)" 2>$null; if ($p -and (Test-Path $p) -and ($p -notmatch "WindowsApps")) { return $p } } catch {}
  }
  $g = Get-ChildItem "$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe" -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
  if ($g) { return $g.FullName }
  return $null
}
$py = Find-Python
if (-not $py) {
  Write-Host "Python nahi mila, install kar raha hoon (2-3 minute)..." -ForegroundColor Yellow
  winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements | Out-Null
  $py = Find-Python
  if (-not $py) { Write-Host "Python install nahi ho paya. python.org se Python install karo ('Add to PATH' tick karke), phir ye dobara chalao." -ForegroundColor Red; pause; exit 1 }
}
Write-Host "Python: $py"

New-Item -ItemType Directory -Force -Path $app, (Join-Path $base "data") | Out-Null
$zip = Join-Path $env:TEMP "signal-trader.zip"
Write-Host "Agent download ho raha hai..."
Invoke-WebRequest "https://codeload.github.com/$repo/zip/refs/heads/main" -OutFile $zip -UseBasicParsing
$tmp = Join-Path $env:TEMP "signal-trader-x"
if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
Expand-Archive $zip $tmp -Force
$top = Get-ChildItem $tmp | Select-Object -First 1
Copy-Item (Join-Path $top.FullName "*") $app -Recurse -Force

# Chrome extension wala folder bhi update karo
foreach ($d in @("$env:USERPROFILE\Documents\SignalAgent", "$env:USERPROFILE\OneDrive\Documents\SignalAgent")) {
  if (Test-Path (Join-Path $d "manifest.json")) {
    $sec = Join-Path $d "secret.json"
    if (-not (Test-Path $sec)) {
      $src = Get-Content (Join-Path $d "background.js") -Raw
      $t = [regex]::Match($src, 'token:\s*"(\d+:[A-Za-z0-9_-]+)"'); $c = [regex]::Match($src, 'chatId:\s*"(-?\d+)"')
      if ($t.Success -and $c.Success) { (@{ token = $t.Groups[1].Value; chatId = $c.Groups[1].Value } | ConvertTo-Json) | Out-File $sec -Encoding ascii }
    }
    Copy-Item (Join-Path $top.FullName "extension\*") $d -Recurse -Force
    Write-Host "Chrome extension update: $d"
  }
}

$pyw = Join-Path (Split-Path $py) "pythonw.exe"; if (-not (Test-Path $pyw)) { $pyw = $py }
$run = Join-Path $app "trader\run.py"
$startup = [Environment]::GetFolderPath("Startup")
$q = '"'
$line = 'CreateObject("WScript.Shell").Run ' + $q+$q+$q + $pyw + $q+$q + ' ' + $q+$q + $run + $q+$q+$q + ', 0, False'
$line | Out-File (Join-Path $startup "SignalTrader.vbs") -Encoding ascii
Start-Process $pyw -ArgumentList "`"$run`"" -WorkingDirectory $base -WindowStyle Hidden
Start-Sleep 4
try { $r = Invoke-RestMethod "http://127.0.0.1:8765/ping" -TimeoutSec 5; Write-Host "Trader agent chal raha hai (v$($r.version)). Ab ye window band kar sakte ho." -ForegroundColor Green }
catch { Write-Host "Agent shuru ho raha hai... 1 minute baad Telegram par message aayega." -ForegroundColor Yellow }
pause
