# Installs an older release on Windows, updates it from inside the app, and checks that the planner is still there.
# It clicks what a person would, through Windows' accessibility tools. Run by the Windows workflow after each release.
param([string]$Installer, [string]$Wanted)
$ErrorActionPreference = 'Stop'
. $PSScriptRoot/windows-tools.ps1

Start-Process $Installer /S -Wait
$old = Version
Write-Host "installed $old"
if ($old -eq $Wanted) { throw 'the old installer is already the new version' }

Start-Process $app
[void](Until 'opened the app' 60 { Button 'Add' })
[void](Goal)
Press 'Add Goal'
[void](Until 'added a goal' 20 { Goal })
[void](Until 'the app offered the update' 180 { Button 'Update' })
Shot 'offered'
Press 'Update'
# 0.11.0 and later say it differently, because they need no installer.
Press $(if ([version]$old -ge [version]'0.11.0') { 'Restart Now' } else { 'Update and Restart' })

[void](Until "$Wanted replaced $old" 120 { (Version) -eq $Wanted })
[void](Until 'the app opened again by itself, with the goal' 90 { Goal })
[void](Until 'the planner file is locked' 20 { Locked })
Shot 'done'
Start-Sleep 20
if (Button 'Update') { throw 'the new version still offers an update' }
Write-Host 'ok: no further update is offered'
Stop-Process -Name help -Force
