"""办法A对照量测：录屏 + 手机上跑 route_a_probe.js，再从视频量「色块变紫 → 聊天区变化」。
用法: python3 route_a_measure.py <输出目录>   （先人工确认：只有我们自己账号的聊天，表情面板已开）
"""
import json, re, statistics, subprocess, sys, time
from pathlib import Path

S = "TEST_DEVICE_SERIAL"
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
out = Path(sys.argv[1]).resolve()
out.mkdir(parents=True, exist_ok=True)
video, log = out / "screen.mp4", out / "probe.log"


def adb(*a):
    return subprocess.run(["adb", "-s", S, *a], check=True, capture_output=True, text=True, timeout=30).stdout


def run_phone():
    adb("push", str(HERE / "route_a_probe.js"), "/sdcard/Download/route_a_probe.js")
    adb("shell", "rm -f /sdcard/Download/yb_routeA.log")
    rec = subprocess.Popen(["scrcpy", "-s", S, "--no-window", "--no-playback", "--no-audio", "-m", "900",
                            "--record", str(video), "--time-limit", "48"],
                           stdout=(out / "scrcpy.log").open("w"), stderr=subprocess.STDOUT)
    time.sleep(3)
    adb("shell", "am", "start", "-n", "org.autojs.autoxjs.v6/org.autojs.autojs.external.shortcut.ShortcutActivity",
        "--es", "path", "/sdcard/Download/route_a_probe.js")
    done = f"adb -s {S} shell grep -qe DONE -e ABORT /sdcard/Download/yb_routeA.log"
    subprocess.run([str(ROOT / ".venv/bin/python"), str(ROOT / "Project/Funnel-Deal/tools/wait_for.py"),
                    "--result", done, "--deadline", "42", "--every", "2", "--label", "probe result"], check=True)
    rec.wait(timeout=60)
    adb("pull", "/sdcard/Download/yb_routeA.log", str(log))


def region(crop, size):
    """每帧该区域的灰度/彩色小图 + 时间戳。"""
    w, h, fmt = size
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(video), "-vf", f"{crop},scale={w}:{h}:flags=area",
                          "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", fmt, "-"],
                         check=True, capture_output=True).stdout
    n = w * h * (3 if fmt == "rgb24" else 1)
    return [raw[i:i + n] for i in range(0, len(raw), n)]


def analyze():
    times = [float(x.strip(",")) for x in subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "frame=best_effort_timestamp_time",
         "-of", "csv=p=0", str(video)], check=True, capture_output=True, text=True).stdout.split()]
    # 比例坐标（相对 1080x2340）：色块在 (0..90, 110..200)+状态栏；聊天区在标题栏下、输入栏上
    marker = region("crop=iw*60/1080:ih*200/2340:iw*10/1080:0", (1, 20, "rgb24"))
    chat = region("crop=iw:ih*850/2340:0:ih*240/2340", (54, 43, "gray"))
    n = min(len(times), len(marker), len(chat))

    def purple(f):
        return any(f[i] > 180 and f[i + 1] < 90 and f[i + 2] > 180 for i in range(0, len(f), 3))

    starts = [i for i in range(1, n) if purple(marker[i]) and not purple(marker[i - 1])]
    rows = []
    for s in starts:
        base, hit = chat[s], None
        for j in range(s + 1, n):
            if times[j] - times[s] > 2.5:
                break
            if sum(abs(a - b) > 25 for a, b in zip(base, chat[j])) > len(base) * 0.02:
                hit = j
                break
        rows.append(None if hit is None else round((times[hit] - times[s]) * 1000))
    trials = [dict(re.findall(r"(\w+)=(\w+)", l)) for l in log.read_text().splitlines() if " trial=" in l]
    assert len(trials) == len(rows), f"log trials {len(trials)} != video starts {len(rows)}"
    for t, ms in zip(trials, rows):
        t["appear_ms"] = ms
    summary = {}
    for mode in ("ask", "direct"):
        sel = [t for t in trials if t["mode"] == mode]
        got = [t["appear_ms"] for t in sel if t["appear_ms"] is not None]
        summary[mode] = {"n": len(sel), "appeared": len(got), "appear_ms": got,
                         "median_ms": statistics.median(got) if got else None,
                         "read_ms": [int(t["read_ms"]) for t in sel]}
    (out / "result.json").write_text(json.dumps({"summary": summary, "trials": trials}, ensure_ascii=False, indent=2))
    print(json.dumps(summary, ensure_ascii=False))


if "--analyze-only" not in sys.argv:
    run_phone()
print(log.read_text())
if "ABORT" not in log.read_text():
    analyze()
