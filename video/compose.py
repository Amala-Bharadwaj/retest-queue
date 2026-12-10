"""Join the recorded takes into one MP4 with crossfades, eased zooms and burned-in subtitles.

Usage: python video/compose.py <take dir,take dir,...> <out.mp4> [voice dir]
"""
import bisect
import json
import re
import subprocess
import sys
import textwrap
from pathlib import Path

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1920, 1080, 30
XFADE = 0.55
WPS = 150 / 60
FADE = 0.5
FONT = ImageFont.truetype("C:/Windows/Fonts/seguisb.ttf", 34)


def ease(t):
    t = min(1.0, max(0.0, t))
    return 4 * t * t * t if t < 0.5 else 1 - (-2 * t + 2) ** 3 / 2


class Take:
    def __init__(self, folder):
        self.dir = folder
        meta = json.loads((folder / "take.json").read_text())
        self.duration = meta["duration"]
        self.frames = meta["frames"]
        self.times = [t for _, t in self.frames]
        self.lines = meta["lines"]
        self.zooms = meta["zooms"]
        self.cache = (None, None)

    def frame(self, t):
        i = bisect.bisect_left(self.times, t)
        if i == len(self.times) or (i > 0 and t - self.times[i - 1] < self.times[i] - t):
            i -= 1
        name = self.frames[max(0, i)][0]
        if self.cache[0] != name:
            self.cache = (name, Image.open(self.dir / name).convert("RGB"))
        return self.cache[1]

    def camera(self, t):
        for z in self.zooms:
            a, b = t - z["t"], z["in"] + z["hold"]
            if 0 <= a <= b + z["out"]:
                k = ease(a / z["in"]) if a < z["in"] else 1 - ease((a - b) / z["out"]) if a > b else 1.0
                return 1 + (z["scale"] - 1) * k, z["cx"], z["cy"], k
        return 1.0, W / 2, H / 2, 0.0

    def render(self, t):
        img = self.frame(t)
        s, cx, cy, k = self.camera(t)
        if s == 1.0:
            return img
        w, h = W / s, H / s
        x = min(max(W / 2 + (cx - W / 2) * k - w / 2, 0), W - w)
        y = min(max(H / 2 + (cy - H / 2) * k - h / 2, 0), H - h)
        return img.transform((W, H), Image.EXTENT, (x, y, x + w, y + h), Image.BICUBIC)


def subtitle(text):
    lines = textwrap.wrap(text, 64)
    lines = textwrap.wrap(text, -(-len(text) // len(lines)) + 6)
    draw = ImageDraw.Draw(Image.new("RGBA", (1, 1)))
    widths = [draw.textlength(line, font=FONT) for line in lines]
    pad, gap = 22, 46
    box_w, box_h = int(max(widths)) + 2 * pad, gap * len(lines) + 2 * pad - 8
    img = Image.new("RGBA", (box_w, box_h))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle((0, 0, box_w - 1, box_h - 1), 12, fill=(0, 0, 0, 165))
    for n, (line, lw) in enumerate(zip(lines, widths)):
        d.text(((box_w - lw) / 2, pad - 6 + n * gap), line, font=FONT, fill=(255, 255, 255, 255))
    return img


def chunks(text, most=18):
    out = []
    for sentence in re.split(r"(?<=[.?!])\s+", text):
        if out and len(out[-1].split()) + len(sentence.split()) <= most:
            out[-1] += " " + sentence
        elif len(sentence.split()) > most:
            words = sentence.split()
            half = (len(words) + 1) // 2
            commas = [i + 1 for i, w in enumerate(words[:-3]) if w.endswith(",") and i >= 3]
            cut = min(commas, key=lambda c: abs(c - half), default=half)
            out += [" ".join(words[:cut]), " ".join(words[cut:])]
        else:
            out.append(sentence)
    return out


def srt_time(t):
    ms = int(round(t * 1000))
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02},{ms % 1000:03}"


def voice_track(takes, starts, total, voice, path):
    sr = 48000
    track = np.zeros(int((total + 1) * sr), np.float32)
    for take, start in zip(takes, starts):
        for line in take.lines:
            clip = np.fromfile(Path(voice) / f"{line['id']}.f32", np.float32)
            a = int((start + line["t"]) * sr)
            track[a:a + len(clip)] += clip[:len(track) - a]
    track = track[:int(total * sr)]
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(sr), "-ac", "1", "-i", "-",
                    "-af", "highpass=f=90,loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", str(sr), str(path)], input=track.tobytes(), check=True)


def main(src, out, voice=None):
    takes = [Take(Path(p)) for p in src.split(",")]
    starts, t = [], 0.0
    for take in takes:
        starts.append(t)
        t += take.duration - XFADE
    total = t + XFADE

    cues = []
    for take, start in zip(takes, starts):
        for line in take.lines:
            t = start + line["t"]
            rate = len(line["text"].split()) / line["dur"] if "dur" in line else WPS
            for chunk in chunks(line["text"]):
                cues.append([t, chunk])
                t += len(chunk.split()) / rate
    for n, cue in enumerate(cues):
        cue.append(cues[n + 1][0] - 0.12 if n + 1 < len(cues) else total - FADE)
    Path(out).with_suffix(".srt").write_text(
        "\n".join(f"{n + 1}\n{srt_time(a)} --> {srt_time(b)}\n{text}\n" for n, (a, text, b) in enumerate(cues)),
        encoding="utf-8",
    )
    images = [subtitle(text) for _, text, _ in cues]

    ffmpeg = subprocess.Popen(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24",
         "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-", "-c:v", "libx264", "-preset", "slow", "-crf", "15",
         "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)],
        stdin=subprocess.PIPE,
    )
    for f in range(int(total * FPS)):
        now = f / FPS
        k = max(i for i, s in enumerate(starts) if s <= now)
        frame = takes[k].render(now - starts[k])
        if k > 0 and now < starts[k] + XFADE:
            frame = Image.blend(takes[k - 1].render(now - starts[k - 1]), frame, ease((now - starts[k]) / XFADE))
        fade = min(1.0, now / FADE, (total - now) / FADE)
        if fade < 1:
            frame = Image.blend(Image.new("RGB", (W, H)), frame, ease(fade))
        for (a, _, b), sub in zip(cues, images):
            if a <= now < b:
                frame = frame.copy()
                frame.paste(sub, ((W - sub.width) // 2, H - 64 - sub.height), sub)
                break
        ffmpeg.stdin.write(frame.tobytes())
    ffmpeg.stdin.close()
    ffmpeg.wait()
    if voice:
        wav = Path(out).with_suffix(".voice.wav")
        voice_track(takes, starts, total, voice, wav)
        silent = Path(out).with_suffix(".silent.mp4")
        Path(out).replace(silent)
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-loglevel", "error", "-i", str(silent), "-i", str(wav), "-c:v", "copy",
                        "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", str(out)], check=True)
        silent.unlink()
    print(f"{out}: {total:.1f} s, {len(cues)} lines")


if __name__ == "__main__":
    main(*sys.argv[1:4])
