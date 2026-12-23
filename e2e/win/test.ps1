# Unit and Windows tests of the extension, on the Windows test machine. The lane's src is synced by win-vm; the build lives in work\ (node_modules stays).
$ErrorActionPreference = "Continue"
$env:PATH = "C:\rattle\tools\node;C:\Windows\System32;C:\Windows;C:\Windows\System32\WindowsPowerShell\v1.0"
$env:RATTLE_WIN_PKG = "C:\rattle\tools\pkg\rattle-x86_64-windows"
$src = "C:\rattle\vscode-win\src"; $work = "C:\rattle\vscode-win\work"
robocopy $src $work /MIR /XD node_modules out dist pkg /NFL /NDL /NJH /NJS /NP | Out-Null
Set-Location $work
npm install --no-audit --no-fund 2>&1 | Select-Object -Last 3
npm test 2>&1 | Out-String -Width 220 | Set-Content -Encoding ASCII "$work\test.log"
Get-Content "$work\test.log" | Select-Object -Last 70
