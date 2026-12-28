# Signal Trader - setup aur repair. Python dhoondo/install karo, agent download karo, auto-start lagao, app kholo.
# Aapka record (data folder) kabhi nahi mitata.
$ErrorActionPreference = "Stop"
$repo = "ghostji8791-bit/signal-trader-agent"
$ravi = "F:\Cloud session by Ravi\Trading Agent"
if (Test-Path "F:\") { New-Item -ItemType Directory -Force -Path $ravi | Out-Null; $base = Join-Path $ravi "SignalTrader" }
else { $base = Join-Path $env:USERPROFILE "Documents\SignalTrader" }
Write-Host "Agent ka folder: $base"
# purana chalta hua agent band karo (naya folder se chalega)
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'trader\\(run|brain|app)\.py' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }
# sirf Signal Trader ki apni atki hui window (aapka Chrome / Edge nahi)
Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '--app=http://127\.0\.0\.1:\d+/app' } | ForEach-Object { try { Stop-Process -Id $_.ProcessId -Force } catch {} }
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
  if (-not $py) { Write-Host "Python install nahi ho paya. python.org se Python install karo ('Add to PATH' tick karke), phir ye dobara chalao." -ForegroundColor Red; pause; return }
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
Remove-Item (Join-Path $base "data\shortcut_v2.ok") -ErrorAction SilentlyContinue      # Desktop icon dobara sahi bane
Remove-Item (Join-Path $base "data\port.txt") -ErrorAction SilentlyContinue
Start-Process $pyw -ArgumentList "`"$run`"" -WorkingDirectory $base -WindowStyle Hidden
Write-Host "Agent chalu ho raha hai..."
$ok = $null; $pt = Join-Path $base "data\port.txt"
for ($n = 0; $n -lt 30 -and -not $ok; $n++) { Start-Sleep 2; try { $r = Invoke-RestMethod "http://127.0.0.1:$((Get-Content $pt -ErrorAction Stop | Select-Object -First 1).Trim())/ping" -TimeoutSec 3; if ($r.app -eq "signal-trader") { $ok = $r } } catch {} }
if ($ok) {
  Write-Host "Theek ho gaya. Agent chal raha hai (v$($ok.version)). App khol raha hoon..." -ForegroundColor Green
  Start-Sleep 7       # launcher khud icon bana kar app kholta hai
  if (-not (Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match '--app=http://127\.0\.0\.1:\d+/app' })) { Start-Process $pyw -ArgumentList "`"$(Join-Path $app 'trader\app.py')`"" -WorkingDirectory $base }
  Write-Host "Ab ye window band kar sakte ho."
} else {
  $o = @("SIGNAL TRADER REPAIR", "Python: $py", (& $py --version 2>&1 | Out-String).Trim(), "Folder: $base", "Version: $(Get-Content (Join-Path $app 'version.txt') -ErrorAction SilentlyContinue)")
  foreach ($f in @("launcher.log", "brain.err")) { $o += "--- $f"; $o += (Get-Content (Join-Path $base "data\$f") -Tail 25 -ErrorAction SilentlyContinue) }
  $o += "--- seedha chala kar"; $env:ST_BASE = $base; $env:PYTHONIOENCODING = "utf-8"
  $e = Join-Path $env:TEMP "st_err.txt"; $q2 = Start-Process $py -ArgumentList "`"$(Join-Path $app 'trader\brain.py')`"" -WorkingDirectory $base -WindowStyle Hidden -RedirectStandardError $e -PassThru
  Start-Sleep 8; try { Stop-Process -Id $q2.Id -Force -ErrorAction SilentlyContinue } catch {}; $o += (Get-Content $e -Tail 20 -ErrorAction SilentlyContinue)
  $t = ($o -join "`r`n") -replace '\d{6,}:[A-Za-z0-9_-]{30,}', '[token]' -replace 'github_pat_[A-Za-z0-9_]+', '[token]'
  Write-Host $t; try { Set-Clipboard $t } catch {}
  Write-Host "Agent chalu nahi hua. Upar wala text COPY ho chuka hai: Claude chat me paste (Ctrl+V) karo." -ForegroundColor Yellow
}
if (-not $env:ST_CI) { pause }
