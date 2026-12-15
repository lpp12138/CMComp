[Setup]
AppId=io.github.cmcomp.app
AppName=CMComp
AppVersion={#AppVersion}
VersionInfoVersion={#AppVersion}.0
AppPublisher=CMComp
AppSupportURL=https://github.com/lpp12138/CMComp
DefaultDirName={localappdata}\Programs\CMComp
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
UninstallDisplayIcon={app}\CMComp.exe
SetupIconFile=CMComp.ico
OutputDir=..\output
OutputBaseFilename=CMComp-Windows-x64-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "en"; MessagesFile: "compiler:Default.isl"
Name: "zhCN"; MessagesFile: "{#ChineseSimplified}"
Name: "zhTW"; MessagesFile: "{#ChineseTraditional}"
Name: "ja"; MessagesFile: "compiler:Languages\Japanese.isl"

[CustomMessages]
en.RuntimeError=Could not install Microsoft Edge WebView2. Check your internet connection and try again.
zhCN.RuntimeError=无法安装 Microsoft Edge WebView2。请检查网络连接后重试。
zhTW.RuntimeError=無法安裝 Microsoft Edge WebView2。請檢查網路連線後再試。
ja.RuntimeError=Microsoft Edge WebView2 をインストールできません。インターネット接続を確認して、もう一度お試しください。

[Files]
Source: "..\output\MicrosoftEdgeWebview2Setup.exe"; Flags: dontcopy
Source: "..\output\win-x64\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs

[InstallDelete]
; Only remove obsolete Vite bundles in the app-owned content directory.
Type: files; Name: "{app}\wwwroot\assets\*.js"
Type: files; Name: "{app}\wwwroot\assets\*.css"

[Icons]
Name: "{userprograms}\CMComp"; Filename: "{app}\CMComp.exe"
Name: "{userdesktop}\CMComp"; Filename: "{app}\CMComp.exe"

[Run]
Filename: "{app}\CMComp.exe"; Description: "{cm:LaunchProgram,CMComp}"; Flags: nowait postinstall skipifsilent

[Code]
function HasWebView2(Root: Integer): Boolean;
var
  Version: String;
begin
  Result := RegQueryStringValue(Root,
    'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}',
    'pv', Version) and (Version <> '') and (Version <> '0.0.0.0');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Result := '';
  if HasWebView2(HKLM32) or HasWebView2(HKCU) then Exit;
  ExtractTemporaryFile('MicrosoftEdgeWebview2Setup.exe');
  Exec(ExpandConstant('{tmp}\MicrosoftEdgeWebview2Setup.exe'), '/silent /install',
    '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Log(Format('WebView2 bootstrapper exit code %d', [ResultCode]));
  if not (HasWebView2(HKLM32) or HasWebView2(HKCU)) then
    Result := CustomMessage('RuntimeError');
end;
