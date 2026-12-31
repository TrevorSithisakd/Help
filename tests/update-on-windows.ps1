# Installs an older release on Windows, updates it from inside the app, and checks that the planner is still there.
# It clicks what a person would, through Windows' accessibility tools. Run by the Windows workflow after each release.
param([string]$Installer, [string]$Wanted)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
$app = "$env:LOCALAPPDATA\Help\help.exe"
$task = 'Survives the update'

function Shot($name) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $m = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($m).CopyFromScreen(0, 0, 0, 0, $m.Size)
  $m.Save("$pwd\update-$name.png")
}
function Until($what, $seconds, [scriptblock]$test) {
  $end = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $end) {
    try { $r = & $test } catch { $r = $null }
    if ($r) { Write-Host "ok: $what"; return $r }
    Start-Sleep 1
  }
  Shot 'failed'
  $seen = try { (All | ForEach-Object { $_.Current.Name } | Where-Object { $_ } | Select-Object -Unique) -join ' | ' } catch { "$_" }
  throw "gave up waiting: $what. In the window: $seen"
}
function Version { (Get-Item $app).VersionInfo.ProductVersion }
function All {
  $p = Get-Process help | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle).FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition)
}
function Button($name) { All | Where-Object { $_.Current.Name -eq $name -and $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' } | Select-Object -First 1 }
function Text($part) { All | Where-Object { $_.Current.Name -like "*$part*" } | Select-Object -First 1 }
function Press($name, $seconds = 60) {
  $b = Until "found the $name button" $seconds { Button $name }
  $p = $null
  # Buttons that open a pop-up are "expanded" rather than "invoked".
  if ($b.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke() }
  else { $b.GetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern).Expand() }
}

Start-Process $Installer /S -Wait
$old = Version
Write-Host "installed $old"
if ($old -eq $Wanted) { throw 'the old installer is already the new version' }

Start-Process $app
Press 'Add'
Start-Sleep 2
[void](New-Object -ComObject WScript.Shell).AppActivate((Get-Process help | Where-Object { $_.MainWindowHandle -ne 0 }).Id)
[System.Windows.Forms.SendKeys]::SendWait("$task{ENTER}")
[void](Until 'added a task' 20 { Text $task })
[void](Until 'the app offered the update' 180 { Button 'Update' })
Shot 'offered'
Press 'Update'
Press 'Update and Restart'

[void](Until "$Wanted replaced $old" 120 { (Version) -eq $Wanted })
[void](Until 'the app opened again by itself, with the task' 90 { Text $task })
Shot 'done'
Start-Sleep 20
if (Button 'Update') { throw 'the new version still offers an update' }
Write-Host 'ok: no further update is offered'
Stop-Process -Name help -Force
