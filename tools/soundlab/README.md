# MU Sound Lab

Where MU's sound is measured, so that changes to the audio engine are made on evidence and can be checked
afterwards. Three tools:

| Tool | What it does |
| --- | --- |
| `MUSoundLab` (built with the tests, `Source/tests/SoundLab.cpp`) | Runs one processor on a file, exactly as the plugin runs it, at any sample rate. Prints its latency and its cost |
| `audit.py` | Drives `MUSoundLab` with test signals whose right answer is known, measures how far each processor is from it, and ranks the faults. `MU_ENGINE=2` measures the 2.0 engine |
| `reference.py` | Takes a raw vocal and the same vocal after a chain you trust, lines them up and measures what the chain did: tone, dynamics, sibilance, loudness. Add MU's version of the same vocal and it shows the gap |

```
cmake --build build --target MUSoundLab
python3 tools/soundlab/audit.py build/MUSoundLab out/ [raw-vocal.f32]
python3 tools/soundlab/reference.py raw.wav engineer-mix.wav mu.wav
```

`results/` holds the audit of each engine generation as it stood when it was last changed.

## What a measurement can and cannot say

It can find a processor that does something other than what its controls say, or adds something that is not in
the music: a filter with the wrong shape, false tones from saturation, a limiter that overshoots, a reverb tail
that rings. Those are faults and they get fixed.

It cannot say that a compressor has the grip of a classic one, or that a reverb is beautiful. Those are
judged by ear against references, at matched loudness. Nothing in this folder compares MU with another
company's plugin; when reference recordings are supplied, `reference.py` measures the recordings.

## Engine generations

A change that alters the sound is never applied to songs that already exist. Each instance carries an engine
number, saved with the song:

| Engine | What changed | Songs that use it |
| --- | --- | --- |
| 1 | Every build up to 2.0 | Any song saved before 2.0, for as long as it lives |
| 2 | Bells and shelves keep their true shape to the top of the range (were up to 4 dB short near 20 kHz at 48 kHz). Saturation runs at 8x instead of 2x, so driving it hard no longer leaves false tones in the audible range (-42 dB before, under -95 dB for Tape) | New instances |

Adding a generation: give the processor's settings a version field, keep the old path untouched, pass
`MUProcessor::getEngineVersion()` in, add a before-and-after test, and add a row here.
