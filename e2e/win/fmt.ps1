# Format Document on Windows with a package that has rattle_format: unit tests with the real cargo-rattle.exe, then the end-to-end suite format-real.
$ErrorActionPreference = "Continue"
$env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows;C:\Windows\System32\WindowsPowerShell\v1.0"
$t = "C:\rattle\tools"; $r2 = "$t\r2"; $root = "C:\rattle\vscode-win"; $src = "$root\src"; $work = "$root\work"
Remove-Item -Recurse -Force $r2 -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $r2 | Out-Null
Expand-Archive "$src\pkg\r2\rattle-x86_64-windows.zip" -DestinationPath $r2 -Force
Copy-Item -Recurse -Force "$t\pyembed" "$r2\rattle-x86_64-windows\python"
$pkg = "$r2\rattle-x86_64-windows"
"== zip sha256: " + (Get-FileHash "$src\pkg\r2\rattle-x86_64-windows.zip" -Algorithm SHA256).Hash
& "$pkg\cargo-rattle.exe" --version
Get-ChildItem "$pkg\rattle_format.exe" | ForEach-Object { "rattle_format.exe " + $_.Length }
robocopy $src $work /MIR /XD node_modules out dist pkg .vscode-test /NFL /NDL /NJH /NJS /NP | Out-Null
Set-Location $work
npm install --no-audit --no-fund 2>&1 | Select-Object -Last 1
$env:RATTLE_WIN_PKG = $pkg
npm test 2>&1 | Out-String -Width 220 | Set-Content -Encoding ASCII "$work\test.log"
Select-String -Path "$work\test.log" -Pattern "^# (tests|pass|fail|skipped)|windows fmt error|^not ok" | ForEach-Object { $_.Line }
npx tsc -p e2e/tsconfig.json 2>&1 | Select-Object -First 5
npm run build 2>&1 | Select-Object -Last 1
$ws = "$root\ws dir"
Remove-Item -Recurse -Force $ws -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $ws | Out-Null
Push-Location $ws; & "$pkg\cargo-rattle.exe" new "max proj" --name maxproj 2>&1 | ForEach-Object { "$_" }; Pop-Location
"== suite format-real"
$job = Start-Job -ScriptBlock {
  param($work, $folder, $pkg)
  $env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows"
  $env:RATTLE_PKG = $pkg
  Set-Location $work
  node out\e2e\e2e\run.js format-real $folder dark 2>&1 | Out-String -Width 200
} -ArgumentList $work, "$ws\max proj", $pkg
if (Wait-Job $job -Timeout 300) { (Receive-Job $job) -split "`n" | Select-String -Pattern "^(formatted by|message:|e2e |Exit code|.*AssertionError|.*Error:)" | ForEach-Object { $_.Line } }
else { "TIMEOUT"; Stop-Job $job; Get-Process Code* -ErrorAction SilentlyContinue | Stop-Process -Force }
