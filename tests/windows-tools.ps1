# Finds and presses things in the app's window on Windows. Used by the other two scripts.
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
$app = "$env:LOCALAPPDATA\Help\help.exe"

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
# A new planner has no goals, so the sidebar shows this link only once the script has added one.
function Goal {
  if (Button 'Show Sidebar') { Press 'Show Sidebar' }  # hidden on this machine's small screen
  All | Where-Object { $_.Current.Name -like '*No tasks*' } | Select-Object -First 1
}
function Press($name, $seconds = 60) {
  $b = Until "found the $name button" $seconds { Button $name }
  $p = $null
  # On/off buttons are "toggled" rather than "invoked".
  if ($b.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke() }
  else { $b.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle() }
}
