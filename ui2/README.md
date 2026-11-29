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
| `ui2/src/hw/` | Knob, switch, meters, the circuit strip |
| `ui2/tools/make_robot.py` | Writes the placeholder robot, `public/models/mu-bot.glb` |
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

`mu-bot.glb` is a stand-in made by `tools/make_robot.py`. It is a real rigged model (16 joints, one skinned
mesh, physically based materials, nine clips), so the real character can replace it by exporting a GLB from
Blender that keeps these names:

| Kind | Names | Notes |
| --- | --- | --- |
| Clips that loop | `Idle`, `IdleLook`, `Groove`, `Think`, `Sleep` | `Groove` must be exactly two beats long with the low point of the bounce on each beat: it is placed by the song's beat position |
| Clips that play once | `Wave`, `Flinch`, `Cheer`, `IdleStretch` | |
| Joints | `Head`, `Chest`, `Antenna` | Turned in code on top of the clips (looking at the pointer, wobble). Missing ones are skipped |
| Mesh | `Visor` (or a material named `visor`) | A flat panel with texture coordinates; the face is painted onto it |
| Materials | `glow` | Any material with this name is brightened by the sound |

A clip that is missing falls back to `Idle`. The robot faces +Z, stands on the origin and is about 1.6 units tall.
