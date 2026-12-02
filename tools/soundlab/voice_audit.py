#!/usr/bin/env python3
"""MU Sound Lab: what pitch correction does to a real voice, between the notes.

The first audit measured steady test notes. A singer is never steady, and what is heard as "warble" or a
"robotic edge" happens where the voice moves: when it arrives at a note, slides to the next, or hovers between
two. This runs a real vocal through the tuner (the engine's own code, by MUSoundLab), follows the pitch of the
voice before and after, and counts the things a listener would call faults:

  flips        the corrected pitch jumps to a neighbouring note and straight back within a fraction of a second,
               where the singer did not (a trill the singer never sang)
  held wobble  how much the pitch moves inside a held note, before and after (correction should not add any)
  level        how much the loudness of the voice is disturbed from moment to moment by the correction
  between      sound that is not part of the note (roughness), before and after, on voiced stretches

    python3 tools/soundlab/voice_audit.py <MUSoundLab> <vocal.f32 mono 48 kHz> [out.json] [seconds]

Nothing here is a listening test. It says where the tuner changes the voice in ways it was not asked to.
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from scipy import signal

LAB, VOCAL = sys.argv[1], sys.argv[2]
OUT = sys.argv[3] if len(sys.argv) > 3 else None
SECS = float(sys.argv[4]) if len(sys.argv) > 4 else 40.0
FS, HOP, WIN = 48000, 480, 2048
TMP = tempfile.mkdtemp(prefix="voiceaudit")


def run(x, **opt):
    a, b = os.path.join(TMP, "in.f32"), os.path.join(TMP, "out.f32")
    np.asarray(x, np.float32).tofile(a)
    p = subprocess.run([LAB, a, b, "tune", f"fs={FS}"] + [f"{k}={v}" for k, v in opt.items()], capture_output=True, text=True, timeout=900)
    info = json.loads(p.stdout.strip().splitlines()[-1])
    y = np.fromfile(b, np.float32).astype(np.float64).reshape(-1, 2)[:, 0]
    lat = int(info["latency"])
    return np.concatenate([y[lat:], np.zeros(lat)]), info


def track(x):
    """Pitch every 10 ms (YIN's difference function), in semitones (MIDI); NaN where the voice is not clearly pitched.
    Also the level of each frame in dB."""
    lo, hi = FS // 600, FS // 70
    n = (len(x) - WIN - hi) // HOP
    midi = np.full(n, np.nan); level = np.full(n, -120.0); clarity = np.zeros(n)
    for i in range(n):
        seg = x[i * HOP: i * HOP + WIN + hi]
        e = float(np.sqrt(np.mean(seg[:WIN] ** 2)))
        level[i] = 20 * np.log10(e + 1e-9)
        if e < 10 ** (-52 / 20): continue
        a = seg[:WIN]
        # difference function by correlation
        corr = signal.fftconvolve(seg, a[::-1], mode="valid")[: hi + 1]
        cs = np.concatenate([[0.0], np.cumsum(seg ** 2)])
        energy = cs[WIN: WIN + hi + 1] - cs[: hi + 1]
        d = energy[0] + energy - 2 * corr
        d[0] = 1.0
        cmnd = d * np.arange(len(d)) / np.maximum(np.cumsum(d), 1e-12)
        cmnd[0] = 1.0
        under = np.where(cmnd[lo:hi] < 0.12)[0]
        if len(under) == 0: continue
        t = lo + under[0]
        while t + 1 < hi and cmnd[t + 1] < cmnd[t]: t += 1
        if t <= lo or t >= hi - 1: continue
        den = cmnd[t - 1] - 2 * cmnd[t] + cmnd[t + 1]
        tau = t + (0.5 * (cmnd[t - 1] - cmnd[t + 1]) / den if abs(den) > 1e-12 else 0.0)
        midi[i] = 69 + 12 * np.log2(FS / tau / 440.0)
        clarity[i] = 1 - cmnd[t]
    return midi, level, clarity


def flips(midi, max_ms=160):
    """Places where the pitch sits on one note, visits a neighbour for less than max_ms, and returns."""
    note = np.round(midi)
    out = []; i = 0; n = len(note)
    runs = []          # (start, length, note) over voiced stretches
    while i < n:
        if np.isnan(note[i]): i += 1; continue
        j = i
        while j + 1 < n and note[j + 1] == note[i]: j += 1
        runs.append((i, j - i + 1, note[i])); i = j + 1
    for k in range(1, len(runs) - 1):
        a, b, c = runs[k - 1], runs[k], runs[k + 1]
        touching = a[0] + a[1] == b[0] and b[0] + b[1] == c[0]
        if touching and a[2] == c[2] and abs(b[2] - a[2]) == 1 and b[1] * 10 <= max_ms and a[1] >= 4 and c[1] >= 4: out.append(b[0])
    return out


def held(midi, min_frames=25):
    """For every stretch held on one note for a quarter of a second or more: how much the pitch moves inside it (cents, std)."""
    note = np.round(midi); out = []; i = 0; n = len(note)
    while i < n:
        if np.isnan(note[i]): i += 1; continue
        j = i
        while j + 1 < n and note[j + 1] == note[i]: j += 1
        if j - i + 1 >= min_frames: out.append(float(np.std(100 * (midi[i + 3: j - 2] - note[i]))))
        i = j + 1
    return out


def between(x, midi):
    """On clearly pitched frames: sound that is not at a harmonic of the note, against the sound that is (dB, median)."""
    vals = []
    for i in np.where(~np.isnan(midi))[0][::4]:
        seg = x[i * HOP: i * HOP + 4096]
        if len(seg) < 4096: break
        f0 = 440 * 2 ** ((midi[i] - 69) / 12)
        s = np.abs(np.fft.rfft(seg * np.hanning(4096))) ** 2
        f = np.fft.rfftfreq(4096, 1 / FS)
        k = np.round(f / f0)
        band = (f > 80) & (f < 5000)
        near = (np.abs(f - k * f0) < max(f0 * 0.12, 24)) & (k >= 1)
        if np.sum(s[band & near]) > 0: vals.append(10 * np.log10(np.sum(s[band & ~near]) / np.sum(s[band & near]) + 1e-12))
    return float(np.median(vals)) if vals else 0.0


v = np.fromfile(VOCAL, np.float32).astype(np.float64)[: int(SECS * FS)]
m_in, l_in, c_in = track(v)
voiced = int(np.sum(~np.isnan(m_in)))
report = {"vocal": os.path.basename(VOCAL), "seconds": round(len(v) / FS, 1), "voiced_seconds": round(voiced / 100, 1),
          "input": {"flips": len(flips(m_in)), "held_wobble_cents": round(float(np.median(held(m_in) or [0])), 1), "held_notes": len(held(m_in)), "between_db": round(between(v, m_in), 1)}}
settings = {
    "natural (preset Natural vocal)":   dict(key=0, scale=0, speed=70, vibrato=0.85, amount=1.0, hold=0.35, flex=10, humanise=0.5, slides=0.8),
    "default":                          dict(key=0, scale=0, speed=60, vibrato=0.6, amount=1.0, hold=0.3),
    "tight (20 ms)":                    dict(key=0, scale=0, speed=20, vibrato=0.3, amount=1.0, hold=0.3),
    "hard tune (0 ms)":                 dict(key=0, scale=0, speed=0, vibrato=0.0, amount=1.0, hold=0.3),
}
for extra in sys.argv[5:]:      # name:key=value,key=value  adds a setting to try
    name, rest = extra.split(":", 1)
    settings[name] = dict(key=0, scale=0, **{k: float(x) for k, x in (kv.split("=") for kv in rest.split(","))})
for name, opt in settings.items():
    y, info = run(v, **opt)
    m, l, c = track(y)
    both = ~np.isnan(m) & ~np.isnan(m_in[: len(m)])
    fl = flips(m)
    new_flips = [f for f in fl if not any(abs(f - g) <= 12 for g in flips(m_in))]
    loud = (l_in[: len(l)] > -45) & (l > -60)
    change = (l - l_in[: len(l)])[loud]
    ripple = float(np.std(change - signal.medfilt(change, 21)))
    off = 100 * np.abs(m[both] - np.round(m[both]))
    report[name] = {
        "flips": len(fl), "flips_the_singer_did_not_sing": len(new_flips), "flip_times_s": [round(f / 100, 2) for f in new_flips[:12]],
        "held_wobble_cents": round(float(np.median(held(m) or [0])), 1), "held_notes": len(held(m)),
        "median_cents_from_a_note": round(float(np.median(off)), 1), "frames_within_10_cents_percent": round(float(100 * np.mean(off < 10)), 1),
        "level_ripple_db": round(ripple, 2), "between_db": round(between(y, m), 1),
        "voiced_lost_percent": round(float(100 * np.mean(np.isnan(m) & ~np.isnan(m_in[: len(m)])) / max(1e-9, np.mean(~np.isnan(m_in)))), 1),
        "cost_percent_of_realtime": info["realtime_percent"], "latency_ms": round(1000 * info["latency"] / FS, 1)}
print(json.dumps(report, indent=1))
if OUT: json.dump(report, open(OUT, "w"), indent=1)
