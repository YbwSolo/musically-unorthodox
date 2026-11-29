import type { Face } from './brain'

// The robot's programmable face and chest display. Both are small canvases that the 3D scene uses as the light
// of a screen on the model, so the character is never stuck with one painted-on expression: any face can be
// drawn at any moment, and one face fades into the next.
const W = 384, H = 152
const YELLOW = '#FBF20D', RED = '#FF3B30'

export interface VisorInput {
  face: Face
  look: { x: number; y: number }
  energy: number
  pulse: number
  /** 0..1 while something with a known length is running (a listening pass), otherwise -1 */
  progress: number
  /** recent levels, oldest first, each 0..1 */
  levels: Float32Array
}

export class Visor {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private blink = 0            // 1 = fully shut
  private untilBlink = 2.5
  private clock = 0
  private shown: Face = 'confident'
  private previous: Face = 'confident'
  private mix = 1              // 0 = still the previous face, 1 = fully the shown one

  private dots: HTMLCanvasElement

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = W; this.canvas.height = H
    this.ctx = this.canvas.getContext('2d')!
    // MU-01's face is a grid of small lights, as on the original character. The grid is made once and every
    // face is seen through it.
    this.dots = document.createElement('canvas')
    this.dots.width = W; this.dots.height = H
    const d = this.dots.getContext('2d')!
    d.fillStyle = '#1c1c1c'; d.fillRect(0, 0, W, H)
    d.fillStyle = '#ffffff'
    const pitch = 6
    for (let y = pitch / 2, row = 0; y < H; y += pitch * 0.866, row++)
      for (let x = (row % 2 ? pitch : pitch / 2); x < W; x += pitch) { d.beginPath(); d.arc(x, y, pitch * 0.36, 0, Math.PI * 2); d.fill() }
  }

  draw(input: VisorInput, dt: number) {
    const g = this.ctx
    this.clock += dt
    this.untilBlink -= dt
    if (this.untilBlink <= 0) { this.blink = 1; this.untilBlink = 2.2 + 3.5 * Math.abs((Math.sin(this.clock * 12.9898) * 43758.5453) % 1) }
    this.blink = Math.max(0, this.blink - dt * 7)
    if (input.face !== this.shown) { this.previous = this.shown; this.shown = input.face; this.mix = 0 }
    this.mix = Math.min(1, this.mix + dt / 0.18)

    g.globalAlpha = 1
    g.fillStyle = '#000000'
    g.fillRect(0, 0, W, H)
    if (this.mix < 1) { g.globalAlpha = 1 - this.mix; this.face(this.previous, input) }
    g.globalAlpha = this.mix
    this.face(this.shown, input)
    g.globalAlpha = 1

    if (input.progress >= 0) {
      // a known amount of work: a bar along the bottom of the visor
      g.shadowBlur = 0
      g.fillStyle = 'rgba(251,242,13,0.22)'; g.fillRect(40, H - 16, W - 80, 6)
      g.fillStyle = YELLOW; g.fillRect(40, H - 16, (W - 80) * Math.min(1, input.progress), 6)
    }
    g.shadowBlur = 0
    // seen through the grid of lights
    g.globalCompositeOperation = 'multiply'
    g.drawImage(this.dots, 0, 0)
    g.globalCompositeOperation = 'source-over'
  }

  private face(face: Face, input: VisorInput) {
    const g = this.ctx
    const { look, energy, pulse } = input
    const colour = face === 'alert' || face === 'error' ? RED : YELLOW
    g.fillStyle = colour; g.strokeStyle = colour
    g.shadowColor = colour; g.shadowBlur = 18
    g.lineCap = 'round'; g.lineJoin = 'round'
    const shake = face === 'alert' ? Math.sin(this.clock * 60) * 3 : 0
    const cx = [W * 0.31 + look.x * 22 + shake, W * 0.69 + look.x * 22 + shake]
    const cy = H * 0.5 + look.y * 12
    const open = Math.max(0.08, 1 - this.blink)

    if (face === 'wave') {
      // no eyes: the recent level of the sound, drawn across the visor
      const n = input.levels.length, step = (W - 60) / n
      for (let i = 0; i < n; i++) { const h = 6 + input.levels[i] * (H - 50); g.fillRect(30 + i * step, H / 2 - h / 2, Math.max(2, step - 3), h) }
      return
    }

    for (let e = 0; e < 2; e++) {
      const x = cx[e], left = e === 0
      switch (face) {
        case 'groove': case 'happy': case 'excited': {
          // smiling eyes: an arch, bouncing with the beat or with joy
          const lift = face === 'groove' ? pulse * 7 : face === 'excited' ? 4 + 5 * Math.abs(Math.sin(this.clock * 9)) : 4
          const r = 30 + (face === 'groove' ? pulse * 5 : face === 'excited' ? 6 : 3)
          g.lineWidth = 15
          g.beginPath(); g.arc(x, cy + 14 - lift, r, Math.PI * 1.12, Math.PI * 1.88); g.stroke()
          break
        }
        case 'alert': case 'surprised': {
          g.lineWidth = 11
          g.beginPath(); g.arc(x, cy, face === 'surprised' ? 34 : 30, 0, Math.PI * 2); g.stroke()
          if (face === 'alert') { g.beginPath(); g.arc(x, cy, 8, 0, Math.PI * 2); g.fill() }
          break
        }
        case 'error': {
          g.lineWidth = 12
          g.beginPath(); g.moveTo(x - 24, cy - 24); g.lineTo(x + 24, cy + 24); g.moveTo(x + 24, cy - 24); g.lineTo(x - 24, cy + 24); g.stroke()
          break
        }
        case 'sleep': {
          g.lineWidth = 12
          g.beginPath(); g.moveTo(x - 30, cy + 10); g.quadraticCurveTo(x, cy + 24, x + 30, cy + 10); g.stroke()
          break
        }
        case 'think': {
          // one eye narrowed, the other looking up and away
          const h = left ? 20 : 54
          roundRect(g, x - 26 + (left ? 0 : 6), cy - h / 2 - (left ? 0 : 8), 52, h * open, 18); g.fill()
          break
        }
        case 'confused': {
          // eyes of two different sizes, one tilted
          if (left) { roundRect(g, x - 27, cy - 30 * open, 54, 60 * open, 22); g.fill() }
          else { g.lineWidth = 12; g.beginPath(); g.moveTo(x - 26, cy - 4); g.lineTo(x + 26, cy + 10); g.stroke() }
          break
        }
        case 'focused': {
          const h = 26 * open
          roundRect(g, x - 30, cy - h / 2, 60, h, 10); g.fill()
          break
        }
        case 'listening': {
          const h = 50 * open
          roundRect(g, x - 24, cy - h / 2, 48, h, 20); g.fill()
          // sound arriving from both sides, as strong as the sound is
          g.lineWidth = 6
          for (let k = 0; k < 3; k++) {
            g.globalAlpha *= energy > k * 0.25 ? 1 : 0.25
            const ex = left ? 34 - k * 12 : W - 34 + k * 12
            g.beginPath(); g.arc(ex, cy, 14 + k * 9, left ? Math.PI * 0.75 : -Math.PI * 0.25, left ? Math.PI * 1.25 : Math.PI * 0.25); g.stroke()
          }
          break
        }
        case 'processing': {
          // a ring that turns while work is being done
          g.lineWidth = 10
          const a = this.clock * 5 + (left ? 0 : Math.PI)
          g.beginPath(); g.arc(x, cy, 26, a, a + Math.PI * 1.3); g.stroke()
          break
        }
        case 'confident': {
          // MU-01's own look, as on the original character: angled eyes, high at the outside and sloping down
          // towards the middle, with a rounded underside
          const dir = left ? 1 : -1                      // which way the middle of the face is
          const h = (30 + energy * 6) * open
          g.beginPath()
          g.moveTo(x - dir * 34, cy - 20)                // outer corner, high
          g.lineTo(x + dir * 30, cy + 2)                 // inner corner, low
          g.quadraticCurveTo(x + dir * 26, cy + 2 + h * 0.9, x - dir * 4, cy + 4 + h)
          g.quadraticCurveTo(x - dir * 34, cy + h * 0.7, x - dir * 34, cy - 20)
          g.closePath(); g.fill()
          break
        }
        default: {
          // the everyday face: rounded eyes with a slightly lowered lid, which reads as confident
          const h = (58 + energy * 10) * open
          roundRect(g, x - 27, cy - h / 2, 54, h, Math.min(22, h / 2)); g.fill()
          g.save(); g.shadowBlur = 0; g.fillStyle = '#000000'
          g.beginPath(); g.moveTo(x - 34, cy - h / 2 - 2); g.lineTo(x + 34, cy - h / 2 - 2); g.lineTo(x + 34, cy - h / 2 + (left ? 12 : 4)); g.lineTo(x - 34, cy - h / 2 + (left ? 4 : 12)); g.closePath(); g.fill()
          g.restore()
        }
      }
    }
    if (face === 'think') {
      g.shadowBlur = 8
      const base = g.globalAlpha
      for (let i = 0; i < 3; i++) {
        g.globalAlpha = base * (Math.floor(this.clock * 3) % 3 === i ? 1 : 0.3)
        g.beginPath(); g.arc(W / 2 - 22 + i * 22, H - 26, 5, 0, Math.PI * 2); g.fill()
      }
      g.globalAlpha = base
    }
    if (face === 'confused') { g.shadowBlur = 8; g.font = '700 46px Inter, sans-serif'; g.textAlign = 'center'; g.fillText('?', W / 2, cy + 16) }
    if (face === 'sleep') { g.shadowBlur = 8; g.font = '700 30px Inter, sans-serif'; g.textAlign = 'center'; g.fillText('z', W * 0.86, 40 + 6 * Math.sin(this.clock * 2)) }
  }
}

export type ChestMode = 'wave' | 'progress' | 'ok' | 'warn' | 'off'

/** The display on the robot's chest: the real level of the sound as it goes by, a progress bar, or a status mark. */
export class ChestDisplay {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = 200; this.canvas.height = 160
    this.ctx = this.canvas.getContext('2d')!
  }
  draw(mode: ChestMode, levels: Float32Array, progress: number) {
    const g = this.ctx, w = 200, h = 160
    g.fillStyle = '#030303'; g.fillRect(0, 0, w, h)
    if (mode === 'off') return
    const colour = mode === 'warn' ? RED : YELLOW
    g.fillStyle = colour; g.strokeStyle = colour; g.shadowColor = colour; g.shadowBlur = 10; g.lineWidth = 10; g.lineCap = 'round'
    if (mode === 'wave') {
      const n = levels.length, step = (w - 24) / n
      for (let i = 0; i < n; i++) { const bar = 4 + levels[i] * (h - 24); g.fillRect(12 + i * step, h / 2 - bar / 2, Math.max(2, step - 2), bar) }
    } else if (mode === 'progress') {
      g.globalAlpha = 0.25; g.fillRect(20, h / 2 - 8, w - 40, 16); g.globalAlpha = 1
      g.fillRect(20, h / 2 - 8, (w - 40) * Math.max(0.02, Math.min(1, progress)), 16)
    } else if (mode === 'ok') {
      g.beginPath(); g.moveTo(w / 2 - 34, h / 2); g.lineTo(w / 2 - 8, h / 2 + 24); g.lineTo(w / 2 + 36, h / 2 - 24); g.stroke()
    } else {
      g.beginPath(); g.moveTo(w / 2, h / 2 - 30); g.lineTo(w / 2, h / 2 + 6); g.stroke()
      g.beginPath(); g.arc(w / 2, h / 2 + 30, 6, 0, Math.PI * 2); g.fill()
    }
    g.shadowBlur = 0
  }
}

/** The screen on MU-01's console: the spectrum of the sound after processing, and the level of each side. */
export class DeskScreen {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private bars = new Float32Array(24)
  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = 256; this.canvas.height = 144
    this.ctx = this.canvas.getContext('2d')!
  }
  /** spectrum: decibels at 96 points from 20 Hz to 20 kHz, or null. peaks: left and right in decibels. */
  draw(spectrum: number[] | null, peaks: number[], off: boolean) {
    const g = this.ctx, w = 256, h = 144
    g.fillStyle = '#020202'; g.fillRect(0, 0, w, h)
    if (off) return
    g.fillStyle = 'rgba(251,242,13,0.12)'
    for (let y = 18; y < h - 10; y += 22) g.fillRect(10, y, 196, 1)
    const n = this.bars.length
    for (let i = 0; i < n; i++) {
      let v = 0
      if (spectrum && spectrum.length) {
        const a = Math.floor((i / n) * spectrum.length), b = Math.max(a + 1, Math.floor(((i + 1) / n) * spectrum.length))
        let top = -120
        for (let k = a; k < b; k++) top = Math.max(top, spectrum[k])
        v = Math.max(0, Math.min(1, (top + 84) / 72))
      }
      this.bars[i] = v > this.bars[i] ? v : Math.max(v, this.bars[i] - 0.04)
      const bar = Math.max(2, this.bars[i] * (h - 28))
      g.fillStyle = YELLOW
      g.fillRect(12 + i * 8.1, h - 12 - bar, 6, bar)
    }
    for (let c = 0; c < 2; c++) {
      const level = Math.max(0, Math.min(1, ((peaks[c] ?? -90) + 48) / 48))
      for (let k = 0; k < 12; k++) {
        const lit = level * 12 > k + 0.5
        g.fillStyle = k >= 10 ? (lit ? RED : 'rgba(255,59,48,0.14)') : (lit ? YELLOW : 'rgba(251,242,13,0.12)')
        g.fillRect(216 + c * 16, h - 20 - k * 10, 12, 7)
      }
    }
  }
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.max(0, Math.min(r, w / 2, h / 2))
  g.beginPath()
  g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r)
  g.lineTo(x + w, y + h - r); g.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r)
  g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath()
}
