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
  } while (($text -notmatch "webview ready") -and (Get-Date) -lt $deadline)
  if (-not (Test-Path $log)) { throw "app.log was not written" }
  Write-Host $text
  if ($text -notmatch "hotkey registered") { throw "hotkey did not register" }
  if ($text -notmatch "webview ready") { throw "webview did not load" }
  if ($text -notmatch "tray ready") { throw "tray icon was not created" }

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
  Write-Host "smoke ok"
}
finally {
  if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
}
