"""Cut voice lines from her recordings at word boundaries, shortening long pauses.

Lines give from and to, or parts: exact [start, end] ranges joined with a short gap.

Usage: python video/cut_voice.py <plan.json> <out dir>
"""
import json
import subprocess
import sys
from pathlib import Path

import imageio_ffmpeg
import numpy as np

SR = 48000
PAUSE = 0.35


def read(path):
    raw = subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-loglevel", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32)


def squeeze(x, frame=0.02, keep=PAUSE):
    n = int(frame * SR)
    rms = np.sqrt(np.add.reduceat(x * x, np.arange(0, len(x), n)) / n)
    quiet = rms < rms.max() * 0.06
    out, run = [], []
    for k, q in enumerate(quiet):
        chunk = x[k * n:(k + 1) * n]
        if q:
            run.append(chunk)
            continue
        out += run[:int(keep / frame)] if len(run) * frame > keep else run
        run = []
        out.append(chunk)
    return np.concatenate(out)


def main(plan_path, out):
    plan = json.loads(Path(plan_path).read_text())
    tx = json.loads(Path(plan["transcripts"]).read_text())
    out = Path(out)
    out.mkdir(parents=True, exist_ok=True)
    audio, durs = {}, {}
    for line in plan["lines"]:
        src = line["src"]
        audio.setdefault(src, read(plan["dir"] + src))
        ranges = line.get("parts", [[line.get("from"), line.get("to")]])
        words = [w for a, b in ranges for seg in tx[src] for w in seg["w"] if w[0] >= a - 0.05 and w[1] <= b + 0.3]
        x = audio[src]
        parts = []
        if "parts" in line:
            for a, b in ranges:
                seg = x[int(a * SR):int(b * SR)].copy()
                f = int(0.01 * SR)
                seg[:f] *= np.linspace(0, 1, f)
                seg[-f:] *= np.linspace(1, 0, f)
                parts += [seg, np.zeros(int(line.get("gap", 0.08) * SR), np.float32)]
            spans = []
        else:
            spans = [[words[0][0], words[0][1]]]
            for a, b, _ in words[1:]:
                if a - spans[-1][1] > PAUSE * 1.5:
                    spans.append([a, b])
                else:
                    spans[-1][1] = b
        for n, (a, b) in enumerate(spans):
            seg = x[int(max(0, a - 0.08) * SR):int((b + 0.18) * SR)].copy()
            f = int(0.015 * SR)
            seg[:f] *= np.linspace(0, 1, f)
            seg[-f:] *= np.linspace(1, 0, f)
            parts += [seg, np.zeros(int(PAUSE * SR), np.float32)] if n < len(spans) - 1 else [seg]
        clip = squeeze(np.concatenate(parts))
        durs[line["id"]] = round(len(clip) / SR, 3)
        (out / f"{line['id']}.f32").write_bytes(clip.tobytes())
        print(line["id"], durs[line["id"]], " ".join(w[2].strip() for w in words))
    (out / "durations.json").write_text(json.dumps(durs, indent=1))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
