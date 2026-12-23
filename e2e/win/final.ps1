# The last run on Windows: the final Rattle and AnTT zips, and the extension as `code --install-extension` unpacks it from the .vsix.
$ErrorActionPreference = "Continue"
$env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows;C:\Windows\System32\WindowsPowerShell\v1.0"
$t = "C:\rattle\tools"; $fin = "$t\final"; $root = "C:\rattle\vscode-win"; $src = "$root\src"; $work = "$root\work"
Remove-Item -Recurse -Force $fin -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $fin | Out-Null
Expand-Archive "$src\pkg\final\rattle-x86_64-windows.zip" -DestinationPath $fin -Force
Expand-Archive "$src\pkg\final\antt-x86_64-windows.zip" -DestinationPath $fin -Force
Copy-Item -Recurse -Force "$t\pyembed" "$fin\rattle-x86_64-windows\python"
$pkg = "$fin\rattle-x86_64-windows"; $antt = "$fin\antt-x86_64-windows\antt.exe"
"== versions"; & "$pkg\cargo-rattle.exe" --version; & $antt --version | ForEach-Object { $_.Substring(0, [Math]::Min(60, $_.Length)) }

"== unit tests with the final package"
robocopy $src $work /MIR /XD node_modules out dist pkg .vscode-test /NFL /NDL /NJH /NJS /NP | Out-Null
Set-Location $work
npm install --no-audit --no-fund 2>&1 | Select-Object -Last 1
$env:RATTLE_WIN_PKG = $pkg
npm test 2>&1 | Out-String -Width 220 | Set-Content -Encoding ASCII "$work\test.log"
Select-String -Path "$work\test.log" -Pattern "^# (tests|pass|fail|skipped)" | ForEach-Object { $_.Line }
Select-String -Path "$work\test.log" -Pattern "^not ok" | ForEach-Object { $_.Line }

"== install the .vsix"
$code = (Get-ChildItem "$work\.vscode-test" -Recurse -Filter code.cmd | Select-Object -First 1).FullName
$ied = "$root\inst-ext"; $iud = "$root\inst-udd"
Remove-Item -Recurse -Force $ied, $iud -ErrorAction SilentlyContinue
& $code --extensions-dir $ied --user-data-dir $iud --install-extension "$src\pkg\final\rattle-0.1.0.vsix" 2>&1 | ForEach-Object { "$_" } | Select-Object -Last 3
Get-ChildItem $ied | Select-Object -ExpandProperty Name
$ext = (Get-ChildItem $ied -Directory | Where-Object { $_.Name -like "rattle-foundation.rattle-*" } | Select-Object -First 1).FullName
Get-ChildItem $ext | Select-Object -ExpandProperty Name
Get-Content "$ext\package.json" -Raw | Select-String -Pattern "files.eol" | ForEach-Object { "package.json has: files.eol" }

npx tsc -p e2e/tsconfig.json 2>&1 | Select-Object -First 5
$env:RATTLE_EXT_DIR = $ext; $env:RATTLE_PKG = $pkg; $env:RATTLE_ANTT = $antt

function Suite($name, $folder) {
  "== suite $name"
  $job = Start-Job -ScriptBlock {
    param($work, $name, $folder, $pkg, $antt, $ext)
    $env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows"
    $env:RATTLE_PKG = $pkg; $env:RATTLE_ANTT = $antt; $env:RATTLE_EXT_DIR = $ext
    Set-Location $work
    node out\e2e\e2e\run.js $name $folder dark 2>&1 | Out-String -Width 200
  } -ArgumentList $work, $name, $folder, $pkg, $antt, $ext
  if (Wait-Job $job -Timeout 300) { (Receive-Job $job) -split "`n" | Select-String -Pattern "^(diagnostics|after prove|said|antt diag|eol of|formatted by|message:|e2e |Exit code|.*AssertionError|.*Error:)" | ForEach-Object { $_.Line } }
  else { "TIMEOUT"; Stop-Job $job; Get-Process Code* -ErrorAction SilentlyContinue | Stop-Process -Force }
}

$ws = "$root\ws dir"
Remove-Item -Recurse -Force $ws -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $ws | Out-Null
Push-Location $ws; & "$pkg\cargo-rattle.exe" new "max proj" --name maxproj 2>&1 | ForEach-Object { "$_" }; Pop-Location
Suite "win" "$ws\max proj"
Suite "format-real" "$ws\max proj"

$aw = "$root\anttws dir\naturals"
Remove-Item -Recurse -Force "$root\anttws dir" -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force "$aw\src" | Out-Null
[System.IO.File]::WriteAllText("$aw\src\Lib.antt", ([System.IO.File]::ReadAllText("$work\e2e\workspaces\antt-goal\src\Lib.antt") -replace "`r`n", "`n"))
$lib = ("$fin\antt-x86_64-windows\lib").Replace("\", "/")
[System.IO.File]::WriteAllText("$aw\antt-project.json", ('{"name": "naturals", "mounts": {"std": "' + $lib + '"}}' + "`n"))
Suite "win-antt" $aw
Suite "win-lf" $aw
