# Windows PowerShell includes the desktop UI Automation assemblies.
param([Parameter(Mandatory)][string]$Executable)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--force-renderer-accessibility'
$process = Start-Process -FilePath $Executable -PassThru
try {
    $deadline = (Get-Date).AddSeconds(65)
    $scope = [System.Windows.Automation.TreeScope]::Descendants
    $byName = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::NameProperty, 'Circle.ms')
    $byButton = [System.Windows.Automation.PropertyCondition]::new(
        [System.Windows.Automation.AutomationElement]::ControlTypeProperty,
        [System.Windows.Automation.ControlType]::Button)
    $filter = [System.Windows.Automation.AndCondition]::new($byName, $byButton)
    while ((Get-Date) -lt $deadline) {
        Start-Sleep -Milliseconds 500
        $process.Refresh()
        if ($process.HasExited) { throw "App exited with $($process.ExitCode)" }
        if ($process.MainWindowHandle -eq [IntPtr]::Zero) { continue }
        $root = [System.Windows.Automation.AutomationElement]::FromHandle($process.MainWindowHandle)
        if (!$root) { continue }
        $circle = $root.FindFirst($scope, $filter)
        if ($circle) {
            Write-Host 'Found Circle.ms in the installed application'
            $circle.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
            for ($i = 0; $i -lt 35; $i++) {
                Start-Sleep -Milliseconds 400
                $buttons = $root.FindAll($scope, $byButton)
                if ($buttons | Where-Object { $_.Current.Name -match 'Circle\.ms' -and $_.Current.Name -ne 'Circle.ms' }) {
                    Write-Host 'Circle login panel opened'
                    exit 0
                }
            }
            break
        }
    }
    Write-Host "Window title: $($process.MainWindowTitle)"
    Get-Process msedgewebview2 -ErrorAction SilentlyContinue | Select-Object Name, Id
    if ($root) {
        $root.FindAll($scope, [System.Windows.Automation.Condition]::TrueCondition) |
            Select-Object -First 30 | ForEach-Object { Write-Host $_.Current.ClassName $_.Current.Name }
    }
    throw 'Installed app did not render the Circle login panel.'
} finally {
    if (!$process.HasExited) {
        $null = $process.CloseMainWindow()
        if (!$process.WaitForExit(5000)) { $process.Kill() }
    }
}
