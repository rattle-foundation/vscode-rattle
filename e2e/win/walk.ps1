# A day of work on Windows: folders with a space and an umlaut, the real Windows package. Records `WALK|...` lines; a failed assert fails the case.
# Usage: walk.ps1 CASE...   (new new-space new-umlaut type borrow single nocompiler format hostile)
$ErrorActionPreference = "Continue"
if (-not $env:CI) { $env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows;C:\Windows\System32\WindowsPowerShell\v1.0" }
# CI sets RATTLE_WIN_PKG (the unpacked package) and runs this in the checkout; the test machine uses its own folders
$pkg = "C:\rattle\tools\pkg\rattle-x86_64-windows"
if ($env:RATTLE_WIN_PKG) { $pkg = $env:RATTLE_WIN_PKG }
$work = "C:\rattle\vscode-win\work"
if ($env:RATTLE_WIN_WORK) { $work = $env:RATTLE_WIN_WORK }
Set-Location $work
npx tsc -p e2e/tsconfig.json 2>&1 | Select-Object -First 10
npm run build 2>&1 | Select-Object -Last 1
$root = "C:\rattle\vscode-win\walk"
if ($env:RATTLE_WIN_ROOT) { $root = $env:RATTLE_WIN_ROOT }
$failed = $false
function NewPkg($dir, $name) {
  Remove-Item -Recurse -Force "$root\$dir" -ErrorAction SilentlyContinue
  New-Item -ItemType Directory -Force $root | Out-Null
  Push-Location $root
  & "$pkg\cargo-rattle.exe" new $dir --name $name 2>&1 | Out-Null
  Pop-Location
}
function Go($suite, $target, $pkgSetting) {
  $job = Start-Job -ScriptBlock {
    param($work, $suite, $target, $pkgSetting)
    if (-not $env:CI) { $env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows" }
    $env:RATTLE_PKG = $pkgSetting
    Set-Location $work
    node out\e2e\e2e\run.js $suite $target dark 2>&1 | Out-String -Width 400
  } -ArgumentList $work, $suite, $target, $pkgSetting
  if (Wait-Job $job -Timeout 400) { Receive-Job $job } else { "TIMEOUT"; Stop-Job $job; Get-Process Code* -ErrorAction SilentlyContinue | Stop-Process -Force }
}
foreach ($c in $args) {
  "##### $c"
  $out = switch ($c) {
    "new"        { NewPkg "hello" "hello"; Go "walk-new" "$root\hello" $pkg }
    "new-space"  { NewPkg "my proj" "myproj"; Go "walk-new" "$root\my proj" $pkg }
    "new-umlaut" { NewPkg "$([char]0xDC)bung gr$([char]0xF6)$([char]0xDF)e" "uebung"; Go "walk-new" "$root\$([char]0xDC)bung gr$([char]0xF6)$([char]0xDF)e" $pkg }
    "type"       { NewPkg "hello" "hello"; Go "walk-type" "$root\hello" $pkg }
    "borrow"     { NewPkg "hello" "hello"; Go "walk-borrow" "$root\hello" $pkg }
    "single"     { Remove-Item -Recurse -Force "$root\loose" -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Force "$root\loose" | Out-Null; [IO.File]::WriteAllText("$root\loose\loose.rt", "fn main() {}`n"); Go "walk-single" "$root\loose" $pkg }
    "format"     { NewPkg "my proj" "myproj"; Go "format-real" "$root\my proj" $pkg }
    "hostile"    { NewPkg "hello" "hello"; if (-not (Test-Path "$work\e2e\shims\hostile\python")) { Copy-Item -Recurse "$pkg\python" "$work\e2e\shims\hostile\python" }; Go "walk-hostile" "$root\hello" "$work\e2e\shims\hostile" }
    "nocompiler" { NewPkg "hello" "hello"; Go "walk-nocompiler" "$root\hello" "" }
  }
  if ($out -notmatch "e2e [a-z-]+ \(dark\): ok") { $failed = $true }
  $out -split "`n" | Where-Object { $_ -match "^WALK\||^e2e |rror|TIMEOUT|assert" } | ForEach-Object { $_.Substring(0, [Math]::Min(700, $_.Length)) }
}
if ($failed) { "FAILED"; exit 1 }
