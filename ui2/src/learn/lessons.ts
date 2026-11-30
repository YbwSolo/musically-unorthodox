import type { BoothPicture, BoothSettings } from '../bridge/protocol'

// The lessons of the new Learn page. Each one runs in the practice booth: its own sound, its own tools, its own
// settings. A step can set a goal, and the goal is judged from what the booth's tool measurably did to the
// sound (the plugin runs the loop through it and reports), never from where a knob happens to point.
export interface Goal { check: (s: BoothSettings, p: BoothPicture, ring: number) => boolean; done: (s: BoothSettings, p: BoothPicture) => string }
export interface Step { title: string; say: string; goal?: Goal; set?: Partial<BoothSettings> }
export interface Lesson {
  id: string; title: string; blurb: string
  /** the course it belongs to, as shown in the list */
  course: string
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
    course: 'The three tools',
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
    course: 'The three tools',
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
    course: 'The three tools',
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
  {
    course: 'Mixing a vocal',
    id: 'vocal-clean', title: 'Cleaning up a vocal', blurb: 'The two EQ moves nearly every vocal gets first: a low cut, and a small cut where it sounds muddy.',
    tool: 2, example: 'voice', examples: [['voice', 'Sung phrase'], ['noise', 'Hiss with a ring']],
    start: { eqType: 0, eqFreq: 30, eqGain: 0, eqQ: 0.7, eqSolo: false },
    steps: [
      { title: 'What you cannot hear still costs you', say: 'Press Play. Under every recorded voice there is rumble: the desk being touched, traffic, the microphone stand. You barely hear it, but a compressor reacts to it and a loud master has to make room for it. The band is set to a low cut: everything left of it is removed.' },
      { title: 'The low cut', say: 'Turn Frequency up slowly and watch the picture: the far left drops away. Stop between 70 and 130 Hz. On most voices nothing you want lives below there.',
        goal: { check: (s) => s.eqType === 0 && s.eqFreq >= 70 && s.eqFreq <= 130, done: (s) => `Cut below ${Math.round(s.eqFreq)} Hz. The voice sounds the same; the mix has more room.` } },
      { title: 'Go too far on purpose', say: 'Now keep going, past 250 Hz, and listen to what happens to the voice. It turns thin and small, like a phone. That missing part is the body of the voice. Knowing what too far sounds like is how you learn where to stop.',
        goal: { check: (s) => s.eqType === 0 && s.eqFreq >= 250, done: (s) => `At ${Math.round(s.eqFreq)} Hz the body of the voice is gone. That is too far.` } },
      { title: 'Back to where it belongs', say: 'Bring it back down until the voice is full again but the rumble stays out: 70 to 130 Hz.',
        goal: { check: (s) => s.eqType === 0 && s.eqFreq >= 70 && s.eqFreq <= 130, done: (s) => `${Math.round(s.eqFreq)} Hz. That is the first move on almost every vocal.` } },
      { title: 'Mud', say: 'The band is now a bell, boosted so you can hunt with it. Sweep it slowly between 180 and 450 Hz. Where the voice turns cloudy and thick, as if under a blanket, you have found the mud. Then pull the gain down to a small cut, 2 to 6 dB, and keep the band wide.',
        set: { eqType: 2, eqFreq: 150, eqGain: 9, eqQ: 1.6 },
        goal: { check: (s) => s.eqType === 2 && s.eqFreq >= 180 && s.eqFreq <= 450 && s.eqGain <= -2 && s.eqGain >= -6 && s.eqQ <= 2.5, done: (s) => `A ${Math.abs(s.eqGain).toFixed(0)} dB cut at ${Math.round(s.eqFreq)} Hz. Small and wide: the voice is clearer and still sounds like itself.` } },
      { title: 'On your own track', say: 'Press Use my track and play your vocal for six seconds, then do both moves on it. On the real thing you can also just tell MU-01 "less mud" or "it sounds boomy" and he makes the move for you to hear.' },
    ],
  },
  {
    course: 'Mixing a vocal',
    id: 'vocal-control', title: 'Keeping a vocal steady', blurb: 'Compression on a voice: enough that every word is heard, not so much that it sounds squashed.',
    tool: 1, example: 'voice', examples: [['voice', 'Sung phrase'], ['drums', 'Drum loop']],
    start: { threshold: 0, ratio: 3, attack: 10, release: 120, makeup: 0 },
    steps: [
      { title: 'A voice is never one level', say: 'Press Play. Some words leap out and others fall away. Over a beat, the quiet words vanish and the loud ones poke out. A compressor evens that out so the voice can sit at one place in the mix.' },
      { title: 'Gentle first', say: 'Keep the ratio at 4:1 or lower and bring the threshold down until the loud words are turned down by 3 to 7 dB. Watch the yellow shape: it should move on the loud words and rest on the quiet ones.',
        goal: { check: (s, p) => s.ratio <= 4 && p.maxReduction >= 3 && p.maxReduction <= 7, done: (_s, p) => `${p.maxReduction.toFixed(1)} dB on the loudest words. This is where most vocals sit.` } },
      { title: 'Go too far on purpose', say: 'Now push it: lower the threshold or raise the ratio until it is turning down by 12 dB or more. Listen to the breaths get as loud as the words and the voice lose its life. That is the sound of an over-compressed vocal.',
        goal: { check: (_s, p) => p.maxReduction >= 12, done: (_s, p) => `${p.maxReduction.toFixed(0)} dB. Flat, breathy and tiring to listen to. Remember this sound.` } },
      { title: 'Back, and let the words start', say: 'Come back to 3 to 8 dB. Then set Attack to 8 ms or slower: the very start of each word, the consonant, gets through before the compressor closes, and the words stay clear.',
        goal: { check: (s, p) => s.attack >= 8 && p.maxReduction >= 3 && p.maxReduction <= 8, done: (s, p) => `${p.maxReduction.toFixed(1)} dB with a ${Math.round(s.attack)} ms attack: even, and the words still cut.` } },
      { title: 'Match the level before you judge', say: 'Add make-up gain until After is as loud as Before. Then flip between them. If the only difference you liked was that it was louder, it was not better.',
        goal: { check: (_s, p) => Math.abs(p.loudAfter - p.loudBefore) <= 1 && p.maxReduction >= 3, done: (_s, p) => `Matched at ${p.loudAfter.toFixed(1)} dB. Now the comparison is fair.` } },
      { title: 'On your own track', say: 'Press Use my track and try it on your vocal. On the real compressor (Dynamics page) the Auto button sets it from your track, or tell MU-01 "set the compressor for me", "more compression" or "too much".' },
    ],
  },
  {
    course: 'Mixing a vocal',
    id: 'vocal-shine', title: 'Presence and air', blurb: 'The lift that makes a vocal cut through a beat, and how to tell when it has turned harsh.',
    tool: 2, example: 'voice', examples: [['voice', 'Sung phrase'], ['drums', 'Drum loop']],
    start: { eqType: 2, eqFreq: 1000, eqGain: 0, eqQ: 0.9, eqSolo: false },
    steps: [
      { title: 'Where the words live', say: 'Press Play. The part of a voice that makes words understandable sits between about 3 and 5 kHz. A finished vocal usually has a lift there. On a record measured for this plugin, the engineer had added more than 5 dB.' },
      { title: 'Presence', say: 'Move the band to between 3 and 5 kHz, keep it wide (Width at 1.2 or less) and lift it 2 to 5 dB. The voice steps forward without getting louder overall.',
        goal: { check: (s) => s.eqType === 2 && s.eqFreq >= 3000 && s.eqFreq <= 5000 && s.eqGain >= 2 && s.eqGain <= 5 && s.eqQ <= 1.2, done: (s) => `+${s.eqGain.toFixed(0)} dB at ${(s.eqFreq / 1000).toFixed(1)} kHz. That is presence.` } },
      { title: 'Go too far on purpose', say: 'Now take it to 10 dB or more. The voice becomes hard and tiring, and every "s" and "t" stabs. When a mix hurts at volume, this region is usually why.',
        goal: { check: (s) => s.eqType === 2 && s.eqFreq >= 2500 && s.eqFreq <= 6000 && s.eqGain >= 10, done: () => 'Harsh. The fix for a harsh vocal is a cut right here, not less volume.' } },
      { title: 'Air', say: 'The band is now a high shelf: it lifts everything above its frequency. Set it at 8 kHz or higher and lift 2 to 5 dB. That is "air": the breath and shine at the very top.',
        set: { eqType: 3, eqFreq: 6000, eqGain: 0, eqQ: 0.7 },
        goal: { check: (s) => s.eqType === 3 && s.eqFreq >= 8000 && s.eqGain >= 2 && s.eqGain <= 5, done: (s) => `+${s.eqGain.toFixed(0)} dB above ${(s.eqFreq / 1000).toFixed(0)} kHz. Open, not sharp.` } },
      { title: 'On your own track', say: 'Press Use my track and try both on your vocal. The real EQ has eight bands so presence and air can both be in. Or tell MU-01 "more presence", "more air", or "it is too harsh", and compare with Keep and Put back.' },
    ],
  },
  {
    course: 'Mixing a vocal',
    id: 'vocal-space', title: 'Reverb that does not drown the voice', blurb: 'Less than you think, shorter than you think, and a gap before it starts.',
    tool: 3, example: 'voice', examples: [['voice', 'Sung phrase'], ['clap', 'Claps']],
    start: { rvType: 1, rvDecay: 3.2, rvMix: 0.5, rvPre: 0, rvSize: 1 },
    steps: [
      { title: 'Drowned', say: 'Press Play. This is the most common beginner vocal: half reverb, three seconds long. It sounds impressive alone and disappears the moment a beat plays, because the words are smeared into each other.' },
      { title: 'Less than you think', say: 'Bring Amount down to between 8 and 22 percent. Alone it will sound almost dry. In a mix, that is what a professional vocal reverb sounds like: you notice it when it is switched off, not when it is on.',
        goal: { check: (s) => s.rvMix >= 0.08 && s.rvMix <= 0.22, done: (s) => `${Math.round(s.rvMix * 100)} percent. The words are back.` } },
      { title: 'Shorter than you think', say: 'Bring Decay down until the measured time is 1.2 seconds or less. A long tail is still ringing when the next line starts. Faster songs need shorter reverbs.',
        goal: { check: (s, p) => s.rvMix >= 0.05 && p.rt60 > 0 && p.rt60 <= 1.2, done: (_s, p) => `${p.rt60.toFixed(1)} seconds: gone before the next line.` } },
      { title: 'A gap before it starts', say: 'Set Pre-delay between 30 and 90 ms. The word arrives clean, and the room follows a moment later. The voice stays at the front and still has a space behind it.',
        goal: { check: (s) => s.rvPre >= 30 && s.rvPre <= 90 && s.rvMix >= 0.05, done: (s) => `${Math.round(s.rvPre)} ms. Clear words, with a room behind them.` } },
      { title: 'On your own track', say: 'Press Use my track and set a reverb for your vocal. On the real reverb (FX page) Fit to this track picks a length from your song\'s tempo, or tell MU-01 "fit the reverb to the song", "less reverb" or "drier".' },
    ],
  },
]
