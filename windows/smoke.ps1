$ErrorActionPreference = 'Stop'
$dir = "$env:LOCALAPPDATA\Programs\CMComp"
function Invoke-Setup([string]$File) {
    $process = Start-Process -FilePath $File -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART' -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "$File exited with $($process.ExitCode)" }
}
$installer = Resolve-Path './output/CMComp-Windows-x64-Setup.exe'
Invoke-Setup $installer
try {
    Invoke-Setup $installer
    node windows/smoke.mjs "$dir\CMComp.exe"
    if ($LASTEXITCODE -ne 0) { throw 'Installed app startup test failed.' }
} finally {
    Invoke-Setup "$dir\unins000.exe"
}
if (Test-Path "$dir\CMComp.exe") { throw 'Uninstall left the executable behind.' }
