# The whole end-to-end run on Windows (test-electron downloads a VS Code and starts it with this extension).
$ErrorActionPreference = "Continue"
$env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows;C:\Windows\System32\WindowsPowerShell\v1.0"
$pkg = "C:\rattle\tools\pkg\rattle-x86_64-windows"
$env:RATTLE_PKG = $pkg
$work = "C:\rattle\vscode-win\work"
Set-Location $work
npx tsc -p e2e/tsconfig.json 2>&1 | Select-Object -First 10
npm run build 2>&1 | Select-Object -Last 2
$ws = "C:\rattle\vscode-win\ws dir"
Remove-Item -Recurse -Force $ws -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $ws | Out-Null
Push-Location $ws
& "$pkg\cargo-rattle.exe" new "max proj" --name maxproj 2>&1 | ForEach-Object { "$_" }
Pop-Location
$job = Start-Job -ScriptBlock {
  param($work, $ws, $pkg)
  $env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows"
  $env:RATTLE_PKG = $pkg
  Set-Location $work
  node out\e2e\e2e\run.js win "$ws\max proj" dark 2>&1 | Out-String -Width 200
} -ArgumentList $work, $ws, $pkg
if (Wait-Job $job -Timeout 540) { Receive-Job $job } else { "TIMEOUT after 540 s"; Stop-Job $job; Get-Process Code* -ErrorAction SilentlyContinue | Stop-Process -Force }

# the AnTT part: a folder with spaces, the Lib.antt of the goal test, std mounted from the AnTT zip's lib
$aw = "C:\rattle\vscode-win\anttws dir\naturals"
$ant = "C:\rattle\tools\antt\antt-x86_64-windows"
Remove-Item -Recurse -Force "C:\rattle\vscode-win\anttws dir" -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$aw\src" | Out-Null
Copy-Item "$work\e2e\workspaces\antt-goal\src\Lib.antt" "$aw\src\Lib.antt"
$lib = ("$ant\lib").Replace("\", "/")
[System.IO.File]::WriteAllText("$aw\antt-project.json", ('{"name": "naturals", "mounts": {"std": "' + $lib + '"}}' + "`n"))
# the AnTT checker wants LF line endings in every file
[System.IO.File]::WriteAllText("$aw\src\Lib.antt", ([System.IO.File]::ReadAllText("$aw\src\Lib.antt") -replace "`r`n", "`n"))
$env:RATTLE_ANTT = "$ant\antt.exe"
$job2 = Start-Job -ScriptBlock {
  param($work, $aw, $pkg, $antt)
  $env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows"
  $env:RATTLE_PKG = $pkg; $env:RATTLE_ANTT = $antt
  Set-Location $work
  node out\e2e\e2e\run.js win-antt $aw dark 2>&1 | Out-String -Width 200
} -ArgumentList $work, $aw, $pkg, "$ant\antt.exe"
if (Wait-Job $job2 -Timeout 300) { Receive-Job $job2 } else { "TIMEOUT"; Stop-Job $job2; Get-Process Code* -ErrorAction SilentlyContinue | Stop-Process -Force }
