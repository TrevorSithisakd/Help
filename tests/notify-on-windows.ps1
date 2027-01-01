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
Start-Process 'help-planner:goals'
[void](Until 'a notification link opens the closed app on its page' 60 { All | Where-Object { $_.Current.Name -eq 'All Goals' } | Select-Object -First 1 })
Stop-Process -Name help -Force
