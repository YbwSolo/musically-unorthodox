#!/usr/bin/env python3
"""MU Sound Lab: the DSP audit.

Runs every processor on its own, through the real engine code (the MUSoundLab tool), with test signals whose
correct result is known, and measures how far the processor is from it. Nothing here is a listening test and
nothing is compared with any other company's plugin: the targets are engineering targets, stated next to
each figure, and a processor that meets them can still sound wrong. It finds the faults that can be found
with numbers, ranks them, and gives every later change a before and after.

    python3 tools/soundlab/audit.py <path-to-MUSoundLab> <out-dir> [vocal.f32]
    MU_ENGINE=2 python3 tools/soundlab/audit.py ...      # measure the 2.0 engine instead of the original

vocal.f32 (optional): a raw mono vocal, 32-bit float, 48 kHz, for the tests that need a real voice.
Writes <out-dir>/audit.json and <out-dir>/audit.md.
"""
import json, os, subprocess, sys, tempfile
import numpy as np
from scipy import signal

LAB, OUT = sys.argv[1], sys.argv[2]
VOCAL = sys.argv[3] if len(sys.argv) > 3 else None
os.makedirs(OUT, exist_ok=True)
TMP = tempfile.mkdtemp(prefix="soundlab")
FS = 48000
ENGINE = int(os.environ.get("MU_ENGINE", "1"))       # which generation of the sound engine to measure
findings = []          # (severity 0..3, module, text)
results = {}


def run(module, x, fs=FS, **opt):
    """Process mono x through one module. Returns (stereo array [n,2], info dict)."""
    a, b = os.path.join(TMP, "in.f32"), os.path.join(TMP, "out.f32")
    np.asarray(x, np.float32).tofile(a)
    if module in ("sat", "eq"): opt.setdefault("engine", ENGINE)
    args = [LAB, a, b, module, f"fs={fs}"] + [f"{k}={v}" for k, v in opt.items()]
    p = subprocess.run(args, capture_output=True, text=True, timeout=600)
    info = json.loads(p.stdout.strip().splitlines()[-1])
    y = np.fromfile(b, np.float32).astype(np.float64).reshape(-1, 2)
    return y, info


db = lambda v: 20 * np.log10(np.maximum(np.abs(v), 1e-12))
rms = lambda v: float(np.sqrt(np.mean(np.square(v)) + 1e-30))
sine = lambda f, secs, level_db, fs=FS: 10 ** (level_db / 20) * np.sin(2 * np.pi * f * np.arange(int(secs * fs)) / fs)


def spectrum(x, fs=FS):
    w = signal.windows.blackmanharris(len(x))
    s = np.abs(np.fft.rfft(x * w)) / (np.sum(w) / 2)
    return np.fft.rfftfreq(len(x), 1 / fs), s


def harmonics(x, f0, fs=FS, count=9):
    """Level of the fundamental and of each harmonic, and of the strongest thing that is not a harmonic
    (aliasing, noise, intermodulation), all in dB relative to the fundamental."""
    f, s = spectrum(x, fs)
    width = max(3, int(round(12 / (f[1] - f[0]))))
    def peak(freq):
        i = int(round(freq / (f[1] - f[0])))
        return float(np.sqrt(np.sum(s[max(0, i - width): i + width + 1] ** 2)))
    fund = peak(f0)
    hs = []
    mask = np.ones(len(s), bool)
    mask[: int(20 / (f[1] - f[0]))] = False
    k = 1
    while k * f0 < fs / 2 - 50:
        i = int(round(k * f0 / (f[1] - f[0])))
        mask[max(0, i - 3 * width): i + 3 * width + 1] = False
        if 2 <= k <= count: hs.append(peak(k * f0))
        k += 1
    thd = float(np.sqrt(np.sum(np.square(hs))) / fund) if hs else 0.0
    other = float(s[mask].max() / fund) if mask.any() else 0.0
    heard = mask & (f < 20000)
    other_heard = float(s[heard].max() / fund) if heard.any() else 0.0
    other_total = float(np.sqrt(np.sum(s[mask] ** 2)) / fund)
    return {"thd_percent": 100 * thd, "harmonics_db": [round(float(db(h / fund)), 1) for h in hs],
            "worst_other_db": round(float(db(other)), 1), "worst_other_below_20k_db": round(float(db(other_heard)), 1), "other_total_db": round(float(db(other_total)), 1)}


def envelope(x, fs=FS, ms=3.0):
    e = np.abs(signal.hilbert(x))
    k = int(fs * ms / 1000)
    return signal.filtfilt(np.ones(k) / k, [1.0], e)


def note(sev, module, text):
    findings.append((sev, module, text))


# --------------------------------------------------------------------------- the lab itself
x = np.random.default_rng(1).standard_normal(FS) * 0.1
y, _ = run("none", x)
results["lab"] = {"pass_through_error_db": round(float(db(np.max(np.abs(y[:, 0] - x.astype(np.float32))))), 1)}

# --------------------------------------------------------------------------- compressor
STYLES = ["Clean", "Punch", "Smooth", "Glue", "Vocal"]
comp = {}
levels = np.arange(-40, 1, 4)
stair = np.concatenate([sine(1000, 1.0, L) for L in levels])
step = np.concatenate([sine(1000, 1.0, -30), sine(1000, 1.0, -6), sine(1000, 1.5, -30)])
for si, style in enumerate(STYLES):
    c = {}
    y, info = run("comp", stair, style=si, thr=-18, ratio=4, knee=6, att=10, rel=120)
    out = np.array([db(rms(y[int((i + 0.6) * FS): int((i + 0.95) * FS), 0]) * np.sqrt(2)) for i in range(len(levels))])
    gr = out - levels
    ideal = np.array([0.0 if L < -21 else -(L + 21) ** 2 * 0.75 / 12 if L < -15 else -(L + 18) * 0.75 for L in levels])
    c["static_curve_db"] = [round(float(g), 2) for g in gr]
    c["static_max_error_db"] = round(float(np.max(np.abs(gr - ideal))), 2)
    top = (out[-1] - out[-3]) / 8.0
    c["measured_ratio_top"] = round(float(1 / max(top, 1e-3)), 2)
    # timing
    y, _ = run("comp", step, style=si, thr=-18, ratio=4, knee=6, att=10, rel=120)
    g = db(envelope(y[:, 0]) / np.maximum(envelope(step), 1e-9))
    settled = float(np.median(g[int(1.7 * FS): int(1.95 * FS)]))
    a = g[FS: 2 * FS]
    reach = np.argmax(a <= settled * 0.632)
    c["attack_ms_to_63pc"] = round(1000 * reach / FS, 1)
    c["settled_reduction_db"] = round(settled, 2)
    c["overshoot_db"] = round(float(db(np.max(np.abs(y[FS: FS + int(0.03 * FS), 0]))) - db(np.sqrt(2) * rms(y[int(1.7 * FS): int(1.95 * FS), 0]))), 2)
    r = g[2 * FS:]
    rec = np.argmax(r >= settled * 0.368)
    c["release_ms_to_63pc"] = round(1000 * rec / FS, 1)
    # distortion of a held low note: the gain must not follow the waveform
    for name, att, rel in (("default_timing", 10, 120), ("fast_timing", 1, 40)):
        y, _ = run("comp", sine(100, 3.0, -6), style=si, thr=-18, ratio=4, knee=6, att=att, rel=rel)
        c[f"thd_100hz_{name}_percent"] = round(harmonics(y[FS:, 0][: 2 * FS], 100)["thd_percent"], 3)
    y, _ = run("comp", sine(1000, 3.0, -6), style=si, thr=-18, ratio=4, knee=6, att=10, rel=120)
    c["thd_1khz_percent"] = round(harmonics(y[FS:, 0][: 2 * FS], 1000)["thd_percent"], 4)
    # smoothness of the gain on a slowly swelling note
    t = np.arange(4 * FS) / FS
    swell = sine(1000, 4.0, -12) * (10 ** (6 * np.sin(2 * np.pi * 2 * t) / 20))
    y, info = run("comp", swell, style=si, thr=-18, ratio=4, knee=6, att=10, rel=120)
    gg = db(envelope(y[:, 0], ms=1.0) / np.maximum(envelope(swell, ms=1.0), 1e-9))[FS: 3 * FS]
    f, p = signal.welch(gg - gg.mean(), FS, nperseg=FS // 2)
    c["gain_ripple_above_60hz_db"] = round(float(10 * np.log10(np.sum(p[f > 60]) / max(np.sum(p[(f > 0.5) & (f < 20)]), 1e-20))), 1)
    c["cost_percent_of_realtime"] = info["realtime_percent"]
    comp[style] = c
    if c["thd_100hz_default_timing_percent"] > 1.0: note(2, "Compressor", f"{style}: a held 100 Hz note comes out with {c['thd_100hz_default_timing_percent']}% distortion at the default 10 ms / 120 ms timing (target under 0.5%). The gain is following the waveform, which roughens low notes and 808s.")
    if c["thd_100hz_fast_timing_percent"] > 3.0: note(1, "Compressor", f"{style}: at fast timing (1 ms / 40 ms) a 100 Hz note distorts by {c['thd_100hz_fast_timing_percent']}%. Fast settings are how vocal compressors are often driven; a hold or a smoothed detector would keep them clean.")
    if abs(c["attack_ms_to_63pc"] - 10) > 6 and style == "Clean": note(1, "Compressor", f"{style}: set to 10 ms attack, the reduction takes {c['attack_ms_to_63pc']} ms to get two thirds of the way. The dial does not mean what it says.")
    if style == "Clean" and c["release_ms_to_63pc"] > 240: note(1, "Compressor", f"Clean: set to 120 ms release, the gain takes {c['release_ms_to_63pc']} ms to come two thirds of the way back after a loud passage. That is the programme-dependent release working as designed, but the dial reads faster than the compressor behaves.")
    if c["static_max_error_db"] > 1.5 and style == "Clean": note(1, "Compressor", f"{style}: the measured curve is up to {c['static_max_error_db']} dB away from the threshold, ratio and knee that were set.")
results["compressor"] = comp

# --------------------------------------------------------------------------- saturator
TYPES = ["Tape", "Tube", "Warm"]
sat = {}
for ti, name in enumerate(TYPES):
    s = {}
    for drive in (6, 12, 18):
        y, info = run("sat", sine(1000, 2.0, -12), type=ti, drive=drive, mix=1)
        h = harmonics(y[FS // 2: FS // 2 + FS, 0], 1000)
        s[f"drive{drive}"] = {"thd_percent": round(h["thd_percent"], 2), "h2_h3_h4_h5_db": h["harmonics_db"][:4],
                               "level_change_db": round(float(db(rms(y[FS // 2:, 0])) - db(rms(sine(1000, 1.0, -12)))), 2)}
    # false tones: only what lands below 20 kHz counts, where it can be heard
    for fs in (44100, 48000, 96000):
        worst_here = -200.0
        for f0 in (3000, 5000, 7000):
            y, info = run("sat", sine(f0, 2.0, -6, fs), fs=fs, type=ti, drive=18, mix=1)
            worst_here = max(worst_here, harmonics(y[fs // 2: fs // 2 + fs, 0], f0, fs)["worst_other_below_20k_db"])
        s[f"false_tone_{fs}"] = worst_here
    # at low level the processor should leave the tone alone; the dry and driven paths must line up
    imp = np.zeros(FS); imp[100] = 10 ** (-50 / 20)
    y, info = run("sat", imp, type=ti, drive=6, mix=0.4)
    H = np.abs(np.fft.rfft(y[:, 0], 1 << 16)); f = np.fft.rfftfreq(1 << 16, 1 / FS)
    ref = np.median(H[(f > 200) & (f < 1000)])
    s["small_signal_response_db"] = {str(k): round(float(db(H[np.argmin(np.abs(f - k))] / ref)), 2) for k in (5000, 10000, 15000, 18000, 20000)}
    s["latency_samples"] = info["latency"]
    y, info = run("sat", sine(1000, 2.0, -12), type=ti, drive=12, mix=1)
    s["dc_offset_db"] = round(float(db(abs(np.mean(y[FS // 2:, 0])))), 1)
    s["cost_percent_of_realtime"] = info["realtime_percent"]
    sat[name] = s
    worst = max(s["false_tone_44100"], s["false_tone_48000"])
    if worst > -70: note(2 if worst > -55 else 1, "Saturator", f"{name}: driven hard, a high note leaves a false tone at {worst} dB in the audible range (target under -80 dB). False tones land at frequencies unrelated to the music; on bright vocals they are heard as a hard, brittle edge.")
    hf = min(s["small_signal_response_db"].values())
    if hf < -1.0: note(2, "Saturator", f"{name}: at the default 40% mix, quiet material loses {abs(hf)} dB of top end before any saturation happens. The clean and driven paths do not line up.")
results["saturator"] = sat

# --------------------------------------------------------------------------- EQ
def analog_bell(f, f0, gain_db, q):
    A = 10 ** (gain_db / 40); w = f / f0
    num = (1 - w ** 2) ** 2 + (w * A / q) ** 2
    den = (1 - w ** 2) ** 2 + (w / (A * q)) ** 2
    return 10 * np.log10(num / den)

eqr = {}
imp = np.zeros(1 << 15); imp[0] = 0.5
probe = np.array([8000, 10000, 12000, 15000, 18000, 20000])
for fs in (44100, 48000, 96000):
    for f0 in (10000, 16000):
        y, info = run("eq", imp, fs=fs, type=2, freq=f0, gain=6, q=1.0)
        H = db(np.abs(np.fft.rfft(y[:, 0])) / 0.5); f = np.fft.rfftfreq(len(imp), 1 / fs)
        meas = np.array([H[np.argmin(np.abs(f - p))] for p in probe if p < fs / 2 - 500])
        want = analog_bell(probe[: len(meas)], f0, 6, 1.0)
        eqr[f"bell_{f0}hz_at_{fs}"] = {"measured_db": [round(float(v), 2) for v in meas], "ideal_db": [round(float(v), 2) for v in want],
                                       "max_error_db": round(float(np.max(np.abs(meas - want))), 2)}
eqr["cost_percent_of_realtime"] = info["realtime_percent"]
worst = max(eqr["bell_10000hz_at_48000"]["max_error_db"], eqr["bell_16000hz_at_48000"]["max_error_db"], eqr["bell_16000hz_at_44100"]["max_error_db"])
if worst > 1.0: note(2, "EQ", f"High boosts do not have the shape that is drawn or asked for: a +6 dB bell at 10 to 16 kHz is up to {worst} dB off its true curve near the top of the range (target within 0.5 dB up to 18 kHz). Air boosts come out narrower and duller than on an analogue-modelled EQ; this is why they can sound pinched.")
results["eq"] = eqr

# --------------------------------------------------------------------------- de-esser
de = {}
rng = np.random.default_rng(3)
quiet = signal.lfilter([1], [1, -0.95], rng.standard_normal(2 * FS)) * 0.002
y, info = run("deess", quiet, freq=6000, thr=-6, range=6, split=1)
de["idle_null_db"] = round(float(db(rms(y[:, 0] - quiet.astype(np.float32)) / rms(quiet))), 1)
tone = sine(1000, 2.0, -20)
burst = np.zeros(2 * FS); burst[int(0.8 * FS): int(1.2 * FS)] = sine(7000, 0.4, -12)
for split in (1, 0):
    y, info = run("deess", tone + burst, freq=6000, thr=-30, range=8, split=split)
    seg = slice(int(0.95 * FS), int(1.15 * FS)); before = slice(int(0.3 * FS), int(0.6 * FS))
    f, s_in = spectrum((tone + burst)[seg]); _, s_out = spectrum(y[seg, 0])
    i7, i1 = np.argmin(np.abs(f - 7000)), np.argmin(np.abs(f - 1000))
    k = "split" if split else "wide"
    de[f"{k}_ess_reduction_db"] = round(float(db(s_out[i7 - 3: i7 + 4].max() / s_in[i7 - 3: i7 + 4].max())), 2)
    de[f"{k}_voice_change_db"] = round(float(db(s_out[i1 - 3: i1 + 4].max() / s_in[i1 - 3: i1 + 4].max())), 2)
    hp = signal.sosfiltfilt(signal.butter(4, 4000, "hp", fs=FS, output="sos"), y[:, 0])
    e = envelope(hp, ms=1.0); a = e[int(0.8 * FS): int(1.2 * FS)]
    final = np.median(a[int(0.25 * FS):]); first = a[: int(0.004 * FS)].max()
    de[f"{k}_ess_let_through_first_4ms_db"] = round(float(db(first / final)), 2)
de["cost_percent_of_realtime"] = info["realtime_percent"]
if de["idle_null_db"] > -40: note(1, "De-esser", f"When it is doing nothing it still changes the signal: the difference from the input is only {de['idle_null_db']} dB down (target under -60 dB). The band split is always in the path, so the voice passes through extra filters even with no esses.")
if abs(de["split_ess_reduction_db"] + 8) > 3: note(1, "De-esser", f"Asked for 8 dB on a strong ess, the split mode takes off {abs(de['split_ess_reduction_db'])} dB.")
results["deesser"] = de

# --------------------------------------------------------------------------- pitch correction
def voice(f0_track, secs):
    """A plain synthetic voice: a pulse-like tone with a singer's spectral slope and two vowel resonances."""
    n = int(secs * FS)
    f0 = np.asarray(f0_track(np.arange(n) / FS), float)
    ph = 2 * np.pi * np.cumsum(f0) / FS
    x = np.zeros(n)
    for k in range(1, 40):
        ok = (k * f0) < 9000
        x += ok * np.sin(k * ph) / k
    for fc, bw, g in ((700, 110, 3.0), (1200, 140, 2.0)):
        b, a = signal.iirpeak(fc, fc / bw, fs=FS)
        x = x + g * signal.lfilter(b, a, x)
    x *= np.minimum(1, np.arange(n) / (0.03 * FS)) * np.minimum(1, (n - np.arange(n)) / (0.03 * FS))
    return 0.25 * x / np.max(np.abs(x))


def f0_of(x):
    """Mean fundamental of a steady stretch, from the autocorrelation peak (parabolic)."""
    x = x - np.mean(x)
    n = 1 << 15
    seg = x[:n] * np.hanning(n)
    ac = np.fft.irfft(np.abs(np.fft.rfft(seg, 2 * n)) ** 2)[: n]
    lo, hi = int(FS / 500), int(FS / 80)
    i = lo + np.argmax(ac[lo:hi])
    d = 0.5 * (ac[i - 1] - ac[i + 1]) / (ac[i - 1] - 2 * ac[i] + ac[i + 1])
    return FS / (i + d)


def purity(x, f0):
    """Energy that is not at a harmonic of the note, relative to the energy that is (dB). A clean voice is far below -40."""
    n = 1 << 16
    f, s = spectrum(x[:n])
    p = s ** 2
    k = np.round(f / f0)
    near = (np.abs(f - k * f0) < f0 * 0.06) & (k >= 1)
    band = (f > 60) & (f < 8000)
    return float(10 * np.log10(np.sum(p[band & ~near]) / np.sum(p[band & near])))


tune = {}
A3 = 220.0
sharp = voice(lambda t: A3 * 2 ** (35 / 1200) + 0 * t, 4.0)
tune["input_purity_db"] = round(purity(sharp[FS: 3 * FS], A3 * 2 ** (35 / 1200)), 1)
for label, speed in (("natural_40ms", 40), ("hard_0ms", 0)):
    y, info = run("tune", sharp, key=0, scale=0, speed=speed, vibrato=0, hold=0.3)
    lat = info["latency"]
    seg = y[FS + lat: 3 * FS + lat, 0]
    f = f0_of(seg)
    e = envelope(seg, ms=20.0)
    tune[label] = {"pitch_error_cents": round(float(1200 * np.log2(f / A3)), 1), "purity_db": round(purity(seg, f), 1),
                   "level_flutter_db": round(float(np.std(db(e[2000:-2000]))), 2), "latency_ms": round(1000 * lat / FS, 1),
                   "cost_percent_of_realtime": info["realtime_percent"]}
    t = tune[label]
    if t["purity_db"] > -35: note(3 if t["purity_db"] > -25 else 2, "Pitch correction", f"{label.split('_')[0].capitalize()} setting, steady note 35 cents sharp: the corrected voice carries {t['purity_db']} dB of sound that is not part of the note (the input has {tune['input_purity_db']} dB; target under -45 dB). This is the roughness heard as a glitchy, robotic edge.")
    if abs(t["pitch_error_cents"]) > 5: note(2, "Pitch correction", f"{label}: the corrected note sits {t['pitch_error_cents']} cents from the target (target within 3 cents).")
    if t["level_flutter_db"] > 0.5: note(2, "Pitch correction", f"{label}: the level of a steady corrected note wobbles by {t['level_flutter_db']} dB (target under 0.2 dB), heard as a flutter or gargle.")
# a slide between two notes, and a note with vibrato
slide = voice(lambda t: A3 * 2 ** (np.clip((t - 1.5) / 0.25, 0, 1) * 2 / 12 + 20 / 1200), 4.0)
y, info = run("tune", slide, key=0, scale=0, speed=40, vibrato=0)
lat = info["latency"]
d2 = np.abs(np.diff(y[lat:, 0], 2)); local = np.sqrt(signal.convolve(d2 ** 2, np.ones(480) / 480, mode="same")) + 1e-7
tune["slide_click_count"] = int(np.sum(d2[FS // 2: -FS // 2] > 9 * local[FS // 2: -FS // 2]))
vib = voice(lambda t: A3 * 2 ** ((15 + 45 * np.sin(2 * np.pi * 5.5 * t)) / 1200), 4.0)
for label, keep in (("vibrato_kept", 1.0), ("vibrato_removed", 0.0)):
    y, info = run("tune", vib, key=0, scale=0, speed=40, vibrato=keep)
    lat = info["latency"]; seg = y[FS + lat: 3 * FS + lat, 0]
    hop = 480; cents = []
    for i in range(0, len(seg) - 4096, hop):
        w = seg[i: i + 4096] * np.hanning(4096)
        ac = np.fft.irfft(np.abs(np.fft.rfft(w, 8192)) ** 2)[:4096]
        lo, hi = int(FS / 300), int(FS / 150); j = lo + np.argmax(ac[lo:hi])
        dd = 0.5 * (ac[j - 1] - ac[j + 1]) / (ac[j - 1] - 2 * ac[j] + ac[j + 1])
        cents.append(1200 * np.log2(FS / (j + dd) / A3))
    cents = np.array(cents)
    tune[label] = {"depth_cents_peak": round(float((np.percentile(cents, 97) - np.percentile(cents, 3)) / 2), 1), "centre_cents": round(float(np.median(cents)), 1)}
if tune["vibrato_kept"]["depth_cents_peak"] < 30: note(2, "Pitch correction", f"With Keep vibrato at full, a 45-cent vibrato comes out at {tune['vibrato_kept']['depth_cents_peak']} cents: the correction is flattening the singer's own movement.")
if VOCAL:
    v = np.fromfile(VOCAL, np.float32).astype(np.float64)[: 30 * FS]
    def clicks(x):
        d2 = np.abs(np.diff(x, 2)); local = np.sqrt(signal.convolve(d2 ** 2, np.ones(480) / 480, mode="same")) + 1e-6
        return int(np.sum(d2 > 9 * local))
    tune["real_vocal_clicks_in"] = clicks(v)
    for label, speed in (("natural_40ms", 40), ("hard_0ms", 0)):
        y, info = run("tune", v, key=0, scale=0, speed=speed, vibrato=0.6)
        tune[f"real_vocal_clicks_{label}"] = clicks(y[:, 0])
        tune[f"real_vocal_cost_{label}"] = info["realtime_percent"]
results["pitch_correction"] = tune

# --------------------------------------------------------------------------- reverb
RTYPES = ["Room", "Plate", "Hall", "Chamber", "Cathedral", "Ambient", "Vintage", "Shimmer", "Gated"]
rev = {}
imp = np.zeros(6 * FS); imp[0] = 0.5
def rt60(h, lo=-5, hi=-35):
    e = np.cumsum(h[::-1] ** 2)[::-1]; e = 10 * np.log10(e / e[0] + 1e-20)
    a, b = np.argmax(e <= lo), np.argmax(e <= hi)
    if b <= a: return float("nan")
    return 60.0 * (b - a) / FS / (lo - hi)
rng = np.random.default_rng(7)
for ti, name in enumerate(RTYPES):
    y, info = run("reverb", imp, type=ti, decay=1.2, mix=1, duck=0, predelay=0, mod=0.3)
    L, R = y[:, 0].copy(), y[:, 1].copy()
    L[:8] = 0; R[:8] = 0
    r = {"rt60_s": round(rt60(L), 2)}
    for fc in (250, 1000, 4000):
        sos = signal.butter(3, [fc / 1.414, fc * 1.414], "bp", fs=FS, output="sos")
        r[f"rt60_{fc}hz_s"] = round(rt60(signal.sosfilt(sos, L)), 2)
    # how quickly separate echoes become a smooth wash (1.0 = as dense as noise)
    win = int(0.02 * FS); dens = []
    for i in range(0, int(0.6 * FS), win // 2):
        w = L[i: i + win]; sd = np.std(w)
        dens.append(0.0 if sd < 1e-9 else np.mean(np.abs(w) > sd) / 0.3173)
    dens = np.array(dens); smooth = np.convolve(dens, np.ones(3) / 3, mode="same")
    hit = np.argmax(smooth >= 0.9)
    r["ms_until_dense"] = round(1000 * hit * (win / 2) / FS) if smooth.max() >= 0.9 else None
    r["density_at_300ms"] = round(float(dens[int(0.3 * FS / (win / 2))]), 2)
    # ringing: how far single frequencies stand out of the tail, against noise of the same length treated the same way
    tail = L[int(0.25 * FS): int(1.25 * FS)]
    def peakiness(t):
        f, p = signal.welch(t, FS, nperseg=8192)
        m = (f > 200) & (f < 8000); pdb = 10 * np.log10(p[m] + 1e-30)
        return float(np.percentile(pdb - signal.medfilt(pdb, 201), 99.5))
    ref = np.mean([peakiness(rng.standard_normal(len(tail)) * np.exp(-6.9 * np.arange(len(tail)) / (1.2 * FS))) for _ in range(4)])
    r["ringing_excess_db"] = round(peakiness(tail) - ref, 1)
    t = slice(int(0.1 * FS), int(1.0 * FS))
    r["left_right_likeness"] = round(float(np.corrcoef(L[t], R[t])[0, 1]), 2)
    r["cost_percent_of_realtime"] = info["realtime_percent"]
    rev[name] = r
    if name not in ("Gated", "Shimmer"):
        if not np.isnan(r["rt60_1000hz_s"]) and abs(r["rt60_1000hz_s"] - 1.2) / 1.2 > 0.2: note(1, "Reverb", f"{name}: set to 1.2 s, it rings for {r['rt60_1000hz_s']} s in the middle of the range.")
        if r["ringing_excess_db"] > 4: note(2, "Reverb", f"{name}: single frequencies stand {r['ringing_excess_db']} dB further out of the tail than they do in a smooth decay (target under 3 dB). This is the metallic ring a cheap reverb leaves on a vocal.")
        if name in ("Plate", "Hall", "Chamber", "Cathedral") and (r["ms_until_dense"] is None or r["ms_until_dense"] > 120): note(2, "Reverb", f"{name}: the echoes take {r['ms_until_dense'] if r['ms_until_dense'] is not None else 'more than 600'} ms to blur into a wash (target under 80 ms for a plate or hall). Before that the tail is grainy, and consonants trigger audible flutter.")
results["reverb"] = rev

# --------------------------------------------------------------------------- limiter and clipper
lim = {}
def true_peak_db(x): return float(db(np.max(np.abs(signal.resample_poly(x, 8, 1)))))
rng = np.random.default_rng(11)
prog = signal.lfilter([1], [1, -0.9], rng.standard_normal(4 * FS)); prog = 0.25 * prog / np.max(np.abs(prog))
prog[::4800] += 0.6
y, info = run("limit", prog, gain=12, ceiling=-1)
lim["true_peak_out_db"] = round(max(true_peak_db(y[FS // 4:, 0]), true_peak_db(y[FS // 4:, 1])), 2)
lim["overshoot_db"] = round(lim["true_peak_out_db"] + 1.0, 2)
lim["latency_ms"] = round(1000 * info["latency"] / FS, 2)
for f0 in (60, 1000):
    y, info = run("limit", sine(f0, 3.0, -6), gain=12, ceiling=-1)
    lim[f"thd_{f0}hz_6db_of_limiting_percent"] = round(harmonics(y[FS: 3 * FS, 0], f0)["thd_percent"], 3)
lim["cost_percent_of_realtime"] = info["realtime_percent"]
if lim["overshoot_db"] > 0.15: note(2, "Limiter", f"Set to a -1 dB ceiling, the true peak reaches {lim['true_peak_out_db']} dB: {lim['overshoot_db']} dB over.")
if lim["thd_60hz_6db_of_limiting_percent"] > 1.0: note(2, "Limiter", f"A steady 60 Hz bass note pushed 6 dB into the limiter comes out with {lim['thd_60hz_6db_of_limiting_percent']}% distortion (target under 0.3%). The gain recovers inside each cycle; on 808s this is heard as a buzz.")
results["limiter"] = lim
clp = {}
for fs in (44100, 48000):
    y, info = run("clip", sine(5000, 2.0, -3, fs), fs=fs, thr=-9, soft=0.3)
    clp[f"false_tone_{fs}"] = harmonics(y[fs // 2: fs // 2 + fs, 0], 5000, fs)["worst_other_below_20k_db"]
clp["cost_percent_of_realtime"] = info["realtime_percent"]
if max(clp["false_tone_44100"], clp["false_tone_48000"]) > -70: note(1, "Clipper", f"Clipping a 5 kHz tone 6 dB deep leaves a false tone at {max(clp['false_tone_44100'], clp['false_tone_48000'])} dB in the audible range (target under -80 dB). It only works on the loudest peaks of a master, so this matters less than in the saturator.")
results["clipper"] = clp

# --------------------------------------------------------------------------- the rest: cost only, for now
rest = {}
x = prog
for module, opt in (("echo", {}), ("doubler", {}), ("gate", {})):
    y, info = run(module, x, **opt)
    rest[module] = {"cost_percent_of_realtime": info["realtime_percent"]}
results["not_yet_audited"] = rest

# --------------------------------------------------------------------------- report
findings.sort(key=lambda f: -f[0])
results["engine"] = ENGINE
results["findings"] = [{"severity": s, "module": m, "text": t} for s, m, t in findings]
json.dump(results, open(os.path.join(OUT, "audit.json"), "w"), indent=1)
SEV = {3: "Severe", 2: "Clear fault", 1: "Minor"}
with open(os.path.join(OUT, "audit.md"), "w") as f:
    f.write(f"# MU DSP audit, engine {ENGINE}\n\nMeasured on the engine's own code, one processor at a time. Engineering targets, not a listening test.\n\n")
    f.write("| Rank | Processor | What was measured |\n| --- | --- | --- |\n")
    for s, m, t in findings: f.write(f"| {SEV[s]} | {m} | {t} |\n")
print(open(os.path.join(OUT, "audit.md")).read())
