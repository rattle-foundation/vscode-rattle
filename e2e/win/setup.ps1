# Once per machine: Node, an embeddable Python, and the Windows Rattle package unpacked, all under C:\rattle\tools.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$t = "C:\rattle\tools"
New-Item -ItemType Directory -Force $t | Out-Null
if (-not (Test-Path "$t\node\node.exe")) {
  Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 "https://nodejs.org/dist/v20.20.2/node-v20.20.2-win-x64.zip" -OutFile "$t\node.zip"
  Expand-Archive "$t\node.zip" -DestinationPath $t -Force
  Rename-Item "$t\node-v20.20.2-win-x64" "$t\node"
}
if (-not (Test-Path "$t\pyembed\python.exe")) {
  Invoke-WebRequest -UseBasicParsing -TimeoutSec 120 "https://www.python.org/ftp/python/3.12.8/python-3.12.8-embed-amd64.zip" -OutFile "$t\py.zip"
  Expand-Archive "$t\py.zip" -DestinationPath "$t\pyembed" -Force
}
if (-not (Test-Path "$t\pkg\rattle-x86_64-windows\cargo-rattle.exe")) {
  New-Item -ItemType Directory -Force "$t\pkg" | Out-Null
  Expand-Archive $args[0] -DestinationPath "$t\pkg" -Force
}
& "$t\node\node.exe" --version
& "$t\pyembed\python.exe" --version
Get-ChildItem "$t\pkg\rattle-x86_64-windows" | Select-Object -First 30 Name
