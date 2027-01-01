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
