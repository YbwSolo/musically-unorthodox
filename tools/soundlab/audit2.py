#!/usr/bin/env python3
"""MU Sound Lab: the second audit (build 11). The processors the first one only timed, and the chain as a whole.

  gate      level in against level out around the threshold, for each engine
  echo      when the repeats come back and how fast they die away, for each style
  doubler   how far the doubles are detuned, and what the result does in mono
  harmony   whether each harmony voice lands on the note of the scale
  chain     the same vocal recorded 6, 12 and 18 dB quieter through the same preset: does it get the same treatment?

    python3 tools/soundlab/audit2.py <build-dir> <out.json> [vocal.f32 mono 48 kHz]

build-dir holds MUSoundLab, MUVoiceLab and MUChainLab. The chain test needs a vocal and a display (Xvfb is enough).
Targets are engineering targets; nothing is compared with another company's plugin and nothing here is a listening test.
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from scipy import signal

BUILD, OUT = sys.argv[1], sys.argv[2]
VOCAL = sys.argv[3] if len(sys.argv) > 3 else None
FS = 48000
TMP = tempfile.mkdtemp(prefix="audit2")
db = lambda v: 20 * np.log10(np.maximum(np.abs(v), 1e-12))
results, findings = {}, []
note = lambda sev, module, text: findings.append({"severity": sev, "module": module, "text": text})


def lab(tool, x, module, *extra, **opt):
    a, b = os.path.join(TMP, "in.f32"), os.path.join(TMP, "out.f32")
    np.asarray(x, np.float32).tofile(a)
    p = subprocess.run([os.path.join(BUILD, tool), a, b, module, *extra] + [f"{k}={v}" for k, v in opt.items()], capture_output=True, text=True, timeout=900)
    y = np.fromfile(b, np.float32).astype(np.float64).reshape(-1, 2)
    lines = [l for l in p.stdout.strip().splitlines() if l.startswith("{")]
    return y, (json.loads(lines[-1]) if lines else {})


# ---------------------------------------------------------------- gate
t = np.arange(3 * FS) / FS
gate = {}
for engine in (2, 3):
    curve = {}
    for level in (-70, -60, -56, -54, -53, -52, -51, -50.5, -49, -40):
        y, _ = lab("MUSoundLab", 10 ** (level / 20) * np.sin(2 * np.pi * 300 * t), "gate", thr=-50, range=20, engine=engine)
        curve[str(level)] = round(float(db(np.sqrt(np.mean(y[2 * FS:, 0] ** 2)) * np.sqrt(2)) - level), 1)
    gate[f"engine_{engine}_change_db_by_input_level"] = curve
    worst = max(curve.values())
    if worst > 0.5: note(3, "Gate", f"Engine {engine}: with the threshold at -50 dB, a sound sitting between -54 and -50 dB while the gate is closed is turned UP, by as much as {worst} dB. Breaths and room noise just under the threshold surge instead of fading. A closed gate should only ever turn down.")
results["gate"] = gate

# ---------------------------------------------------------------- echo
x = np.zeros(4 * FS); x[4800:4896] = np.hanning(96) * np.sin(2 * np.pi * 1000 * np.arange(96) / FS) * 0.5
echo = {}
for style, name in enumerate(["Digital", "Tape", "Analog", "Diffused"]):
    y, info = lab("MUSoundLab", x, "echo", time=250, mix=1.0, fb=0.5, style=style, pattern=1, width=0.0, duck=0, drive=0.0, tone=1.0)
    env = np.abs(signal.hilbert(y.mean(axis=1)))
    hits = []
    for k in range(0, 5):
        c = 4848 + int(k * 0.25 * FS); seg = env[c - 2400: c + 2400]; j = int(np.argmax(seg))
        hits.append(((c - 2400 + j - 4848) / FS * 1000, float(db(seg[j]))))
    echo[name] = {"repeat_times_ms": [round(h[0], 1) for h in hits[1:]], "level_drop_per_repeat_db": [round(hits[i][1] - hits[i + 1][1], 1) for i in range(1, 4)],
                  "first_repeat_against_dry_db": round(hits[1][1] - hits[0][1], 1), "cost_percent_of_realtime": info.get("realtime_percent")}
    if name != "Diffused":
        late = max(abs(tm - 250 * (i + 1)) for i, tm in enumerate(echo[name]["repeat_times_ms"]))
        if late > 2: note(2, "Echo", f"{name}: a repeat arrives {late:.1f} ms away from where the time setting puts it (target within 1 ms).")
        drop = echo[name]["level_drop_per_repeat_db"]
        if max(drop) - min(drop) > 1.5 or abs(np.mean(drop) - 6.0) > 1.5: note(2, "Echo", f"{name}: at 50% feedback each repeat should be about 6 dB quieter than the last; measured {drop}.")
results["echo"] = echo

# ---------------------------------------------------------------- doubler
dbl = {}
s = 0.2 * np.sin(2 * np.pi * 440 * np.arange(6 * FS) / FS)
y, info = lab("MUSoundLab", s, "doubler", mix=1.0, detune=9, timing=0.5, width=1.0, voices=0)
for ch, side in ((0, "left"), (1, "right")):
    seg = y[2 * FS: 6 * FS, ch] * np.blackman(4 * FS)
    S = np.abs(np.fft.rfft(seg)); f = np.fft.rfftfreq(len(seg), 1 / FS); band = (f > 420) & (f < 460)
    peaks = signal.find_peaks(S[band], height=S[band].max() * 0.2)[0]
    dbl[f"{side}_voices_cents_and_level"] = [[round(float(1200 * np.log2(f[band][p] / 440)), 1), round(float(db(S[band][p] / S[band].max())), 1)] for p in peaks]
dbl["cost_percent_of_realtime"] = info.get("realtime_percent")
detunes = [abs(c) for side in ("left", "right") for c, _ in dbl[f"{side}_voices_cents_and_level"] if abs(c) > 1]
if detunes and (min(detunes) < 6 or max(detunes) > 13): note(1, "Doubler", f"Set to 9 cents, the doubles sit {sorted(round(d, 1) for d in detunes)} cents from the lead.")
mono = y.mean(axis=1)[2 * FS:]
env = np.abs(signal.hilbert(mono)); env = signal.sosfiltfilt(signal.butter(2, 30, fs=FS, output="sos"), env)
dbl["mono_level_swing_db_on_a_steady_note"] = round(float(db(np.percentile(env, 98)) - db(np.percentile(env, 2))), 1)
results["doubler"] = dbl

# ---------------------------------------------------------------- harmony
n = 4 * FS; ph = 2 * np.pi * 220.0 * np.arange(n) / FS; v = np.zeros(n)
for k in range(1, 40): v += np.sin(k * ph) / k
for fc, bw, g in ((700, 110, 3.0), (1200, 140, 2.0)):
    b, a = signal.iirpeak(fc, fc / bw, fs=FS); v = v + g * signal.lfilter(b, a, v)
v = 0.25 * v / np.max(np.abs(v))
harm = {}
for voicing, name, semis in ((0, "Third up", 3), (1, "Fifth up", 7), (3, "Octave up", 12), (4, "Octave down", -12), (5, "Third below", -4)):
    y, _ = lab("MUVoiceLab", v, "harmony", "stereo=1", voicing=voicing, humanise=0)
    m = y.mean(axis=1)[2 * FS: int(3.5 * FS)]
    S = np.abs(np.fft.rfft(m * np.blackman(len(m)))); f = np.fft.rfftfreq(len(m), 1 / FS)
    target = 220.0 * 2 ** (semis / 12); band = (f > target * 0.94) & (f < target * 1.06); k = int(np.argmax(S[band]))
    lead = S[(f > 213) & (f < 227)].max()
    harm[name] = {"cents_from_the_scale_note": round(float(1200 * np.log2(f[band][k] / target)), 1), "level_against_the_lead_db": round(float(db(S[band][k] / lead)), 1)}
    # equal temperament puts a major third 14 cents above the pure one and a fifth 2 cents below: within that either is in tune
    if abs(harm[name]["cents_from_the_scale_note"]) > 15: note(2, "Harmony", f"{name}: on an A in C major the voice lands {harm[name]['cents_from_the_scale_note']} cents from the note of the scale.")
results["harmony_on_A3_in_C_major"] = harm

# ---------------------------------------------------------------- the chain: the same take, recorded quieter
if VOCAL:
    chain = {}
    for preset in ("Rap vocal - punchy", "Rap vocal - aggressive"):
        outs = {}
        for gain in (0, -6, -12, -18):
            out = os.path.join(TMP, f"chain{gain}.f32")
            p = subprocess.run([os.path.join(BUILD, "MUChainLab"), VOCAL, out, f"preset={preset}", f"gain={gain}"], capture_output=True, text=True, timeout=900)
            info = json.loads([l for l in p.stdout.strip().splitlines() if l.startswith("{")][-1])
            outs[gain] = (np.fromfile(out, np.float32).astype(np.float64).reshape(-1, 2).mean(axis=1), info)
        ref = outs[0][0]; row = {}
        for gain in (-6, -12, -18):
            y = outs[gain][0]; m = min(len(y), len(ref)); k = np.dot(y[:m], ref[:m]) / np.dot(y[:m], y[:m]); r = ref[:m] - k * y[:m]
            row[f"{gain} dB"] = {"difference_below_the_signal_db": round(float(db(np.std(ref[:m]) / np.std(r))), 1),
                                  "compressor_average_reduction_db": round(outs[gain][1]["comp_reduction_avg_db"], 2), "threshold_followed_by_db": round(outs[0][1]["comp_threshold"] - outs[gain][1]["comp_threshold"], 1)}
        chain[preset] = {"at_full_level": {"compressor_average_reduction_db": round(outs[0][1]["comp_reduction_avg_db"], 2), "loudness_out_lufs": round(outs[0][1]["lufs_out"], 1), "true_peak_out_db": round(outs[0][1]["true_peak_out"], 1)}, "recorded_quieter_by": row}
        worst = min(v["difference_below_the_signal_db"] for v in row.values())
        if worst < 20: note(1, "Chain", f"{preset}: the same take recorded quieter comes out up to {worst} dB-below-signal different once levels are matched (target: 30 dB or more below). Most of it is the level rider starting phrases at a slightly different gain.")
    results["chain_level_consistency"] = chain

results["findings"] = sorted(findings, key=lambda f: -f["severity"])
json.dump(results, open(OUT, "w"), indent=1)
for f in results["findings"]: print(f"[{f['severity']}] {f['module']}: {f['text']}")
print(f"{len(findings)} finding(s); written to {OUT}")
