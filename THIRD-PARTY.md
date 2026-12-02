# Third-party code and research sources

This file lists the outside code in Musically Unorthodox and every open-source project studied for it. It was started
on 2026-11-30 and the first table is not complete yet: the fonts, the build tools and the language-model helper
still have to be added with their licences. Licences were read from each repository's own licence file on the date shown,
not from memory.

## Code that ships inside the plugin

| Project | What is used | Licence |
|---|---|---|
| JUCE 8 | The plugin framework | See the JUCE licence terms for the tier in use |
| three.js (r187) | The 3D view of MU-01 in the 2.0 interface | MIT |
| React 19 | The 2.0 interface | MIT |

No DSP from any project below ships in the plugin yet.

## Code used only for measurement (not in the plugin)

| Project | What | Where | Licence |
|---|---|---|---|
| Airwindows, ClipOnly2 | The clipping algorithm, transcribed to Python to measure it against MU's clipper | `tools/soundlab/experiments/clip_compare.py` | MIT, Copyright (c) 2016 airwindows |
| Airwindows, Density and PurestDrive | The two saturation algorithms, transcribed to Python to measure them against MU's saturator | `tools/soundlab/experiments/sat_compare.py` | MIT, Copyright (c) 2016 airwindows |
| Airwindows, DeEss | The de-essing algorithm (one channel, without its added noise and dither), transcribed to Python to measure it against MU's de-esser | `tools/soundlab/experiments/deess_compare.py` | MIT, Copyright (c) 2016 airwindows |

## Projects studied (licence read 2026-11-30)

May be integrated directly, with attribution, where it measures and sounds better:

| Project | Licence |
|---|---|
| airwindows/airwindows | MIT |
| Signalsmith-Audio/signalsmith-stretch | MIT |
| jurihock/stftPitchShift (the library) | MIT |
| GhostNoteAudio/CloudSeedCore | MIT |
| jiixyj/libebur128 | MIT |
| ggml-org/whisper.cpp | MIT |
| Chowdhury-DSP/chowdsp_wdf | BSD 3-Clause |
| Chowdhury-DSP/ChowMatrix | BSD 3-Clause |
| sdunifon/skatotune | ISC |
| spotify/basic-pitch | Apache 2.0 |

Research and benchmarking only. No code from these goes into MU without the owner's approval and a licence that
allows it; anything learned from them is implemented independently from published DSP principles:

| Project | Licence |
|---|---|
| ZL-Audio/ZLEqualizer | AGPL 3.0 |
| ZL-Audio/ZLCompressor | AGPL 3.0 |
| NicoFerni/snaptune | AGPL 3.0 |
| jatinchowdhury18/AnalogTapeModel | GPL 3.0 |
| Chowdhury-DSP/BYOD | GPL 3.0 |
| jurihock/stftPitchShiftPlugin (the plugin around the MIT library) | GPL 3.0 |
| michaelwillis/dragonfly-reverb | GPL 3.0 |
| lsp-plugins/lsp-plugins | GPL 3.0 and LGPL 3.0 (both files present; each part to be checked) |
| Chowdhury-DSP/chowdsp_utils | Per module: each module's own licence must be checked before any use; non-module code is GPL 3.0 |

Not yet checked: the licences of each project's own dependencies, and file-level notices beyond Airwindows (whose
source files each state the MIT licence).
