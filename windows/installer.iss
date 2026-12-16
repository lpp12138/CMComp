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
Source: "..\output\win-x64\*"; Excludes: "\wwwroot\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs
Source: "..\output\windows\*"; Excludes: "\index.html"; DestDir: "{app}\wwwroot"; Flags: ignoreversion recursesubdirs
Source: "..\output\windows\index.html"; DestDir: "{app}\wwwroot"; DestName: "index.pending"; Flags: ignoreversion
Source: "..\output\bundles.txt"; DestDir: "{app}\wwwroot"; Flags: ignoreversion

[UninstallDelete]
Type: files; Name: "{app}\wwwroot\index.html"

[Icons]
Name: "{userprograms}\CMComp"; Filename: "{app}\CMComp.exe"
Name: "{userdesktop}\CMComp"; Filename: "{app}\CMComp.exe"

[Run]
Filename: "{app}\CMComp.exe"; Description: "{cm:LaunchProgram,CMComp}"; Flags: nowait postinstall skipifsilent

[Code]
function MoveFileEx(Source, Target: String; Flags: Cardinal): LongBool;
  external 'MoveFileExW@kernel32.dll stdcall';

procedure PublishIndex;
var
  Root: String;
begin
  Root := ExpandConstant('{app}\wwwroot\');
  { Swap on the same volume only after all bundles are available. }
  if not MoveFileEx(Root + 'index.pending', Root + 'index.html', 1) then
    RaiseException(SysErrorMessage(DLLGetLastError));
end;

procedure RemoveOldBundles(Pattern: String; Bundles: TStringList);
var
  Folder: String;
  Entry: TFindRec;
begin
  Folder := ExpandConstant('{app}\wwwroot\assets\');
  if FindFirst(Folder + Pattern, Entry) then
  try
    repeat
      if Bundles.IndexOf(Entry.Name) < 0 then
        if not DeleteFile(Folder + Entry.Name) then
          Log('Could not remove obsolete bundle ' + Entry.Name);
    until not FindNext(Entry);
  finally
    FindClose(Entry);
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Bundles: TStringList;
begin
  if CurStep <> ssPostInstall then Exit;
  Bundles := TStringList.Create;
  try
    Bundles.LoadFromFile(ExpandConstant('{app}\wwwroot\bundles.txt'));
    PublishIndex;
    RemoveOldBundles('*-????????.js', Bundles);
    RemoveOldBundles('*-????????.css', Bundles);
  finally
    Bundles.Free;
  end;
end;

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
