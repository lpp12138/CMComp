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

$downloadOptions = @{ UseBasicParsing = $true }
if ((Get-Command Invoke-WebRequest).Parameters.ContainsKey('MaximumRetryCount')) {
    $downloadOptions.MaximumRetryCount = 3
}
$bootstrap = 'https://go.microsoft.com/fwlink/p/?LinkId=2124703'
Invoke-WebRequest -Uri $bootstrap -OutFile "$output/MicrosoftEdgeWebview2Setup.exe" @downloadOptions

$signature = Get-AuthenticodeSignature "$output/MicrosoftEdgeWebview2Setup.exe"
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '(^|, )O=Microsoft Corporation(,|$)') {
    throw 'Invalid Microsoft WebView2 installer signature'
}

# Prefer bundled languages. The official Chinese files support Inno Setup
# 6.5+ and include the extraction and verification messages absent in is6/Unofficial.
$compilerDir = Split-Path $compiler
$defines = @("/DAppVersion=$Version")
foreach ($language in 'ChineseSimplified', 'ChineseTraditional') {
    $file = Join-Path $compilerDir "Languages/$language.isl"
    if (!(Test-Path $file)) {
        $uri = "https://raw.githubusercontent.com/jrsoftware/issrc/main/Files/Languages/$language.isl"
        $file = "$output/$language.isl"
        Invoke-WebRequest -Uri $uri -OutFile $file @downloadOptions
    }
    $defines += "/D$language=$file"
}

# Use the current Vite output, not stale files from a previous dotnet publish.
Get-ChildItem "$output/windows/assets" -File -Name |
    Set-Content "$output/bundles.txt" -Encoding UTF8
& $compiler @defines "$PSScriptRoot/installer.iss"
if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed ($LASTEXITCODE)." }
