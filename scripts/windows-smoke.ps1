# Launch the release exe on the Windows runner and prove three things:
# the binary is a GUI app (no console), the webview ran, and Ctrl+D registered.
$ErrorActionPreference = "Stop"

$exe = Get-ChildItem "src-tauri\target\release\*.exe" |
  Where-Object { $_.Name -notlike "*setup*" } |
  Select-Object -First 1
if (-not $exe) { throw "release exe not found" }
Write-Host "exe $($exe.FullName) $($exe.Length) bytes"

$bytes = [System.IO.File]::ReadAllBytes($exe.FullName)
$pe = [BitConverter]::ToInt32($bytes, 0x3C)
$subsystem = [BitConverter]::ToUInt16($bytes, $pe + 24 + 68)
Write-Host "pe subsystem $subsystem"
if ($subsystem -ne 2) {
  throw "expected Windows GUI subsystem 2, got $subsystem (3 would be a console app)"
}

$env:QUICK_PRICE_SHOW = "1"
$proc = Start-Process -FilePath $exe.FullName -PassThru
try {
  Start-Sleep -Seconds 2
  if ($proc.HasExited) { throw "process exited immediately with $($proc.ExitCode)" }

  $log = Join-Path $env:LOCALAPPDATA "quick-price\app.log"
  $deadline = (Get-Date).AddSeconds(45)
  $text = ""
  do {
    Start-Sleep -Seconds 1
    if (Test-Path $log) { $text = Get-Content $log -Raw }
  } while (($text -notmatch "webview ready" -or $text -notmatch "updater check") -and (Get-Date) -lt $deadline)
  if (-not (Test-Path $log)) { throw "app.log was not written" }
  Write-Host $text
  if ($text -notmatch "hotkey registered") { throw "hotkey did not register" }
  if ($text -notmatch "webview ready") { throw "webview did not load" }
  if ($text -notmatch "tray ready") { throw "tray icon was not created" }
  if ($text -notmatch "updater check") { throw "updater check did not run" }

  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $bounds.Width, $bounds.Height
  $graphics = [System.Drawing.Graphics]::FromImage($bmp)
  $graphics.CopyFromScreen($bounds.Location, [System.Drawing.Point]::Empty, $bounds.Size)
  New-Item -ItemType Directory -Force -Path "docs" | Out-Null
  $bmp.Save("$PWD\docs\windows-smoke.png", [System.Drawing.Imaging.ImageFormat]::Png)
  $graphics.Dispose()
  $bmp.Dispose()
  Copy-Item $log "$PWD\docs\windows-smoke-app.log" -Force
  if ($text -notmatch "centered on monitor (-?\d+),(-?\d+)") { throw "overlay was not centered" }
  $cx = [int]$Matches[1]
  $cy = [int]$Matches[2]
  $work = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $midX = [int](($work.Left + $work.Right) / 2)
  $midY = [int](($work.Top + $work.Bottom) / 2)
  Write-Host "center $cx,$cy work-area-center $midX,$midY"
  if ([math]::Abs($cx - $midX) -gt 8 -or [math]::Abs($cy - $midY) -gt 8) {
    throw "overlay center $cx,$cy is not the work-area center $midX,$midY"
  }
  Write-Host "smoke ok"
  $tradeStatus = "not-run"
  try {
    $response = Invoke-WebRequest -Uri "https://www.pathofexile.com/api/trade2/search/poe2/Standard" -Method POST -Headers @{ "User-Agent" = "QuickPrice/0.1 (contact: github.com/adzj64)"; "X-Requested-With" = "XMLHttpRequest"; "Accept" = "application/json" } -ContentType "application/json" -Body '{"query":{"status":{"option":"available"},"type":"Engraved Bracers","stats":[{"type":"and","filters":[]}]},"sort":{"price":"asc"}}' -UseBasicParsing
    $tradeStatus = [string]$response.StatusCode
  } catch {
    $code = $_.Exception.Response.StatusCode.value__
    if (-not $code) { $code = "error" }
    $tradeStatus = [string]$code
  }
  Set-Content -Path "$PWD\docs\windows-trade-status.txt" -Value "trade search $tradeStatus"
  Write-Host "trade search $tradeStatus"
}
finally {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}
