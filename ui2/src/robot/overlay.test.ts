import { Euler, Object3D, Quaternion } from 'three'
import { describe, expect, it } from 'vitest'
import { Overlay } from './overlay'

describe('a turn on top of an animated bone', () => {
  const turn = new Quaternion().setFromEuler(new Euler(0, 0.5, 0))
  const pose = new Quaternion().setFromEuler(new Euler(0.2, 0, 0.1))
  const expected = pose.clone().multiply(turn)

  it('stays the same when the animation skips frames (dancing in time, looking to one side)', () => {
    const head = new Object3D(), overlay = new Overlay()
    const angles: number[] = []
    for (let frame = 0; frame < 12; frame++) {
      if (frame % 2 === 0) head.quaternion.copy(pose)           // the mixer writes the same pose, but only every other frame
      overlay.apply(head, turn)
      angles.push(head.quaternion.angleTo(expected))
    }
    expect(Math.max(...angles)).toBeLessThan(1e-6)
  })
  it('compounds without it: this is the shake that was reported', () => {
    const head = new Object3D()
    const angles: number[] = []
    for (let frame = 0; frame < 6; frame++) {
      if (frame % 2 === 0) head.quaternion.copy(pose)
      head.quaternion.multiply(turn)
      angles.push(head.quaternion.angleTo(expected))
    }
    expect(Math.max(...angles)).toBeGreaterThan(0.4)
  })
  it('follows the animation when it does move, and the turn when that changes', () => {
    const head = new Object3D(), overlay = new Overlay()
    head.quaternion.copy(pose); overlay.apply(head, turn)
    const next = new Quaternion().setFromEuler(new Euler(-0.3, 0.1, 0))
    head.quaternion.copy(next); overlay.apply(head, turn)
    expect(head.quaternion.angleTo(next.clone().multiply(turn))).toBeLessThan(1e-6)
    const other = new Quaternion().setFromEuler(new Euler(0, -0.4, 0))
    overlay.apply(head, other)
    expect(head.quaternion.angleTo(next.clone().multiply(other))).toBeLessThan(1e-6)
  })
})
