import type { Face } from './brain'

// The robot's face: two eyes drawn on a small canvas that the 3D scene uses as the light of its visor.
const W = 384, H = 152
const YELLOW = '#FBF20D', RED = '#FF3B30'

export class Visor {
  readonly canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private blink = 0            // 1 = fully shut
  private untilBlink = 2.5
  private clock = 0

  constructor() {
    this.canvas = document.createElement('canvas')
    this.canvas.width = W; this.canvas.height = H
    this.ctx = this.canvas.getContext('2d')!
  }

  draw(face: Face, look: { x: number; y: number }, energy: number, pulse: number, dt: number) {
    const g = this.ctx
    this.clock += dt
    this.untilBlink -= dt
    if (this.untilBlink <= 0) { this.blink = 1; this.untilBlink = 2.2 + 3.5 * Math.abs(Math.sin(this.clock * 12.9898) * 43758.5453 % 1) }
    this.blink = Math.max(0, this.blink - dt * 7)

    g.fillStyle = '#020202'
    g.fillRect(0, 0, W, H)
    const colour = face === 'alert' ? RED : YELLOW
    g.fillStyle = colour; g.strokeStyle = colour
    g.shadowColor = colour; g.shadowBlur = 18
    g.lineCap = 'round'; g.lineJoin = 'round'

    const shake = face === 'alert' ? Math.sin(this.clock * 60) * 3 : 0
    const cx = [W * 0.31 + look.x * 22 + shake, W * 0.69 + look.x * 22 + shake]
    const cy = H * 0.5 + look.y * 12
    const open = 1 - this.blink

    for (let e = 0; e < 2; e++) {
      const x = cx[e]
      switch (face) {
        case 'groove':
        case 'happy': {
          // smiling eyes: an arch, bouncing with the beat
          const lift = face === 'groove' ? pulse * 7 : 4
          const r = 30 + (face === 'groove' ? pulse * 5 : 3)
          g.lineWidth = 15
          g.beginPath(); g.arc(x, cy + 14 - lift, r, Math.PI * 1.12, Math.PI * 1.88); g.stroke()
          break
        }
        case 'alert': {
          g.lineWidth = 11
          g.beginPath(); g.arc(x, cy, 30, 0, Math.PI * 2); g.stroke()
          g.beginPath(); g.arc(x, cy, 8, 0, Math.PI * 2); g.fill()
          break
        }
        case 'sleep': {
          g.lineWidth = 12
          g.beginPath(); g.moveTo(x - 30, cy + 10); g.quadraticCurveTo(x, cy + 24, x + 30, cy + 10); g.stroke()
          break
        }
        case 'think': {
          // one eye narrowed, the other looking up and away
          const h = e === 0 ? 20 : 54
          roundRect(g, x - 26 + (e === 1 ? 6 : 0), cy - h / 2 - (e === 1 ? 8 : 0), 52, h * Math.max(0.1, open), 18); g.fill()
          break
        }
        default: {
          const h = (58 + energy * 10) * Math.max(0.08, open)
          roundRect(g, x - 27, cy - h / 2, 54, h, Math.min(22, h / 2)); g.fill()
        }
      }
    }
    if (face === 'think') {
      // three dots that take turns, the way a person drums their fingers
      g.shadowBlur = 8
      for (let i = 0; i < 3; i++) {
        const on = Math.floor(this.clock * 3) % 3 === i
        g.globalAlpha = on ? 1 : 0.3
        g.beginPath(); g.arc(W / 2 - 22 + i * 22, H - 22, 5, 0, Math.PI * 2); g.fill()
      }
      g.globalAlpha = 1
    }
    g.shadowBlur = 0
    // the fine lines of a display, so the face reads as a screen and not a sticker
    g.fillStyle = 'rgba(0,0,0,0.28)'
    for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1)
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
