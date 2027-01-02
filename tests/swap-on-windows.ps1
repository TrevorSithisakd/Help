# Installs a copy of the app that thinks it is version 0.0.1, and checks that it replaces itself with the new release while it runs,
# without an installer on the screen. Both ways: once the window closes, and right away. Run by the Windows workflow after each release.
param([string]$Twin, [string]$Wanted)
$ErrorActionPreference = 'Stop'
. $PSScriptRoot/windows-tools.ps1
$folder = Split-Path $app
function Ids { @(Get-Process help -ErrorAction SilentlyContinue | ForEach-Object { $_.Id }) }
function Offered {
  Start-Process $app
  [void](Until 'the old copy opened' 60 { Button 'Add' })
  [void](Until 'it offers the update' 180 { Button 'Update' })
  Press 'Update'
  [void](Until 'the notes are there' 10 { All | Where-Object { $_.Current.Name -match 'What.s new' } | Select-Object -First 1 })
}

Start-Process $Twin /S -Wait
if ((Version) -eq $Wanted) { throw 'the twin is already the new version' }
Write-Host "installed $(Version)"
Start-Process $app
[void](Until 'opened the app' 60 { Button 'Add' })
[void](Goal)
Press 'Add Goal'
[void](Until 'added a goal' 20 { Goal })
Stop-Process -Name help -Force
Start-Sleep 2

# When I Close It: nothing closes until the person does.
Offered
Shot 'swap-offered'
$before = Ids
Press 'When I Close It'
[void](Until "the file is $Wanted now" 60 { (Version) -eq $Wanted })
Start-Sleep 3
if ((Ids) -join ' ' -ne ($before -join ' ')) { throw 'the app restarted before its window was closed' }
if (Button 'Update') { throw 'it still offers the update' }
Write-Host 'ok: the old copy goes on, and offers nothing more'
Press 'Close'
$script:seen = ''
[void](Until 'the new copy took over' 40 { $now = Ids; $now.Count -eq 1 -and $now[0] -notin $before })
$end = (Get-Date).AddSeconds(8)
while ((Get-Date) -lt $end) { $w = @(OnScreen); if ($w.Count) { $script:seen = $w -join ', ' }; Start-Sleep -Milliseconds 200 }
if ($script:seen) { Shot 'failed'; throw "a window showed up: $script:seen" }
Write-Host 'ok: without a window'
Start-Process $app
[void](Until 'it opens with the goal' 60 { Goal })
[void](Until 'the planner file is locked' 20 { Locked })
if (@(Get-ChildItem $folder -Filter '*.old').Count) { throw 'the old file is still there' }
Write-Host 'ok: the old file is gone'
$listed = (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Help').DisplayVersion
if ($listed -ne $Wanted) { throw "Windows lists version $listed" }
Stop-Process -Name help -Force
Start-Sleep 2

# Restart Now, with the planner from before.
Start-Process $Twin /S -Wait
Offered
$before = Ids
$clock = [System.Diagnostics.Stopwatch]::StartNew()
Press 'Restart Now'
[void](Until 'the new copy opened by itself' 60 { $now = Ids; $now.Count -eq 1 -and $now[0] -notin $before -and (Button 'Add') })
Write-Host "It took $([math]::Round($clock.Elapsed.TotalSeconds, 1)) seconds, give or take one"
if ((Version) -ne $Wanted) { throw "this is $(Version)" }
[void](Until 'with the goal' 20 { Goal })
Shot 'swap-done'
Start-Sleep 20
if (Button 'Update') { throw 'the new version still offers an update' }
Write-Host 'ok: no further update is offered'
Stop-Process -Name help -Force
