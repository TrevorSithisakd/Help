import sys, subprocess, time, base64, re, io
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "--break-system-packages", "pillow"], check=True)
from PIL import Image
def adb(*a): return subprocess.run(["adb", *a], capture_output=True).stdout
print(adb("shell", "wm", "size"), adb("shell", "wm", "density"))
def show(name, n):
    text = "\n".join(f"{k} pm: Task number {k}" for k in range(1, n + 1))
    print(adb("shell", f"cmd notification post -S bigtext -t 'Thursday: {n} tasks' {name} '{text}'").decode()[:200])
    time.sleep(6)
    adb("shell", "cmd", "statusbar", "expand-notifications"); time.sleep(3)
    for step in ("a", "b"):
        adb("shell", "uiautomator", "dump", "/sdcard/s.xml")
        x = adb("shell", "cat", "/sdcard/s.xml").decode()
        print(name, step, re.findall(r'text="([^"]{1,60})[^"]*"[^>]*bounds="([^"]*)"', x))
        im = Image.open(io.BytesIO(adb("exec-out", "screencap", "-p"))).convert("RGB")
        im.thumbnail((540, 1200)); o = io.BytesIO(); im.save(o, "JPEG", quality=60)
        t = base64.b64encode(o.getvalue()).decode()
        for k in range(0, len(t), 2000): print(f"PIC {name}{step}", t[k:k+2000])
        m = re.search(r'text="Thursday: %d tasks"[^>]*bounds="\[(\d+),(\d+)\]' % n, x)
        if m: adb("shell", "input", "swipe", "500", m[2], "500", str(int(m[2]) + 900), "500"); time.sleep(2)
    adb("shell", "cmd", "statusbar", "collapse"); adb("shell", "service", "call", "notification", "1"); time.sleep(1)
show("p8", 8)
show("p30", 30)
