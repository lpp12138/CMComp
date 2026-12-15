# Run after dotnet publish -o output/win-x64
param([Parameter(Mandatory)][version]$Version)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$output = Join-Path (Split-Path $PSScriptRoot) 'output'
if (!(Test-Path "$output/win-x64/CMComp.exe")) {
    throw 'Publish CMComp for win-x64 first.'
}

function Find-InnoCompiler {
    $command = Get-Command ISCC.exe -ErrorAction SilentlyContinue
    if ($command) { return $command.Source }
    foreach ($root in @(${env:ProgramFiles(x86)}, $env:ProgramFiles, "$env:LOCALAPPDATA/Programs")) {
        foreach ($major in 7, 6) {
            $path = Join-Path $root "Inno Setup $major/ISCC.exe"
            if (Test-Path $path) { return $path }
        }
    }
}

$compiler = Find-InnoCompiler
if (!$compiler) {
    choco install innosetup -y --no-progress
    $compiler = Find-InnoCompiler
    if (!$compiler) { throw 'Inno Setup compiler not found after installation.' }
}

$bootstrap = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703'
Invoke-WebRequest -Uri $bootstrap -OutFile "$output/MicrosoftEdgeWebview2Setup.exe" -MaximumRetryCount 3

# Inno Setup 6 ships Japanese but distributes Chinese separately. Use the
# translations from the 6.x source branch when not bundled locally.
$compilerDir = Split-Path $compiler
$defines = @("/DAppVersion=$Version")
foreach ($language in 'ChineseSimplified', 'ChineseTraditional') {
    $file = Join-Path $compilerDir "Languages/$language.isl"
    if (!(Test-Path $file)) {
        $uri = "https://raw.githubusercontent.com/jrsoftware/issrc/is6/Files/Languages/Unofficial/$language.isl"
        $file = "$output/$language.isl"
        Invoke-WebRequest -Uri $uri -OutFile $file -MaximumRetryCount 3
    }
    $defines += "/D$language=$file"
}

& $compiler @defines "$PSScriptRoot/installer.iss"
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed ($LASTEXITCODE)." }
