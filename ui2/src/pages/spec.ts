import type { Scope } from '../hw/scopeSpec'

// What is on the pages that list a tool's controls: which tools, which parameters, in what groups. Every id
// here is one of the plugin's real parameters; a control is drawn from the parameter's own description, so a
// name, range or choice can never differ from the engine's.
/** notes: one parameter holding twelve notes as bits (a scale). chords: sixteen such parameters (Harmony's loop of chords). */
export interface Group { label?: string; ids: string[]; bars?: boolean; notes?: string; chords?: string[] }
export interface Tool { id: string; title: string; about: string; power?: string; groups: Group[]; scope?: Scope;
  /** a tool whose stage is a page of its own instead of a list of controls */
  panel?: 'mastering' | 'stutter'; action?: { name: 'key.find' | 'reverb.fit' | 'tone.fit' | 'comp.auto' | 'eq.reset'; label: string } }

const range = (n: number, f: (i: number) => string) => Array.from({ length: n }, (_, i) => f(i))

export const TONE: Tool[] = [
  { id: 'smooth', title: 'Smooth', about: 'Tames resonances that jump out on some notes.', power: 'smOn', groups: [{ ids: ['smDepth', 'smFocus', 'smSpeed'] }] },
  { id: 'sat', scope: { kind: 'drive', drive: 'satDrive', mix: 'satMix' }, title: 'Saturation', about: 'Adds harmonics: warmth, grit or drive.', power: 'satOn', groups: [{ ids: ['satType', 'satDrive', 'satMix'] }] },
  { id: 'rider', scope: { kind: 'level', target: 'riderTarget' }, title: 'Rider', about: 'Rides the level like a hand on a fader, before the compressor.', power: 'riderOn', groups: [{ ids: ['riderTarget', 'riderRange', 'riderSpeed'] }] },
  { id: 'tame', scope: { kind: 'level' }, title: 'Syllable peaks', about: 'Holds the loudest syllables.', power: 'tameOn', groups: [{ ids: ['tameAmount'] }] },
  { id: 'stereo', scope: { kind: 'spectrum', marks: [{ id: 'stMonoFreq', on: 'stMonoBass' }] }, title: 'Stereo', about: 'Width, and keeping the bass in the middle.', groups: [{ ids: ['stWidth', 'stMonoBass', 'stMonoFreq'] }] },
  { id: 'level', scope: { kind: 'level' }, title: 'Level', about: 'The gain after the processing, and the peak guard.', groups: [{ ids: ['trim', 'outputGain', 'trackGuard'] }] },
  { id: 'space', scope: { kind: 'spectrum', dips: [{ freq: 'vsFreq1', cut: 'vsCut1' }, { freq: 'vsFreq2', cut: 'vsCut2' }, { freq: 'vsFreq3', cut: 'vsCut3' }] }, title: 'Vocal space', about: 'On the tracks around the vocal: dips that open only while the vocal sings.', power: 'vsEnabled',
    groups: [{ ids: ['vsAmount', 'vsSpeed', 'vsCentre'] }, { label: 'Dip 1', ids: ['vsFreq1', 'vsCut1', 'vsQ1'] }, { label: 'Dip 2', ids: ['vsFreq2', 'vsCut2', 'vsQ2'] }, { label: 'Dip 3', ids: ['vsFreq3', 'vsCut3', 'vsQ3'] }] },
]

export const TUNE: Tool[] = [
  { id: 'tune', title: 'Pitch correction', about: 'Pulls the voice onto the notes of a key, from natural to hard tune.', power: 'tuneOn', action: { name: 'key.find', label: 'Find key' },
    groups: [{ label: 'Key', ids: ['tuneKey', 'tuneScale', 'tuneMode'] }, { label: 'Custom scale (used when Scale is Custom)', ids: [], notes: 'tuneNotes' }, { label: 'Correction', ids: ['tuneSpeed', 'tuneAmount', 'tuneFlex', 'tuneHold'] },
             { label: 'Feel', ids: ['tuneVibrato', 'tuneHumanise', 'tuneSlides', 'tuneFormant'] }] },
]

export const FX: Tool[] = [
  { id: 'doubler', title: 'Doubler', about: 'One take made to sound like two or four.', power: 'dblOn', groups: [{ ids: ['dblVoices', 'dblMix', 'dblDetune', 'dblTiming', 'dblWidth'] }] },
  { id: 'delay', scope: { kind: 'echo', sync: 'dlSync', note: 'dlNote', time: 'dlTime', feedback: 'dlFeedback' }, title: 'Delay', about: 'Echoes timed to the song: clean, tape, analog or diffused.', power: 'dlOn',
    groups: [{ label: 'Time', ids: ['dlStyle', 'dlSync', 'dlNote', 'dlTime', 'dlPattern'] }, { label: 'Sound', ids: ['dlMix', 'dlFeedback', 'dlTone', 'dlWidth', 'dlDuck'] }, { label: 'Character', ids: ['dlDrive', 'dlWobble', 'dlLowCut'] }] },
  { id: 'reverb', scope: { kind: 'tail', auto: 'rvAuto', decay: 'rvDecay', pre: 'rvPre' }, title: 'Reverb', about: 'Nine spaces from five different engines.', power: 'rvOn', action: { name: 'reverb.fit', label: 'Fit to this track' },
    groups: [{ label: 'Space', ids: ['rvType', 'rvMix', 'rvAuto', 'rvLength', 'rvDecay', 'rvPre'] }, { label: 'Sound', ids: ['rvTone', 'rvDuck', 'rvLowCut', 'rvWidth'] },
             { label: 'More', ids: ['rvSize', 'rvDiffusion', 'rvModDepth', 'rvModRate', 'rvLowDecay', 'rvEarly', 'rvShimmer', 'rvFreeze'] }] },
  { id: 'harmony', title: 'Harmony', about: 'Up to four extra voices.', power: 'hmOn',
    groups: [{ ids: ['hmMode', 'hmVoicing', 'hmMix', 'hmWidth', 'hmHumanise', 'hmLeading', 'hmChoir'] },
             { label: 'Chords (used when Mode is Chords)', ids: ['hmChordCount', 'hmChordLength'], chords: range(16, (i) => `hmChord${i}`) },
             ...range(4, (v) => String(v + 1)).map((v) => ({ label: `Voice ${v}`, ids: [`hmV${v}On`, `hmV${v}Steps`, `hmV${v}Level`, `hmV${v}Pan`, `hmV${v}Delay`, `hmV${v}Size`, `hmV${v}Detune`] }))] },
  { id: 'shift', title: 'Shift', about: 'The voice moved up or down, spread wide, or held on one note.', power: 'psOn', groups: [{ ids: ['psMode', 'psSemis', 'psFine', 'psCharacter', 'psMix', 'psDrive', 'psWidth'] }] },
  { id: 'phone', title: 'Phone', about: 'A telephone, a megaphone, a radio or a walkie-talkie, with its noise.', power: 'phOn', groups: [{ ids: ['phMode', 'phAmount', 'phTone', 'phDrive', 'phNoise'] }] },
  { id: 'lofi', title: 'Lo-fi', about: 'Old machines: drive, wobble, crush, wear, a dull top and noise.', power: 'lfOn', groups: [{ ids: ['lfDrive', 'lfWobble', 'lfCrush', 'lfWear', 'lfTone', 'lfNoiseType', 'lfNoise', 'lfMix'] }] },
  { id: 'motion', title: 'Motion', about: 'Chorus, flanger, phaser, filter, pan or volume, moved by a wave or a drawn curve.', power: 'mdOn',
    groups: [{ ids: ['mdType', 'mdShape', 'mdSync', 'mdNote', 'mdRate', 'mdDepth', 'mdSmooth', 'mdMix'] }, { label: 'Drawn curve', ids: range(16, (i) => `mdP${i}`), bars: true }] },
  { id: 'chop', title: 'Chop', about: 'Cuts the sound in time with the song: an even pulse or a sixteen-step pattern.', power: 'chOn',
    groups: [{ ids: ['chMode', 'chRate', 'chDepth', 'chShape', 'chLength', 'chGate', 'chSwing'] }, { label: 'Pattern', ids: range(16, (i) => `chS${i}`), bars: true }] },
  { id: 'stutter', title: 'Smart Stutter', about: 'Repeats the start of a word in time with the song, leading into the word itself.', panel: 'stutter', groups: [] },
]

export const MASTER: Tool[] = [
  { id: 'assistant', title: 'Mastering assistant', about: 'Listens to the whole mix, masters it, then measures its own result and tells you what it did.', panel: 'mastering', groups: [] },
  { id: 'track', title: 'This track', about: 'What the track is, and whether the balance engine may move it.', groups: [{ ids: ['role', 'autoBalance'] }] },
  { id: 'targets', scope: { kind: 'level', target: 'targetLufs' }, title: 'Loudness and limiter', about: 'On the stereo output: the loudness aimed for and the ceiling.', groups: [{ ids: ['masterMode', 'targetLufs', 'targetTruePeak', 'maxGain', 'masterAutoTrim', 'peakGuard'] }] },
  { id: 'style', title: 'Mastering style', about: 'How the mastering assistant leans its decisions.', groups: [{ ids: ['mstStyle', 'mstIntensity'] }] },
  { id: 'clip', title: 'Soft clipper', about: 'Shaves the tallest peaks before the limiter.', power: 'clipOn', groups: [{ ids: ['clipAmount', 'clipSoft'] }] },
  { id: 'multiband', scope: { kind: 'spectrum', marks: [{ id: 'mbCrossLow' }, { id: 'mbCrossHigh' }] }, title: 'Three-band compressor', about: 'Lows, mids and highs compressed separately.', power: 'mbOn',
    groups: [{ label: 'Split', ids: ['mbCrossLow', 'mbCrossHigh'] },
             ...['Low', 'Mid', 'High'].map((name, b) => ({ label: name, ids: [`mbOn${b + 1}`, `mbThr${b + 1}`, `mbRatio${b + 1}`, `mbAtt${b + 1}`, `mbRel${b + 1}`, `mbGain${b + 1}`] }))] },
]

/** what each page still keeps only in the classic interface, said on the page itself */
export const CLASSIC_ONLY: Record<string, string> = {
  tone: '',
  tune: 'Still in the classic interface: the note graph (moving single notes by hand).',
  master: 'Still in the classic interface: the mix balance targets (the balance itself is on Overview).',
}
