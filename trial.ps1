Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]
$null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]
$id = '{1AC14E77-02E7-4E5D-B744-2EB1AF0CD7E0}\WindowsPowerShell\v1.0\powershell.exe'
"Windows $([Environment]::OSVersion.Version)"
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
  Shot $name
  [Windows.UI.Notifications.ToastNotificationManager]::History.Clear($id)
  Start-Sleep 7
}
Start-Sleep 5
Show 'w12' 12
Show 'w30' 30
