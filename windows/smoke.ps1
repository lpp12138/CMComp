$ErrorActionPreference = 'Stop'
$dir = "$env:LOCALAPPDATA\Programs\CMComp"
# This test installs and then removes the production app. Never upgrade an
# existing installation, including one installed in a custom directory.
$uninstall = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\io.github.cmcomp.app_is1'
if ((Test-Path -LiteralPath $dir) -or (Test-Path "HKCU:\$uninstall") -or (Test-Path "HKLM:\$uninstall")) {
    throw 'CMComp already installed. Use a clean Windows test profile.'
}
function Invoke-Setup([string]$File) {
    $process = Start-Process -FilePath $File -ArgumentList '/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART' -Wait -PassThru
    if ($process.ExitCode -ne 0) { throw "$File exited with $($process.ExitCode)" }
}
$installer = Resolve-Path './output/CMComp-Windows-x64-Setup.exe'
Invoke-Setup $installer
try {
    $web = "$dir\wwwroot"
    $obsolete = "$web\assets\index-old00001.js"
    Set-Content $obsolete 'obsolete'
    Set-Content "$web\index.pending" 'interrupted'
    Invoke-Setup $installer
    if (Test-Path $obsolete) { throw 'Obsolete bundle not removed' }
    if (Test-Path "$web\index.pending") { throw 'Entry point not published' }
    foreach ($file in Get-ChildItem './output/windows/assets' -File) {
        if (!(Test-Path "$web\assets\$($file.Name)")) { throw "Missing $file" }
    }
    if ((Get-FileHash "$web\index.html").Hash -ne (Get-FileHash './output/windows/index.html').Hash) {
        throw 'Installed entry point differs from build'
    }
    powershell.exe -NoProfile -NonInteractive -File windows/check-window.ps1 -Executable "$dir\CMComp.exe"
    if ($LASTEXITCODE -ne 0) { throw 'Installed app startup test failed.' }
} finally {
    $log = "$env:LOCALAPPDATA\CMComp\startup.log"
    if (Test-Path $log) { Get-Content $log -Tail 20 }
    Invoke-Setup "$dir\unins000.exe"
}
if (Test-Path "$dir\CMComp.exe") { throw 'Uninstall left the executable behind.' }
