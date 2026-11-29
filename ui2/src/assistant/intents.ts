import type { CommandAnswer, CommandRequest } from '../bridge/protocol'

// The first, plain way MU-01 understands a typed request: a small set of patterns that turn everyday wording
// into commands from the plugin's catalogue. It runs anywhere, with no language model. It never changes a
// setting itself: it produces a request, and the plugin's command system checks every name and every value
// before anything can happen. What it does not understand it says so, with what it can do instead.
// (A local language model will sit beside this later and produce the same kind of request.)

export type Catalogue = NonNullable<CommandAnswer['commands']>
export type Intent =
  | { kind: 'plan'; commands: CommandRequest[] }
  | { kind: 'undo' } | { kind: 'redo' }
  | { kind: 'unknown'; say: string }

const MODULES: { words: RegExp; cmd: string; main?: string; step?: number }[] = [
  { words: /\b(compress(or|ion)?|comp)\b/, cmd: 'comp.set', main: 'threshold', step: -3 },     // "more compression" = a lower threshold
  { words: /\b(reverb|verb|space)\b/, cmd: 'reverb.set', main: 'mix' },
  { words: /\b(echo(es)?|delay)\b/, cmd: 'echo.set', main: 'mix' },
  { words: /\b(saturat(ion|or|e)|drive|grit|distortion|warmth)\b/, cmd: 'sat.set', main: 'drive' },
  { words: /\b(de-?ess(er|ing)?)\b/, cmd: 'deess.set', main: 'range' },
  { words: /\b(auto-?tune|tun(e|ing)|pitch correction)\b/, cmd: 'tune.set', main: 'amount' },
  { words: /\b(doubl(er|es?|ing))\b/, cmd: 'doubler.set', main: 'mix' },
  { words: /\b(gate)\b/, cmd: 'gate.set' },
  { words: /\b(eq|equali[sz]er)\b/, cmd: 'eq.set' },
  { words: /\b(output|volume|level)\b/, cmd: 'output.set', main: 'gain' },
]
const ALIASES: Record<string, string> = { wet: 'mix', amount: 'mix', blend: 'mix', 'pre-delay': 'predelay', time: 'decay', frequency: 'freq', gain: 'gain', 'low cut': 'lowCut' }
const OFF = /\b(off|disable|remove|without|no|kill|lose|take (off|out|away))\b/
const ON = /\b(on|enable|add|use|give me|put|some)\b/
const MORE = /\b(more|increase|raise|boost|turn up|louder|bigger|heavier|harder)\b/
const LESS = /\b(less|decrease|reduce|lower|turn down|quieter|smaller|lighter|softer|back off)\b/
const NUMBER = /(-?\d+(?:\.\d+)?)/

const nowOf = (text?: string) => { const m = text ? /-?\d+(\.\d+)?/.exec(text) : null; return m ? parseFloat(m[0]) : NaN }

export function understand(text: string, catalogue: Catalogue): Intent {
  const t = ' ' + text.toLowerCase().replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim() + ' '
  if (/^ (undo|go back|take that back|put it back)\b/.test(t)) return { kind: 'undo' }
  if (/^ redo\b/.test(t)) return { kind: 'redo' }

  const mod = MODULES.find((m) => m.words.test(t))
  const cmd = mod && catalogue.find((c) => c.do === mod.cmd)
  if (!mod || !cmd) {
    const can = catalogue.map((c) => c.title.toLowerCase()).slice(0, 8).join(', ')
    return { kind: 'unknown', say: `I did not catch which part of the chain you mean. I can change: ${can}. Try "more reverb", "compressor ratio 4" or "turn off the echo".` }
  }
  const req: CommandRequest = { do: cmd.do }
  const args = cmd.args

  // a named choice anywhere in the request: "plate reverb", "vocal compressor"
  for (const [name, a] of Object.entries(args))
    if (a.type === 'choice') for (const choice of a.choices ?? []) if (new RegExp(`\\b${choice.toLowerCase().replace(/[^a-z0-9 ]/g, '')}\\b`).test(t)) req[name] = choice

  // a named setting with a number: "ratio 4", "set the threshold to -24", "mix at 20"
  for (const name of Object.keys(args)) {
    const spoken = [name.toLowerCase(), ...Object.entries(ALIASES).filter(([, v]) => v === name).map(([k]) => k)]
    for (const word of spoken) {
      const m = new RegExp(`\\b${word}\\b(?: (?:to|at|of|=))? ${NUMBER.source}`).exec(t)
      if (m && args[name].type !== 'bool' && args[name].type !== 'choice') req[name] = parseFloat(m[1])
    }
  }
  const named = Object.keys(req).length > 1

  if (!named && OFF.test(t) && args.on) return { kind: 'plan', commands: [{ ...req, on: false }] }

  // more or less of the module's main setting, by a tenth of its range ("a bit" half that, "a lot" double)
  const main = mod.main && args[mod.main]
  if (!named && main && (MORE.test(t) || LESS.test(t)) && main.min !== undefined && main.max !== undefined) {
    const size = /\b(a bit|a little|slightly|touch)\b/.test(t) ? 0.5 : /\b(a lot|much|way|loads)\b/.test(t) ? 2 : 1
    const span = main.max - main.min
    const step = (mod.step ?? span * 0.1) * size * (LESS.test(t) && !MORE.test(t) ? -1 : 1)
    const now = nowOf(main.now)
    if (!Number.isNaN(now)) {
      req[mod.main!] = Math.round(Math.min(main.max, Math.max(main.min, now + step)) * 10) / 10
      if (args.on) req.on = true
      return { kind: 'plan', commands: [req] }
    }
  }
  if (named) { if (args.on && !OFF.test(t)) req.on = true; return { kind: 'plan', commands: [req] } }
  if (ON.test(t) && args.on) return { kind: 'plan', commands: [{ ...req, on: true }] }

  const settings = Object.keys(args).filter((k) => k !== 'on').slice(0, 6).join(', ')
  return { kind: 'unknown', say: `I know you mean the ${cmd.title.toLowerCase()}, but not what to do with it. Say "on", "off", "more", "less", or a setting and a number${settings ? ` (${settings})` : ''}.` }
}
