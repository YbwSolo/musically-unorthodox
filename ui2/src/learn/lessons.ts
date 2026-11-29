import type { BoothPicture, BoothSettings } from '../bridge/protocol'

// The lessons of the new Learn page. Each one runs in the practice booth: its own sound, its own tools, its own
// settings. A step can set a goal, and the goal is judged from what the booth's tool measurably did to the
// sound (the plugin runs the loop through it and reports), never from where a knob happens to point.
export interface Goal { check: (s: BoothSettings, p: BoothPicture, ring: number) => boolean; done: (s: BoothSettings, p: BoothPicture) => string }
export interface Step { title: string; say: string; goal?: Goal; set?: Partial<BoothSettings> }
export interface Lesson {
  id: string; title: string; blurb: string
  tool: 1 | 2 | 3
  example: 'drums' | 'voice' | 'noise' | 'clap'
  examples: ['drums' | 'voice' | 'noise' | 'clap', string][]
  start: Partial<BoothSettings>
  steps: Step[]
}

const near = (hz: number, target: number, octaves: number) => Math.abs(Math.log2(hz / target)) < octaves
export const RINGS = [430, 760, 1250, 2100, 3400, 5200]

export const LESSONS: Lesson[] = [
  {
    id: 'compression', title: 'Compression', blurb: 'Bring a hit that jumps out back in line with the rest: threshold, ratio, attack, release.',
    tool: 1, example: 'drums', examples: [['drums', 'Drum loop'], ['voice', 'Sung phrase']],
    start: { threshold: 0, ratio: 4, attack: 5, release: 120, makeup: 0 },
    steps: [
      { title: 'Hear the problem', say: 'Press Play. In the second bar one snare hit is far louder than the others, and the soft ghost note just after it is nearly lost. Closing that gap is what a compressor is for. On the picture, sound is the pale shape: taller is louder.' },
      { title: 'Threshold', say: 'The threshold is a line. Sound that goes above it is turned down; sound below it is left alone. Drag the yellow line down (or turn Threshold) until it catches the loud hit and leaves the ordinary ones mostly alone. The yellow shape hanging from the top is how much is being turned down.',
        goal: { check: (_s, p) => p.maxReduction >= 3 && p.maxReduction <= 12, done: (_s, p) => `The loud hit is being turned down by ${p.maxReduction.toFixed(1)} dB.` } },
      { title: 'Ratio', say: 'Ratio is how firmly it turns down. At 2:1, a hit that goes 10 dB over the line comes out 5 dB over. At 8:1 it comes out barely over at all. Raise it until the loud hit sits with the others.',
        goal: { check: (_s, p) => p.spreadAfter <= p.spreadBefore - 3 && p.maxReduction >= 3, done: (_s, p) => `The loudest hits stood ${p.spreadBefore.toFixed(0)} dB above the ordinary ones. Now it is ${p.spreadAfter.toFixed(0)} dB.` } },
      { title: 'Attack', say: 'Attack is how quickly it reacts. Fast, it grabs the very front of the hit. Slow, the front slips through before it clamps down, and the snare keeps its crack. Take Attack above 25 ms and listen to the snap come back; then try under 1 ms and hear it flatten.',
        goal: { check: (s, p) => s.attack >= 25 && p.maxReduction >= 3, done: (_s, p) => `With a slow attack the fronts of the hits get through: they now stand ${p.spreadAfter.toFixed(0)} dB above the rest.` } },
      { title: 'Release', say: 'Release is how quickly it lets go again. Too fast and you hear the level pumping after each hit; too slow and the next hit arrives while it is still holding down. Watch the yellow shape: aim for it to be back at the top just before the next hit.',
        goal: { check: (s, p) => s.release >= 60 && s.release <= 260 && p.maxReduction >= 3, done: (s) => `At ${Math.round(s.release)} ms it lets go between the hits.` } },
      { title: 'Make-up, then compare', say: 'Turning the loud parts down made everything quieter, and quieter always sounds worse to the ear. Add make-up gain until the loudness after matches the loudness before. Then flip between Before and After: that is the only fair way to judge a compressor.',
        goal: { check: (_s, p) => Math.abs(p.loudAfter - p.loudBefore) <= 1 && p.maxReduction >= 3, done: (_s, p) => `Matched: ${p.loudBefore.toFixed(1)} dB before, ${p.loudAfter.toFixed(1)} dB after. Now trust your ears.` } },
      { title: 'On your own track', say: 'Press Use my track and play your song for six seconds: the booth records it and loops it here. Everything you do in the booth stays in the booth. Your real compressor is on the Dynamics page, with the same controls and the same picture.' },
    ],
  },
  {
    id: 'eq', title: 'EQ', blurb: 'Find a ringing frequency by ear and cut it; then the difference between a surgical cut and a tonal lift.',
    tool: 2, example: 'noise', examples: [['noise', 'Hiss with a ring'], ['voice', 'Sung phrase'], ['drums', 'Drum loop']],
    start: { eqType: 2, eqFreq: 250, eqGain: 12, eqQ: 6, eqSolo: false },
    steps: [
      { title: 'Something is ringing', say: 'Press Play. This is plain hiss with one frequency ringing inside it, like a note someone is holding. On the picture, low sounds are on the left and high sounds on the right; the spike is the ring. Rooms, cheap microphones and some voices do this.' },
      { title: 'Sweep to find it', say: 'The way engineers find a ring: boost a narrow band a lot, then drag it slowly from left to right. When the ring leaps out, you are on it. Hear only the band lets you listen to just the slice the band covers.',
        goal: { check: (s, _p, ring) => near(s.eqFreq, ring, 0.2) && s.eqGain >= 6, done: (s) => `Found it: the ring is at about ${s.eqFreq >= 1000 ? (s.eqFreq / 1000).toFixed(1) + ' kHz' : Math.round(s.eqFreq) + ' Hz'}.` } },
      { title: 'Cut it', say: 'Now pull that same band down instead of up. Keep it narrow, so only the ring goes and the hiss either side stays.',
        goal: { check: (s, _p, ring) => near(s.eqFreq, ring, 0.2) && s.eqGain <= -8, done: (s) => `A ${Math.abs(s.eqGain).toFixed(0)} dB cut, and the spike is gone. That is a surgical cut: narrow, deep, fixing one fault.` } },
      { title: 'Surgical and tonal', say: 'The opposite kind of move is tonal: wide and gentle, changing the character of the whole sound. Open the band right up (Width under 1) and lift about 3 dB up around 8 kHz. That is "air". The real EQ has eight bands, so it can do both jobs at once.',
        goal: { check: (s) => s.eqQ <= 1 && s.eqGain >= 2 && s.eqGain <= 6 && s.eqFreq >= 5000, done: () => 'A wide, gentle lift: you can hear it across the whole top of the sound, not at one spot.' } },
      { title: 'On your own track', say: 'Press Use my track and play your vocal for six seconds. Sweep a narrow boost across it and listen for the places where it turns boxy, nasal or harsh. Those are the frequencies worth a small cut on the EQ page.' },
    ],
  },
  {
    id: 'reverb', title: 'Reverb', blurb: 'What makes a space sound small or huge: how long it rings, how soon it starts, how much of it you add.',
    tool: 3, example: 'clap', examples: [['clap', 'Claps'], ['voice', 'Sung phrase'], ['drums', 'Drum loop']],
    start: { rvType: 0, rvDecay: 1.2, rvMix: 0, rvPre: 0, rvSize: 1 },
    steps: [
      { title: 'A clap with no room', say: 'Press Play. These claps have no space around them at all: they stop the instant they end. Nothing in real life sounds like this, which is why a dry vocal feels stuck to the speaker.' },
      { title: 'Put it in a room', say: 'Reverb is the sound bouncing off walls and coming back, thousands of times, each bounce a little quieter. Turn Amount up until you can hear the room behind the clap.',
        goal: { check: (s) => s.rvMix >= 0.2, done: (_s, p) => `There is a room now. Measured on the reverb itself, the sound takes ${p.rt60.toFixed(1)} seconds to die away.` } },
      { title: 'A small room', say: 'In a small room the walls are close, so the bounces come quickly and die quickly. Bring Decay down until the measured time is under 0.7 seconds. This is the sound of a vocal booth or a bedroom.',
        goal: { check: (s, p) => s.rvMix >= 0.1 && p.rt60 > 0 && p.rt60 <= 0.7, done: (_s, p) => `${p.rt60.toFixed(2)} seconds: short and close.` } },
      { title: 'A hall', say: 'Now the opposite. Choose Hall and raise Decay until the sound takes over 1.8 seconds to fade. Notice how the second clap arrives while the first is still ringing: long reverbs blur fast music, which is why tempo matters.',
        goal: { check: (s, p) => s.rvMix >= 0.1 && p.rt60 >= 1.8, done: (_s, p) => `${p.rt60.toFixed(1)} seconds: a big space.` } },
      { title: 'Pre-delay', say: 'Pre-delay is a gap between the sound and the start of its reverb. With none, the reverb sits on top of the clap and smears it. With 40 ms or more, you hear the clap cleanly first and the room after it. On a vocal, this is what keeps the words clear.',
        goal: { check: (s) => s.rvPre >= 40 && s.rvMix >= 0.1, done: (s) => `${Math.round(s.rvPre)} ms of gap: the clap is clear and the room follows.` } },
      { title: 'On your own track', say: 'Press Use my track and play your vocal for six seconds, then try the spaces on it. The real reverb is on the FX page; its Fit to this track button chooses a length from the tempo of your song.' },
    ],
  },
]
