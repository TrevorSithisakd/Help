# Installs the app on Windows and checks that notifications arrive with the app closed, and that pressing one opens its page.
# Run by the Windows workflow before a release.
param([string]$Installer)
$ErrorActionPreference = 'Stop'
. $PSScriptRoot/windows-tools.ps1

Start-Process $Installer /S -Wait
Start-Process $app
[void](Until 'opened the app' 60 { Button 'Add' })
[void](Until 'the planner file is locked' 20 { Locked })
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$id = 'planner.help.desktop'
function Waiting { @([Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).GetScheduledToastNotifications()).Count }
[void](Until 'Windows holds the morning summaries' 20 { (Waiting) -ge 25 })
Start-Process 'help-planner:settings'
Press 'Send a Test' 20
Start-Sleep 1
Stop-Process -Name help -Force
function Shown { ([Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory($id) | ForEach-Object { $_.Content.GetElementsByTagName('text').Item(0).InnerText }) -join ', ' }
try { [void](Until 'a notification came while the app was closed, and nothing else' 30 { (Shown) -eq 'Notifications work' }) }
catch { "Shown: $(Shown). Waiting: $(Waiting)"; throw }
Shot 'notification'

# Done and Snooze, pressed with the app closed: it does what was asked without a window, and closes again.
Start-Process $app
[void](Until 'opened the app again' 60 { Button 'Add' })
(New-Object -ComObject WScript.Shell).AppActivate((Get-Process help | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1).Id) | Out-Null
Press 'Add' 20
Start-Sleep 1
[System.Windows.Forms.SendKeys]::SendWait('Gym tomorrow 6pm{ENTER}')
function Planned($title) { @([Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).GetScheduledToastNotifications() | Where-Object { $_.Content.GetElementsByTagName('text').Item(0).InnerText -eq $title }) }
$gym = (Until 'Windows holds a reminder for the task' 30 { Planned 'Gym' })[0]
$links = @($gym.Content.GetElementsByTagName('action') | ForEach-Object { $_.GetAttribute('arguments') })
"Buttons: $($links.Count)"
# The check for a window has to notice the real one, or it would prove nothing.
"On the screen: $(Until 'the open window counts as one' 5 { OnScreen })"
Stop-Process -Name help -Force
Start-Sleep 2
function Quietly($link) {
  $script:seen = $false
  Start-Process $link
  $end = (Get-Date).AddSeconds(60); $came = $false
  while ((Get-Date) -lt $end) {
    $p = @(Get-Process help -ErrorAction SilentlyContinue)
    if ($p.Count) { $came = $true; $now = @(OnScreen); if ($now.Count) { $script:seen = $now -join ', ' } }
    elseif ($came) { break }
    Start-Sleep -Milliseconds 200
  }
  if (!$came -or @(Get-Process help -ErrorAction SilentlyContinue).Count) { Shot 'failed'; throw 'the app did not close again by itself' }
  if ($script:seen) { Shot 'failed'; throw "a window showed up: $($script:seen)" }
}
Quietly ($links | Where-Object { $_ -like '*:snooze/*' })
$soon = (Until 'Snooze brings it back in 10 minutes, without a window' 5 { Planned 'Gym' | Sort-Object DeliveryTime })[0].DeliveryTime
$wait = ($soon - [DateTimeOffset]::Now).TotalMinutes
if ($wait -lt 7 -or $wait -gt 10.1) { throw "Snooze waits $wait minutes" }
Quietly ($links | Where-Object { $_ -like '*:done/*' })
[void](Until 'Done ends its reminders, without a window' 5 { (Planned 'Gym').Count -eq 0 })

Start-Process 'help-planner:goals'
[void](Until 'a notification link opens the closed app on its page' 60 { All | Where-Object { $_.Current.Name -eq 'All Goals' } | Select-Object -First 1 })
Stop-Process -Name help -Force

# Adding from any program. Closing the window keeps the app running, and the shortcut opens a small box without the big window.
Start-Process $app
[void](Until 'opened the app once more' 60 { Button 'Add' })
function Box { OnScreen | Where-Object { $_ -match ' (\d+)x(\d+)$' -and [int]$Matches[2] -lt 300 } }
function Big { OnScreen | Where-Object { $_ -match ' (\d+)x(\d+)$' -and [int]$Matches[2] -ge 300 } }
function Shortcut { [Keys1]::Press(0x11, 0x12, 0x41) }  # Ctrl+Alt+A
function Away($what) { [void](Until $what 20 { !(OnScreen) -and @(Get-Process help).Count }) }
Start-Sleep 3
Press 'Close'
Away 'closing the window keeps the app running'
Start-Process notepad
Start-Sleep 2
Shortcut
"The box: $(Until 'the shortcut opens the small box over another program' 15 { if (!(Big)) { Box } })"
Start-Sleep 1
if (!(Box)) { throw 'the box went away by itself' }
[System.Windows.Forms.SendKeys]::SendWait('Call Sam tomorrow 7pm')
Start-Sleep 1
Shot 'box'
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}')
Away 'the box goes away after adding'
[void](Until 'the task is in the planner' 30 { Planned 'Call Sam' })
Shortcut
[void](Until 'the box opens again' 15 { Box })
Start-Sleep 2
if (!(Box)) { throw 'the box went away by itself' }
(New-Object -ComObject WScript.Shell).AppActivate((Get-Process notepad | Select-Object -First 1).Id) | Out-Null
Away 'going back to the other program closes the box'
Start-Process $app
[void](Until 'opening Help brings its window back' 20 { Big })
Start-Process 'help-planner:settings'
$run = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
function Choose($group, $name) {
  $b = Until "found $group, $name" 20 { All | Where-Object { $_.Current.Name -eq $group } | ForEach-Object { $_.FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition) } | Where-Object { $_.Current.Name -eq $name } | Select-Object -First 1 }
  $b.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle()
}
Choose 'Start with Windows' 'On'
$start = Until 'Windows will start it' 10 { (Get-ItemProperty $run).Help }
"Starts with: $start"
Stop-Process -Name help -Force
Start-Sleep 2
# As Windows does when the person signs in.
cmd /c "start `"`" $start"
Start-Sleep 12
if (OnScreen) { Shot 'failed'; throw "a window opened by itself: $(OnScreen)" }
Shortcut
[void](Until 'the shortcut works after starting with Windows' 15 { Box })
[System.Windows.Forms.SendKeys]::SendWait('{ESC}')
Away 'Esc closes the box'
Start-Process $app
[void](Until 'the window is there when asked for' 20 { Big })
Start-Process 'help-planner:settings'
Choose 'Add a task from any program' 'Off'
[void](Until 'Windows no longer starts it' 10 { !(Get-ItemProperty $run).Help })
Press 'Close'
[void](Until 'with it turned off, closing quits' 20 { !@(Get-Process help -ErrorAction SilentlyContinue).Count })
