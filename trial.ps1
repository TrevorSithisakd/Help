Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$id = 'trial.help'
New-Item -Force "HKCU:\Software\Classes\AppUserModelId\$id" | New-ItemProperty -Name DisplayName -Value 'Trial' -Force | Out-Null
"Windows $([Environment]::OSVersion.Version)"
Add-Type @"
using System; using System.Runtime.InteropServices;
public class K { [DllImport("user32.dll")] static extern void keybd_event(byte k, byte s, uint f, UIntPtr e);
[DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] static extern void mouse_event(uint f, uint x, uint y, uint d, UIntPtr e);
public static void Click(int x, int y) { SetCursorPos(x, y); System.Threading.Thread.Sleep(200); mouse_event(2,0,0,0,UIntPtr.Zero); mouse_event(4,0,0,0,UIntPtr.Zero); }
public static void Win(byte k) { keybd_event(0x5B,0,0,UIntPtr.Zero); keybd_event(k,0,0,UIntPtr.Zero); keybd_event(k,0,2,UIntPtr.Zero); keybd_event(0x5B,0,2,UIntPtr.Zero); } }
"@
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
function Words($name) {
  $all = [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
  foreach ($e in $all) { $c = $e.Current; if ($c.Name -match 'Task number|tasks|disturb|Show more|Expand|more') { "UI $name [$($c.ControlType.ProgrammaticName)] $($c.Name -replace '\s+', ' ') @ $($c.BoundingRectangle)" } }
}
function Shot($name) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $w = [Math]::Min(440, $b.Width)
  $m = New-Object System.Drawing.Bitmap $w, $b.Height
  [System.Drawing.Graphics]::FromImage($m).CopyFromScreen($b.Width - $w, 0, 0, 0, $m.Size)
  $s = New-Object System.IO.MemoryStream
  $m.Save($s, [System.Drawing.Imaging.ImageFormat]::Jpeg)
  $t = [Convert]::ToBase64String($s.ToArray())
  for ($k = 0; $k -lt $t.Length; $k += 2000) { "PIC $name " + $t.Substring($k, [Math]::Min(2000, $t.Length - $k)) }
}
function Show($name, $n) {
  $lines = (1..$n | ForEach-Object { "$_ pm: Task number $_" }) -join "`n"
  $x = New-Object Windows.Data.Xml.Dom.XmlDocument
  $x.LoadXml("<toast><visual><binding template=`"ToastGeneric`"><text>Thursday: $n tasks</text><group><subgroup><text hint-style=`"body`" hint-wrap=`"true`">$lines</text></subgroup></group></binding></visual></toast>")
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($id).Show((New-Object Windows.UI.Notifications.ToastNotification $x))
  Start-Sleep 3
  "Held: $([Windows.UI.Notifications.ToastNotificationManager]::History.GetHistory($id).Count)"
  Shot $name
  [K]::Win(0x4E); Start-Sleep 3
  Shot "$name-center"
  [K]::Click(756, 232); Start-Sleep 2; Shot "$name-open"
  Words $name
  $b = [System.Windows.Automation.AutomationElement]::RootElement.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition) | Where-Object { $_.Current.Name -match '^(Show more|Expand|See more)' } | Select-Object -First 1
  if ($b) { try { $b.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { "press: $_" }; Start-Sleep 2; Shot "$name-open" }
  [K]::Win(0x4E); Start-Sleep 2
  [Windows.UI.Notifications.ToastNotificationManager]::History.Clear($id)
  Start-Sleep 7
}
[K]::Win(0x4E); Start-Sleep 3; [K]::Click(913, 33); Start-Sleep 1; [K]::Win(0x4E); Start-Sleep 2
Start-Sleep 5
Show 'w12' 12
Show 'w30' 30
