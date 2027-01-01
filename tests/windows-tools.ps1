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
# The app has the planner open, so the file is read without getting in its way.
function Locked {
  $f = [System.IO.File]::Open("$env:APPDATA\planner.help.desktop\planner.db", 'Open', 'Read', 'ReadWrite, Delete')
  try { $b = New-Object byte[] 15; $n = $f.Read($b, 0, 15) } finally { $f.Dispose() }
  $n -eq 15 -and [System.Text.Encoding]::ASCII.GetString($b) -ne 'SQLite format 3' -and (Test-Path "$env:APPDATA\planner.help.desktop\planner.key")
}
# The app has see-through helper windows of 16 by 16 that Windows counts as visible, so only a window a person could see counts here.
Add-Type @'
using System; using System.Collections.Generic; using System.Runtime.InteropServices; using System.Text;
public static class Windows1 {
  delegate bool Each(IntPtr w, IntPtr x);
  [StructLayout(LayoutKind.Sequential)] struct Box { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool EnumWindows(Each e, IntPtr x);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr w);
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr w, out Box b);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr w, out uint p);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(IntPtr w, StringBuilder s, int n);
  public static string[] Of(int process) {
    var all = new List<string>();
    EnumWindows((w, x) => {
      uint p; Box b; GetWindowThreadProcessId(w, out p);
      if (p == process && IsWindowVisible(w) && GetWindowRect(w, out b) && b.R - b.L > 50 && b.B - b.T > 50) {
        var s = new StringBuilder(200); GetClassName(w, s, 200); all.Add(s + " " + (b.R - b.L) + "x" + (b.B - b.T));
      }
      return true;
    }, IntPtr.Zero);
    return all.ToArray();
  }
}
'@
function OnScreen { @(Get-Process help -ErrorAction SilentlyContinue | ForEach-Object { [Windows1]::Of($_.Id) }) }
function Version { (Get-Item $app).VersionInfo.ProductVersion }
function All {
  $p = Get-Process help | Where-Object { $_.MainWindowHandle -ne 0 } | Select-Object -First 1
  [System.Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle).FindAll('Descendants', [System.Windows.Automation.Condition]::TrueCondition)
}
function Button($name) { All | Where-Object { $_.Current.Name -eq $name -and $_.Current.ControlType.ProgrammaticName -eq 'ControlType.Button' } | Select-Object -First 1 }
# A new planner has no goals, so the sidebar shows this link only once the script has added one.
function Goal {
  if (Button 'Show Sidebar') { Press 'Show Sidebar' }  # hidden on this machine's small screen
  All | Where-Object { $_.Current.Name -match 'Nothing planned|No tasks' } | Select-Object -First 1  # before 0.7.0 it said "No tasks"
}
function Press($name, $seconds = 60) {
  $b = Until "found the $name button" $seconds { Button $name }
  $p = $null
  # On/off buttons are "toggled" rather than "invoked".
  if ($b.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$p)) { $p.Invoke() }
  else { $b.GetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern).Toggle() }
}
# Presses real keys, which a shortcut for every program needs. Written as Windows' numbers for them.
Add-Type @'
using System.Runtime.InteropServices;
public static class Keys1 {
  [DllImport("user32.dll")] static extern void keybd_event(byte key, byte scan, uint up, System.UIntPtr x);
  public static void Press(params byte[] keys) {
    foreach (var k in keys) keybd_event(k, 0, 0, System.UIntPtr.Zero);
    System.Array.Reverse(keys);
    foreach (var k in keys) keybd_event(k, 0, 2, System.UIntPtr.Zero);
  }
}
'@
