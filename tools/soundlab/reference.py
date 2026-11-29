#!/usr/bin/env python3
"""MU Sound Lab: what did a reference chain do to this vocal?

Give it the raw recording and the same performance after a chain you trust (your engineer's mix of it, or one
plugin on its own). It lines the two up and measures what changed: tone, dynamics, sibilance, loudness, added
harmonics, space. Give it MU's version of the same raw vocal as well and it shows, figure by figure, how far MU
is from the reference. It measures; it does not listen. The differences it finds are where to listen.

    python3 tools/soundlab/reference.py raw.wav reference.wav [mu.wav] [--out report.json]

Mono or stereo WAV, any sample rate (resampled to 48 kHz), starting at the same moment give or take a second.
"""
import json, sys
import numpy as np
from scipy import signal
from scipy.io import wavfile

FS = 48000


def load(path):
    if path.endswith(".f32"):
        return np.fromfile(path, np.float32).astype(np.float64)
    fs, x = wavfile.read(path)
    x = x.astype(np.float64) / (np.iinfo(x.dtype).max if np.issubdtype(x.dtype, np.integer) else 1.0)
    if x.ndim > 1: x = x.mean(1)
    return signal.resample_poly(x, FS, fs) if fs != FS else x


def align(ref, x):
    """Shift x so it lines up with ref (envelope cross-correlation, up to two seconds either way)."""
    hop = 48
    e = lambda v: np.mean(np.abs(v[: len(v) // hop * hop]).reshape(-1, hop), 1)
    a, b = e(ref), e(x)
    n = min(len(a), len(b), 60 * FS // hop)
    c = signal.correlate(a[:n] - a[:n].mean(), b[:n] - b[:n].mean(), mode="full")
    lags = np.arange(-n + 1, n)
    ok = np.abs(lags) < 2 * FS // hop
    lag = int(lags[ok][np.argmax(c[ok])]) * hop
    x = np.concatenate([np.zeros(lag), x]) if lag > 0 else x[-lag:]
    n = min(len(ref), len(x))
    return ref[:n], x[:n], lag


def kweight(x):
    y = signal.lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x)
    return signal.lfilter([1.0, -2.0, 1.0], [1, -1.99004745483398, 0.99007225036621], y)


def short_term(x, win=0.4, hop=0.1):
    y = kweight(x); n, h = int(win * FS), int(hop * FS)
    c = np.cumsum(np.concatenate([[0.0], y * y]))
    p = (c[n::h] - c[:-n:h]) / n
    return -0.691 + 10 * np.log10(p + 1e-20)


def describe(x):
    st = short_term(x)
    active = st[st > max(-60.0, np.percentile(st, 95) - 30)]
    f, p = signal.welch(x, FS, nperseg=8192)
    edges = 1000 * 2.0 ** (np.arange(-17, 14) / 3.0)
    bands = np.array([10 * np.log10(np.mean(p[(f >= lo) & (f < hi)]) + 1e-30) for lo, hi in zip(edges[:-1], edges[1:])])
    hp = signal.sosfilt(signal.butter(4, [5000, 10000], "bp", fs=FS, output="sos"), x)
    bp = signal.sosfilt(signal.butter(4, [300, 3000], "bp", fs=FS, output="sos"), x)
    env = lambda v: np.sqrt(np.mean((v[: len(v) // 480 * 480] ** 2).reshape(-1, 480), 1) + 1e-20)      # level every 10 ms
    ess = 20 * np.log10(env(hp) / env(bp))
    loud = 20 * np.log10(env(x)); voiced = loud > np.percentile(loud, 60)
    pk = np.max(np.abs(signal.resample_poly(x, 4, 1)))
    return {"loudness_lufs": float(-0.691 + 10 * np.log10(np.mean(10 ** ((active + 0.691) / 10)))),
            "loudness_range_lu": float(np.percentile(active, 95) - np.percentile(active, 10)),
            "true_peak_db": float(20 * np.log10(pk + 1e-12)),
            "peak_over_loudness_db": float(20 * np.log10(pk + 1e-12) - np.mean(active)),
            "ess_level_loudest_5pc_db": float(np.percentile(ess[voiced], 95)),
            "third_octave_centres_hz": [float(np.sqrt(lo * hi)) for lo, hi in zip(edges[:-1], edges[1:])],
            "third_octave_db": [float(b) for b in bands]}


def dynamics(raw, out):
    """How the level was changed as a function of the level going in: the working ratio and where it starts."""
    a, b = short_term(raw, 0.05, 0.025), short_term(out, 0.05, 0.025)
    n = min(len(a), len(b)); a, b = a[:n], b[:n]
    keep = a > np.percentile(a, 97) - 36
    a, b = a[keep], b[keep] - a[keep]
    order = np.argsort(a); a, b = a[order], b[order]
    q = np.array_split(np.arange(len(a)), 8)
    xs = np.array([a[i].mean() for i in q]); ys = np.array([b[i].mean() for i in q])
    slope_top = np.polyfit(xs[-3:], ys[-3:], 1)[0]; slope_low = np.polyfit(xs[:3], ys[:3], 1)[0]
    return {"gain_by_input_level_db": [[round(float(u), 1), round(float(v), 2)] for u, v in zip(xs, ys)],
            "ratio_on_loud_parts": round(float(1 / max(1e-3, 1 + slope_top)), 2), "ratio_on_quiet_parts": round(float(1 / max(1e-3, 1 + slope_low)), 2),
            "gain_spread_db": round(float(ys.max() - ys.min()), 2)}


def compare(name, raw, x):
    r, y, lag = align(raw, x)
    d0, d1 = describe(r), describe(y)
    tone = np.array(d1["third_octave_db"]) - np.array(d0["third_octave_db"])
    tone -= np.median(tone[8:22])                                 # tone change with the overall level change taken out
    return {"name": name, "shift_ms": round(1000 * lag / FS, 1),
            "loudness_change_lu": round(d1["loudness_lufs"] - d0["loudness_lufs"], 2),
            "loudness_range_change_lu": round(d1["loudness_range_lu"] - d0["loudness_range_lu"], 2),
            "peak_over_loudness_change_db": round(d1["peak_over_loudness_db"] - d0["peak_over_loudness_db"], 2),
            "ess_change_db": round(d1["ess_level_loudest_5pc_db"] - d0["ess_level_loudest_5pc_db"], 2),
            "tone_change_db": {f"{int(round(c))}": round(float(t), 1) for c, t in zip(d0["third_octave_centres_hz"], tone) if 60 <= c <= 16000},
            "dynamics": dynamics(r, y), "after": {k: round(v, 2) for k, v in d1.items() if not isinstance(v, list)}}


if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    out = sys.argv[sys.argv.index("--out") + 1] if "--out" in sys.argv else None
    if out in args: args.remove(out)
    raw = load(args[0])
    reports = [compare("reference", raw, load(args[1]))] + ([compare("MU", raw, load(args[2]))] if len(args) > 2 else [])
    for r in reports:
        print(f"\n== {r['name']} against the raw vocal (lined up by {r['shift_ms']} ms)")
        print(f"   loudness {r['loudness_change_lu']:+.1f} LU, loudness range {r['loudness_range_change_lu']:+.1f} LU, peaks over loudness {r['peak_over_loudness_change_db']:+.1f} dB, loudest esses {r['ess_change_db']:+.1f} dB")
        print(f"   working ratio on the loud parts {r['dynamics']['ratio_on_loud_parts']}:1, on the quiet parts {r['dynamics']['ratio_on_quiet_parts']}:1")
        print("   tone:", "  ".join(f"{k} Hz {v:+.1f}" for k, v in list(r["tone_change_db"].items())[::3]))
    if len(reports) == 2:
        a, b = reports
        gap = {k: round(b["tone_change_db"][k] - a["tone_change_db"][k], 1) for k in a["tone_change_db"]}
        worst = sorted(gap.items(), key=lambda kv: -abs(kv[1]))[:5]
        print("\n== MU against the reference")
        print(f"   loudness range {b['loudness_range_change_lu'] - a['loudness_range_change_lu']:+.1f} LU, peaks over loudness {b['peak_over_loudness_change_db'] - a['peak_over_loudness_change_db']:+.1f} dB, esses {b['ess_change_db'] - a['ess_change_db']:+.1f} dB")
        print("   largest tone differences:", ", ".join(f"{k} Hz {v:+.1f} dB" for k, v in worst))
    if out: json.dump(reports, open(out, "w"), indent=1)
