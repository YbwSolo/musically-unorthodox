import { describe, expect, it } from 'vitest'
import { understand, type Catalogue } from './intents'

const catalogue: Catalogue = [
  { do: 'comp.set', title: 'Compressor', about: '', args: { on: { type: 'bool', now: 'Off' }, threshold: { type: 'number', min: -60, max: 0, unit: 'dB', now: '-18.0 dB' }, ratio: { type: 'number', min: 1, max: 20, now: '3.0:1' }, style: { type: 'choice', choices: ['Clean', 'Punch', 'Smooth', 'Glue', 'Vocal'], now: 'Clean' } } },
  { do: 'reverb.set', title: 'Reverb', about: '', args: { on: { type: 'bool', now: 'On' }, mix: { type: 'number', min: 0, max: 100, unit: '%', now: '20 %' }, type: { type: 'choice', choices: ['Room', 'Plate', 'Hall'], now: 'Plate' }, decay: { type: 'number', min: 0.2, max: 8, unit: 's', now: '1.2 s' } } },
  { do: 'echo.set', title: 'Echo', about: '', args: { on: { type: 'bool', now: 'On' }, mix: { type: 'number', min: 0, max: 100, now: '22 %' } } },
]
const plan = (text: string) => { const i = understand(text, catalogue); return i.kind === 'plan' ? i.commands[0] : i }

describe('what MU-01 understands from a typed request', () => {
  it('switches things on and off', () => {
    expect(plan('turn off the echo')).toEqual({ do: 'echo.set', on: false })
    expect(plan('no reverb please')).toEqual({ do: 'reverb.set', on: false })
    expect(plan('add some compression')).toEqual({ do: 'comp.set', on: true })
  })
  it('sets a named setting to a number, and switches the module on', () => {
    expect(plan('compressor ratio 4')).toEqual({ do: 'comp.set', ratio: 4, on: true })
    expect(plan('set the comp threshold to -24')).toEqual({ do: 'comp.set', threshold: -24, on: true })
    expect(plan('reverb mix at 35')).toEqual({ do: 'reverb.set', mix: 35, on: true })
  })
  it('passes a number on even when it is out of range: refusing it is the plugin’s job', () => {
    expect(plan('compressor ratio 900')).toEqual({ do: 'comp.set', ratio: 900, on: true })
  })
  it('turns more and less into a step from where the setting is now', () => {
    expect(plan('more reverb')).toEqual({ do: 'reverb.set', mix: 30, on: true })
    expect(plan('a bit less reverb')).toEqual({ do: 'reverb.set', mix: 15, on: true })
    expect(plan('a lot more echo')).toEqual({ do: 'echo.set', mix: 42, on: true })
    expect(plan('more compression')).toEqual({ do: 'comp.set', threshold: -21, on: true })
  })
  it('picks up a named choice', () => {
    expect(plan('give me a hall reverb')).toEqual({ do: 'reverb.set', type: 'Hall', on: true })
    expect(plan('vocal compressor')).toEqual({ do: 'comp.set', style: 'Vocal', on: true })
  })
  it('knows undo and redo', () => {
    expect(understand('undo', catalogue)).toEqual({ kind: 'undo' })
    expect(understand('Redo that', catalogue)).toEqual({ kind: 'redo' })
  })
  it('says so when it does not understand, and never guesses', () => {
    expect(understand('make it sound like a hit record', catalogue).kind).toBe('unknown')
    expect(understand('reverb', catalogue).kind).toBe('unknown')
    expect(understand('delete all my files', catalogue).kind).toBe('unknown')
  })
})
