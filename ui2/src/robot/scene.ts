import { Overlay } from './overlay'
import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import type { Frame } from '../bridge/protocol'
import { grooveTime, type BaseClip, type BotOutput, type OneShot } from './brain'
import { ChestDisplay, DeskScreen, Visor } from './visor'

// The robot's room and the robot in it, drawn in real time with WebGL.
//
// The model is MU-01: a rigged GLB with a skinned mesh, a skeleton and named animation clips, made from the
// studio's own character by the pipeline in tools/character. Everything here works from the names listed in
// ui2/README.md. Clips are blended by the animation mixer; on top of them the head is turned towards the
// pointer, the face and chest screens are drawn live, and the parts that light up follow the sound.

const YELLOW = 0xfbf20d
const ONE_SHOTS: OneShot[] = ['Wave', 'Flinch', 'Cheer', 'IdleStretch']
/** how tall the character stands in the room, whatever size it was modelled at */
const HEIGHT = 1.6

/** What the console shows, all of it real: twelve fader positions 0..1 (the eight EQ bands' gains, then compressor
    threshold, ratio, drive and output), and the spectrum after processing. */
export interface DeskData { faders: number[]; spectrum: number[] | null }

export interface SceneInfo { renderer: string; calls: number; triangles: number; clips: string[]; joints: number }

export class RobotScene {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(30, 1, 0.1, 30)
  private mixer: THREE.AnimationMixer | null = null
  private actions = new Map<string, THREE.AnimationAction>()
  private base: BaseClip | null = null
  private shot: THREE.AnimationAction | null = null
  private head: THREE.Object3D | null = null
  private chest: THREE.Object3D | null = null
  private antenna: THREE.Object3D | null = null
  private model: THREE.Object3D | null = null
  private glow: THREE.MeshStandardMaterial[] = []
  private glowHead: THREE.MeshStandardMaterial[] = []
  private glowBody: THREE.MeshStandardMaterial[] = []
  private glowLegs: THREE.MeshStandardMaterial[] = []
  private fit = 1
  private faders: { node: THREE.Object3D; z0: number; travel: number; at: number }[] = []
  private deskScreen = new DeskScreen()
  private deskTexture: THREE.CanvasTexture
  private stage = new THREE.Group()
  private visor = new Visor()
  private visorTexture: THREE.CanvasTexture
  private chestPanel = new ChestDisplay()
  private chestTexture: THREE.CanvasTexture
  private levels = new Float32Array(40)
  private sinceLevel = 0
  private ring: THREE.MeshStandardMaterial
  private meterLeds: THREE.MeshStandardMaterial[] = []
  private key: THREE.DirectionalLight
  private rim: THREE.PointLight
  private env: THREE.Texture
  private clipNames: string[] = []
  private joints = 0
  private lookQ = new THREE.Quaternion()
  private euler = new THREE.Euler()
  private meterLevel = 0

  /** gfx: 3 high, 2 standard, 1 low, 0 performance. Each changes what is actually drawn:
      high      full resolution (up to 2x), smooth edges, 2048 shadows
      standard  up to 1.5x resolution, smooth edges, 1024 shadows
      low       1x resolution, no edge smoothing, no shadows, no rim light
      performance  as low, and the character holds a still pose: only its face, lights and head move */
  constructor(canvas: HTMLCanvasElement, private gfx: number) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: gfx >= 2, alpha: false, powerPreference: 'default' })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    // a tone curve that keeps strong colours strong: the yellow has to stay MU yellow under bright light
    this.renderer.toneMapping = THREE.NeutralToneMapping
    this.renderer.toneMappingExposure = 0.95
    this.renderer.shadowMap.enabled = gfx >= 2

    this.scene.background = new THREE.Color(0x060607)
    this.scene.fog = new THREE.Fog(0x060607, 4.2, 8)
    // reflections come from a small generated studio, so metal and gloss have something to reflect and no
    // picture file has to be shipped
    const pmrem = new THREE.PMREMGenerator(this.renderer)
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    pmrem.dispose()
    this.scene.environment = this.env
    this.scene.environmentIntensity = 0.62

    this.camera.position.set(0, 1.52, 3.72)
    this.camera.lookAt(0, 0.8, 0)

    this.key = new THREE.DirectionalLight(0xfff6e8, 1.9)
    this.key.position.set(1.8, 3.4, 2.6)
    if (gfx >= 2) {
      this.key.castShadow = true
      this.key.shadow.mapSize.set(gfx >= 3 ? 2048 : 1024, gfx >= 3 ? 2048 : 1024)
      const c = this.key.shadow.camera
      c.left = -1.4; c.right = 1.4; c.top = 2; c.bottom = -0.4; c.near = 0.5; c.far = 9
      this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.02; this.key.shadow.radius = 3
    }
    this.scene.add(this.key, new THREE.HemisphereLight(0xb8c4ff, 0x15130a, 0.22))
    if (gfx >= 2) {
      // a cool fill from the other side so the shadow side of the hoodie and the chrome hands keep their shape,
      // and a light from behind that draws his outline off the dark wall
      const fill = new THREE.DirectionalLight(0xbcd0ff, 0.55); fill.position.set(-2.4, 1.6, 2.2)
      const back = new THREE.DirectionalLight(0xfff3c4, 1.25); back.position.set(0.6, 2.6, -2.4)
      this.scene.add(fill, back)
    }
    this.rim = new THREE.PointLight(YELLOW, 6, 6, 1.6)
    this.rim.position.set(-1.3, 1.5, -0.7)
    if (gfx >= 1) this.scene.add(this.rim)

    this.ring = new THREE.MeshStandardMaterial({ color: 0x0a0a0a, emissive: YELLOW, emissiveIntensity: 0.6, roughness: 0.4 })
    this.buildRoom()

    this.visorTexture = new THREE.CanvasTexture(this.visor.canvas)
    this.visorTexture.colorSpace = THREE.SRGBColorSpace
    this.visorTexture.flipY = false
    this.chestTexture = new THREE.CanvasTexture(this.chestPanel.canvas)
    this.chestTexture.colorSpace = THREE.SRGBColorSpace
    this.chestTexture.flipY = false
    this.deskTexture = new THREE.CanvasTexture(this.deskScreen.canvas)
    this.deskTexture.colorSpace = THREE.SRGBColorSpace
    this.deskTexture.flipY = false
    this.scene.add(this.stage)
  }

  /** The robot's room: a platform, a back wall with a working level meter, rails and a cable. */
  private buildRoom() {
    const dark = new THREE.MeshStandardMaterial({ color: 0x0a0a0b, metalness: 0.45, roughness: 0.68 })
    const floor = new THREE.Mesh(new THREE.CircleGeometry(2.6, 64), dark)
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.05, 64), new THREE.MeshStandardMaterial({ color: 0x111112, metalness: 0.8, roughness: 0.38 }))
    plinth.position.y = 0.0; plinth.receiveShadow = true
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.012, 8, 96), this.ring)
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.03
    this.scene.add(floor, plinth, ring)

    const wall = new THREE.Mesh(new THREE.PlaneGeometry(6, 3.2), new THREE.MeshStandardMaterial({ color: 0x080809, metalness: 0.3, roughness: 0.8 }))
    wall.position.set(0, 1.5, -1.25); wall.receiveShadow = true
    this.scene.add(wall)
    // slats across the wall, like the vents of a rack unit
    const slat = new THREE.BoxGeometry(2.6, 0.035, 0.05)
    for (let i = 0; i < 9; i++) {
      const s = new THREE.Mesh(slat, dark)
      s.position.set(0, 0.35 + i * 0.2, -1.2)
      this.scene.add(s)
    }
    // a column of lights on the wall that shows the real level of the track
    const led = new THREE.BoxGeometry(0.09, 0.045, 0.02)
    for (let i = 0; i < 12; i++) {
      const m = new THREE.MeshStandardMaterial({ color: 0x050505, emissive: i >= 10 ? 0xff3b30 : YELLOW, emissiveIntensity: 0.04, roughness: 0.5 })
      const l = new THREE.Mesh(led, m)
      l.position.set(1.02, 0.42 + i * 0.085, -1.16)
      this.meterLeds.push(m); this.scene.add(l)
    }
    const rail = new THREE.BoxGeometry(0.06, 2.2, 0.06)
    for (const x of [-1.28, 1.28]) {
      const r = new THREE.Mesh(rail, new THREE.MeshStandardMaterial({ color: 0x1a1a1b, metalness: 1, roughness: 0.25 }))
      r.position.set(x, 1.1, -1.12); this.scene.add(r)
    }
    const path = new THREE.CatmullRomCurve3([new THREE.Vector3(-1.05, 1.55, -1.18), new THREE.Vector3(-1.0, 0.9, -1.0), new THREE.Vector3(-0.92, 0.12, -0.75), new THREE.Vector3(-0.55, 0.035, -0.5)])
    const cable = new THREE.Mesh(new THREE.TubeGeometry(path, 40, 0.011, 8), new THREE.MeshStandardMaterial({ color: 0xb8b00a, roughness: 0.7, metalness: 0.0 }))
    cable.castShadow = true
    this.scene.add(cable)
  }

  async load(url: string, deskUrl?: string): Promise<void> {
    const loader = new GLTFLoader()
    const [gltf, desk] = await Promise.all([loader.loadAsync(url), deskUrl ? loader.loadAsync(deskUrl).catch(() => null) : Promise.resolve(null)])
    const model = gltf.scene
    this.model = model
    // stand it on the floor at the room's scale
    const box = new THREE.Box3().setFromObject(model)
    this.fit = HEIGHT / Math.max(0.01, box.max.y - box.min.y)
    // the character and its console were modelled in one space, so they share one placement
    this.stage.scale.setScalar(this.fit)
    this.stage.position.set(0, -box.min.y * this.fit + 0.028, -0.2)
    if (desk) this.addDesk(desk.scene)
    model.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) {
        mesh.castShadow = true
        mesh.receiveShadow = true             // the hood shades the face, the console shades the legs
        mesh.frustumCulled = false            // a skinned mesh moves outside the box it was measured in
        const mat = mesh.material as THREE.MeshStandardMaterial
        // sharper prints and logos at a slant
        for (const t of [mat?.map, mat?.normalMap, mat?.roughnessMap, mat?.emissiveMap]) if (t) t.anisotropy = this.gfx >= 2 ? Math.min(8, this.renderer.capabilities.getMaxAnisotropy()) : 1
        if (mat?.name === 'glow') this.glow.push(mat)
        // the three zones of the character light up separately: headphone badges, chest badge, piano-key soles
        if (mat?.name === 'mu_head') this.glowHead.push(mat)
        if (mat?.name === 'mu_body') this.glowBody.push(mat)
        if (mat?.name === 'mu_legs') this.glowLegs.push(mat)
        if (o.name === 'Visor' || mat?.name === 'visor') {
          // the face is light added on top of the black glass underneath, so the glass keeps its reflections
          mesh.castShadow = false
          mesh.renderOrder = 2
          mesh.material = new THREE.MeshBasicMaterial({ map: this.visorTexture, color: new THREE.Color(1.5, 1.5, 1.5), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })
        }
        if (o.name === 'ChestDisplay' || mat?.name === 'chest') {
          mesh.castShadow = false
          mesh.material = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: this.chestTexture, emissiveIntensity: 1.1, roughness: 0.2, metalness: 0 })
        }
      }
      if ((o as THREE.Bone).isBone) this.joints++
    })
    this.head = model.getObjectByName('Head') ?? null
    this.chest = model.getObjectByName('Chest') ?? null
    this.antenna = model.getObjectByName('Antenna') ?? null
    this.stage.add(model)

    this.mixer = new THREE.AnimationMixer(model)
    for (const clip of gltf.animations) {
      this.clipNames.push(clip.name)
      const action = this.mixer.clipAction(clip)
      if ((ONE_SHOTS as string[]).includes(clip.name)) { action.setLoop(THREE.LoopOnce, 1); action.clampWhenFinished = true }
      this.actions.set(clip.name, action)
    }
    this.mixer.addEventListener('finished', (e) => { if (e.action === this.shot) { e.action.fadeOut(0.3); this.shot = null } })
  }

  /** MU-01's console: its faders are moved by the plugin's real settings and its screen shows the real spectrum. */
  private addDesk(desk: THREE.Object3D) {
    desk.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (mesh.isMesh) {
        mesh.castShadow = true; mesh.receiveShadow = true
        const mat = mesh.material as THREE.MeshStandardMaterial
        if (mat?.name === 'glow') this.glow.push(mat)
        if (o.name === 'DeskScreen') {
          mesh.castShadow = false
          mesh.material = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, emissiveMap: this.deskTexture, emissiveIntensity: 1.15, roughness: 0.18, metalness: 0 })
        }
      }
      const m = /^Fader_(\d+)$/.exec(o.name)
      if (m) {
        // the slot runs along the fader's own -Z here (the model's +Y); 0 is the end nearest the viewer
        const travel = Number(o.userData.travel ?? 0.125), y0 = Number(o.userData.y0 ?? 0.085)
        this.faders[+m[1]] = { node: o, z0: -y0, travel, at: 0.6 }
        o.traverse((c) => { c.castShadow = false })          // too small to matter, and twelve fewer draws in the shadow pass
      }
    })
    this.stage.add(desk)
  }

  setSize(width: number, height: number) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, this.gfx >= 3 ? 2 : this.gfx === 2 ? 1.5 : 1))
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / Math.max(1, height)
    // a tall, narrow bay still has to show the whole robot
    this.camera.fov = this.camera.aspect < 0.8 ? 30 / Math.max(0.55, this.camera.aspect / 0.8) : 30
    this.camera.updateProjectionMatrix()
  }

  private setBase(next: BaseClip) {
    if (next === this.base) return
    const to = this.actions.get(next) ?? this.actions.get('Idle')
    const from = this.base ? this.actions.get(this.base) : undefined
    if (!to || to === from) { this.base = next; return }
    to.reset().setEffectiveTimeScale(1).setEffectiveWeight(1).fadeIn(0.4).play()
    from?.fadeOut(0.4)
    this.base = next
  }

  private play(shot: OneShot) {
    const a = this.actions.get(shot)
    if (!a) return
    if (this.shot && this.shot !== a) this.shot.fadeOut(0.15)
    a.reset().fadeIn(0.14).play()
    this.shot = a
  }

  private turns = [new Overlay(), new Overlay(), new Overlay()]

  update(dt: number, out: BotOutput, frame: Frame, deskData?: DeskData) {
    const still = this.gfx === 0
    if (this.mixer && still) {
      // performance mode: one held pose. Blending still runs for the half second after a change so it settles.
      this.setBase(out.base === 'Sleep' ? 'Sleep' : 'Idle')
      const a = this.base ? this.actions.get(this.base) : undefined
      if (a) { a.timeScale = 0; a.weight = 1 }
      this.mixer.update(dt)
    } else if (this.mixer) {
      this.setBase(out.base)
      if (out.oneShot) this.play(out.oneShot)
      const baseNow = this.base ? this.actions.get(this.base) : undefined
      if (baseNow && this.base !== 'Groove') baseNow.timeScale = 1

      const groove = this.actions.get('Groove')
      if (groove) {
        if (out.beatLocked && frame.beats !== null) {
          // tied to the song: the clip is placed where the beat is, so it can never drift from the music
          groove.timeScale = 0
          groove.time = grooveTime(frame.beats, groove.getClip().duration)
        } else groove.timeScale = Math.max(0.4, Math.min(2.5, frame.bpm / 60))
      }
      // while a one-off movement plays, the movement underneath steps back so the two are not averaged
      const baseAction = this.base ? this.actions.get(this.base) : undefined
      if (baseAction) baseAction.weight = this.shot ? Math.max(0.12, 1 - this.shot.getEffectiveWeight()) : 1
      this.mixer.update(dt)
    }

    // On top of the clips: the head turns to what the robot is looking at, and the compressor presses on it.
    // The animation mixer only writes a bone when its pose has changed since the frame before. While he dances in
    // time with the song the pose is set from the song's position, which arrives less often than frames are drawn,
    // so on some frames the bone still holds last frame's turned value. Turning that again doubled the turn every
    // other frame: the head shook whenever it was looking to one side. So the turn is always added to the pose the
    // animation last gave, never to what was written here.
    if (this.head) {
      this.euler.set(out.look.y * 0.34, out.look.x * 0.62, 0, 'YXZ')
      this.turns[0].apply(this.head, this.lookQ.setFromEuler(this.euler))
      this.head.scale.setScalar(1 - 0.035 * out.squeeze)
    }
    if (this.chest) {
      this.euler.set(0, out.look.x * 0.16, 0)
      this.turns[1].apply(this.chest, this.lookQ.setFromEuler(this.euler))
    }
    if (this.antenna) {
      this.euler.set(0, 0, Math.sin(performance.now() * 0.02) * 0.25 * out.energy)
      this.turns[2].apply(this.antenna, this.lookQ.setFromEuler(this.euler))
    }
    if (this.model) this.model.scale.y = 1 - 0.01 * out.pulse * out.energy

    const asleep = out.face === 'sleep', alert = out.face === 'alert'
    for (const m of this.glow) m.emissiveIntensity = asleep ? 0.08 : 0.5 + 0.9 * out.energy + 0.4 * out.pulse
    for (const m of this.glowHead) m.emissiveIntensity = asleep ? 0.06 : 0.7 + 1.5 * out.pulse + 0.5 * out.energy
    for (const m of this.glowBody) m.emissiveIntensity = asleep ? 0.06 : 0.9 + 1.1 * out.energy
    for (const m of this.glowLegs) m.emissiveIntensity = asleep ? 0.04 : 0.3 + 1.8 * out.pulse * (0.4 + 0.6 * out.energy)
    this.ring.emissiveIntensity = asleep ? 0.05 : 0.25 + 0.9 * out.pulse + 0.2 * out.energy
    this.rim.color.setHex(alert ? 0xff3b30 : YELLOW)
    this.rim.intensity = asleep ? 0.6 : 3.2 + 3.5 * out.pulse + (alert ? 6 : 0)
    this.key.intensity = asleep ? 0.55 : 1.9

    // the wall meter: the louder channel's peak, from -42 dB at the bottom light to 0 dB at the top
    const peak = Math.max(frame.pk[0], frame.pk[1])
    const want = Math.max(0, Math.min(12, ((peak + 42) / 42) * 12))
    this.meterLevel = want > this.meterLevel ? want : Math.max(want, this.meterLevel - dt * 14)
    for (let i = 0; i < this.meterLeds.length; i++) this.meterLeds[i].emissiveIntensity = this.meterLevel > i + 0.5 ? 1.3 : 0.03

    // a short history of the level, twenty readings a second, for the chest display and the waveform face
    this.sinceLevel += dt
    if (this.sinceLevel >= 0.05) {
      this.sinceLevel = 0
      this.levels.copyWithin(0, 1)
      this.levels[this.levels.length - 1] = Math.max(0, Math.min(1, (peak + 48) / 48))
    }
    this.visor.draw({ face: out.face, look: out.look, energy: out.energy, pulse: out.pulse, progress: -1, levels: this.levels }, dt)
    this.visorTexture.needsUpdate = true
    this.chestPanel.draw(out.chest, this.levels, (performance.now() / 4000) % 1)
    this.chestTexture.needsUpdate = true
    if (this.faders.length && deskData) {
      // motor faders: each glides to where its setting really is
      for (let i = 0; i < this.faders.length; i++) {
        const f = this.faders[i]
        if (!f) continue
        const want = Math.max(0, Math.min(1, deskData.faders[i] ?? 0.5))
        f.at += (want - f.at) * Math.min(1, dt * 14)
        f.node.position.z = f.z0 - f.travel * f.at
      }
      this.deskScreen.draw(deskData.spectrum, frame.pk, out.face === 'sleep')
      this.deskTexture.needsUpdate = true
    }
    this.renderer.render(this.scene, this.camera)
  }

  info(): SceneInfo {
    const gl = this.renderer.getContext()
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER))
    return { renderer: name, calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, clips: this.clipNames, joints: this.joints }
  }

  /** for the automated check: lose the graphics context on purpose */
  loseContext() { this.renderer.forceContextLoss() }

  dispose() {
    this.mixer?.stopAllAction()
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh
      if (!mesh.isMesh) return
      mesh.geometry.dispose()
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) m.dispose()
    })
    this.visorTexture.dispose()
    this.chestTexture.dispose()
    this.deskTexture.dispose()
    this.env.dispose()
    this.renderer.dispose()
    this.renderer.forceContextLoss()      // hand the graphics memory back now, not when the page is next tidied
  }
}
