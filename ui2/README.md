# MU 2.0 interface (experimental)

The new interface for Musically Unorthodox: a web page (React, TypeScript, Three.js) shown inside the plugin
window by the system's own web view (WebKit on a Mac, WebView2 on Windows). The audio engine is the same C++
engine as before. The page never processes audio; it talks to the engine through one checked bridge.

This lives on the `mu2` branch. The released plugin (`main`, build 26) is not affected: `mu2` builds a separate
plugin called **MU 2 Preview** with its own plugin codes, published as a pre-release.

## Where things are

| Path | What it is |
| --- | --- |
| `ui2/src/bridge/` | The page's side of the bridge: message types (`protocol.ts`), the doorway (`backend.ts`), what the page knows about the engine (`engine.ts`), and a simulated engine for working in a browser (`mock.ts`) |
| `ui2/src/robot/` | The robot: behaviour with no drawing in it (`brain.ts`, tested), its face (`visor.ts`), the 3D room and model (`scene.ts`), the drawing loop and its rules (`RobotStage.tsx`) |
| `ui2/src/eq/` | The EQ display, drawn from the engine's own curve and analysers |
| `ui2/src/hw/` | The design system's parts: knobs in three sizes (bound to a parameter, or free for a lesson), switches, choices, a module with its power key, lamp strips, the meter rail, the circuit strip. `Control` draws any parameter as whatever it is |
| `ui2/src/pages/` | The pages. `spec.ts` lists which real parameters sit on the pages that are generated (Tone, Tune, FX, Master); Dynamics, EQ, Presets, Overview and Setup are built by hand. `spec.test.ts` checks every id against the plugin's own source |
| `ui2/src/assistant/` | The conversation with MU-01. All the understanding is in the plugin (`Source/assistant/`); the page shows the conversation and sends what is typed |
| `ui2/src/learn/` | The Learn page: lessons (`lessons.ts`, with goals judged from what the booth's tool measurably did), their pictures (`demos.tsx`) and the page |
| `Source/assistant/Assistant.*` | MU-01's side of a conversation: a sentence becomes steps from a fixed list, read by the plugin itself or by the local language model held to a schema; every change goes through the command system |
| `Source/learn/PracticeBooth.*` | The lessons' separate signal path: its own loop, tools and settings, never the mix's |
| `tools/character/` | The pipeline that turns the studio's original MU-01 model into the three GLB files in `ui2/public/models` |
| `Source/ui2/Bridge.*` | The engine's side of the bridge. No web view in it, so it is tested without one |
| `Source/ui2/WebEditor.*` | The web view in the plugin window, and the pack the page is served from |
| `Source/tests/WebCheck.cpp` | `MUWebCheck bridge` (no browser) and `MUWebCheck web` (real editors, real web view) |

## Building

```
cd ui2
npm ci
npm test            # the robot's behaviour
npm run build       # writes ui2/dist
npm run check       # opens ui2/dist in headless Chrome with the simulated engine
```

CMake packs `ui2/dist` into one zip inside the plugin when it is configured. Without `ui2/dist` the plugin
builds with the classic interface only (`-DMU_REQUIRE_UI2=ON` makes that an error instead).
`-DMU_PREVIEW=ON` builds the side-by-side "MU 2 Preview" plugin.

Working on the page without rebuilding the plugin:

- `npm run dev` and open the address it prints: the engine is simulated (`?mock=play`, `silent` or `clip`).
- `MU_UI2_DIR=/path/to/ui2/dist` makes the plugin serve the page from that folder instead of its pack.
- `MU_UI2=web` or `MU_UI2=classic` forces which interface an editor opens with.

Nothing is fetched from the internet at run time: fonts, the model and all code are in the pack, the page's
content policy allows only its own origin, and the web view refuses to open anything else.

## The bridge

The page sends one kind of event, `mu:call`, with an `op`. The engine checks every call and refuses what it does
not recognise (`mu:error`). Parameters are changed only through `juce::ParameterAttachment`, so the host sees
gestures and automation exactly as from a native control.

| Call | Meaning |
| --- | --- |
| `hello` | The page has loaded. Answered with `mu:hello`. Nothing else is accepted first |
| `subscribe { ids }` | Describe these parameters and keep me told of their values |
| `begin { id }`, `end { id }` | A control is pressed, let go (one host gesture) |
| `set { id, n }` or `set { id, v }` | New value, from 0 to 1 or in real units; held to the parameter's range |
| `option { key, value }` | `fps` 60 or 30, `quality` 1 or 0, `bot` 1 or 0. Saved per computer |
| `size { value }` | Window size: 0 compact, 1 standard, 2 large (a web view covers the corner a native window is dragged by) |
| `stats { data }` | The page's own drawing measurements, for diagnostics |
| `interface { value: "classic" }` | Go back to the classic interface |

| Event | Sent | Carries |
| --- | --- | --- |
| `mu:frame` | 30 a second while showing | Peaks, loudness, true peak, clipping, gain reduction, playing, tempo, beat position, detected note |
| `mu:spec` | 15 a second | Spectrum before and after the chain, 96 points |
| `mu:eq` | When the EQ changes | The eight bands and the response curve, worked out by the engine's own filter maths |
| `mu:params` | When values change | Parameter values (real, 0 to 1, text); descriptions after a subscribe |
| `mu:state` | When it changes | Role, preset, assistant stages, tutor, lessons done, session size |
| `mu:pause` | Window hidden or shown | The page stops and restarts its drawing |

`PROTOCOL` in `protocol.ts` and `kProtocol` in `Bridge.h` are the same number and change together.

## The robot model

The robot is MU-01, the studio's own character. `ui2/public/models` holds three versions, one per graphics
mode, all made from the original model by `tools/character/build_all.sh`:

| File | Used by | Triangles | Textures |
| --- | --- | --- | --- |
| `mu01_high.glb` | High, Standard | 30,000 | 2048 |
| `mu01_low.glb` | Low | 15,000 | 1024 |
| `mu01_min.glb` | Performance | 7,000 | 512 |

The page works from names, so a new export only has to keep them:

| Kind | Names | Notes |
| --- | --- | --- |
| Clips that loop | `Idle`, `IdleLook`, `Groove`, `Think`, `Sleep`, `Work` | `Groove` must be exactly two beats long with the low point of the bounce on each beat: it is placed by the song's beat position |
| Clips that play once | `Wave`, `Flinch`, `Cheer`, `IdleStretch` | They start and end in the standing pose |
| Joints | `Head`, `Chest` | Turned in code on top of the clips (looking at the pointer). Their own axes must be X left, Y up, Z forward |
| Mesh | `Visor` | A curved screen just over the visor glass with texture coordinates 0 to 1. The face is drawn onto it as added light, so the glass underneath keeps its reflections |
| Mesh | `ChestDisplay` | A flat screen in the lower chest panel |
| Materials | `mu_head`, `mu_body`, `mu_legs` | The same textures three times. Each one's glow is driven separately: headphone badges, chest badge, piano-key soles |

`Work` is MU-01 at his console. It plays only while an assistant is changing settings or the person is moving
a control.

`mu_desk.glb` is the MU console, an original design built by `tools/character/build_desk.py` in the same
space as the character. Its twelve faders (`Fader_00` to `Fader_11`, children of `DeskTop`) are moved by the
plugin's real settings: the eight EQ band gains, then compressor threshold, ratio, drive and output. `DeskScreen`
shows the real spectrum after processing and the level of each side.

A clip that is missing falls back to `Idle`. The character faces +Z and stands on the origin; the page scales
it to the room, so the size it was modelled at does not matter.
