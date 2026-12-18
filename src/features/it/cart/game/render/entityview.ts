// The things on the course: item boxes, soap slicks, suds shots, seeker sponges and each
// track's hazards. Nothing here is kept as an object per thing: every frame each one puts its
// parts into shared pools (one draw call a shape, however many there are).
import { CylinderGeometry, DoubleSide, Euler, Matrix4, MeshBasicMaterial, MeshLambertMaterial, MeshPhongMaterial, PlaneGeometry, Quaternion, TorusGeometry, Vector3 } from 'three'
import type { BufferGeometry, Material, Scene, Texture } from 'three'
import { newGroundSample } from '../sim/course'
import { makeRng } from '../sim/mathx'
import type { Race } from '../sim/race'
import type { Entity, HazardKind } from '../types'
import { Batch } from './batch'
import { loft } from './kartview'
import type { Ring } from './kartview'
import { InstPool } from './particles'
import type { EmitOpts, Particles } from './particles'
import { canvas, toTexture } from './textures'

function build(make: (b: Batch) => void): BufferGeometry {
  const b = new Batch()
  make(b)
  return b.build()
}

const ID = new Matrix4()
function mat(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, s = 1): Matrix4 {
  return new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz, 'YXZ')), new Vector3(s, s, s))
}
const ALONG_Y = mat(0, 0, 0, -Math.PI / 2)

// ---------------------------------------------------------------- the items, as things you can see

function bottle(b: Batch, x: number, s: number): void {
  b.at(x, 0, 0, 0, s)
  b.cyl(0.2, 0.2, 0.5, 0, -0.12, 0, '#e02b2b', 12)
  b.cyl(0.205, 0.205, 0.22, 0, -0.12, 0, '#ffffff', 12)
  b.add(new TorusGeometry(0.07, 0.03, 5, 12), mat(0, -0.12, 0.2), '#22262e')
  b.add(new TorusGeometry(0.07, 0.03, 5, 12), mat(0, -0.12, -0.2), '#22262e')
  b.cyl(0.08, 0.2, 0.14, 0, 0.2, 0, '#e02b2b', 12)
  b.cyl(0.07, 0.07, 0.1, 0, 0.31, 0, '#f6f6f2', 8)
  // The sprayer.
  b.box(0.13, 0.12, 0.3, 0, 0.42, 0.05, '#22262e')
  b.box(0.05, 0.16, 0.05, 0, 0.3, 0.16, '#22262e')
  b.reset()
}

function foamBall(b: Batch, x: number, y: number, z: number, s: number, seed: number): void {
  const r = makeRng(seed)
  b.sphere(0.5 * s, x, y, z, '#ffffff')
  for (let k = 0; k < 9; k++) {
    const a = r.next() * Math.PI * 2
    const e = (r.next() - 0.5) * 2.4
    const d = 0.42 * s
    b.sphere((0.2 + r.next() * 0.14) * s, x + Math.cos(a) * Math.cos(e) * d, y + Math.sin(e) * d, z + Math.sin(a) * Math.cos(e) * d, k % 3 ? '#eef7ff' : '#d3e9ff')
  }
}

function puddle(b: Batch): void {
  // A soapy pool: a low glossy dome, a paler heart, foam heaped round the rim.
  b.cyl(1.12, 1.2, 0.05, 0, 0.025, 0, '#9fdcff', 28)
  for (const [x, z, rr] of [[0.8, 0.35, 0.52], [-0.72, 0.58, 0.5], [-0.62, -0.72, 0.46], [0.5, -0.86, 0.44], [1.0, -0.3, 0.3]]) b.cyl(rr * 0.92, rr, 0.05, x, 0.025, z, '#9fdcff', 16)
  b.cyl(0.74, 0.8, 0.02, 0.12, 0.06, -0.08, '#d8f3ff', 24)
  const r = makeRng(31)
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2 + r.next() * 0.3
    const d = 0.8 + r.next() * 0.4
    const s = 0.1 + r.next() * 0.13
    b.sphere(s, Math.cos(a) * d, s * 0.6, Math.sin(a) * d, k % 2 ? '#ffffff' : '#e6f4ff')
  }
  b.sphere(0.16, -0.25, 0.14, 0.2, '#ffffff')
  b.sphere(0.1, 0.3, 0.1, 0.35, '#f2faff')
}

function sponge(b: Batch): void {
  b.add(loft([{ p: -0.62, w: 0.78, h: 0.44 }, { p: -0.52, w: 0.92, h: 0.56 }, { p: 0.52, w: 0.92, h: 0.56 }, { p: 0.62, w: 0.78, h: 0.44 }], 14, 5), ID, '#ffd23a')
  // The green scrubbing pad on top.
  b.add(loft([{ p: -0.6, w: 0.84, h: 0.12, y: 0.3 }, { p: -0.5, w: 0.95, h: 0.16, y: 0.3 }, { p: 0.5, w: 0.95, h: 0.16, y: 0.3 }, { p: 0.6, w: 0.84, h: 0.12, y: 0.3 }], 14, 5), ID, '#3bb273')
  // Pores.
  const r = makeRng(12)
  for (let k = 0; k < 14; k++) {
    const side = k % 2 ? 1 : -1
    b.ball(0.02, 0.05 + r.next() * 0.04, 0.05 + r.next() * 0.05, side * 0.455, -0.16 + r.next() * 0.3, -0.42 + r.next() * 0.84, '#dba218', 1)
  }
  for (let k = 0; k < 6; k++) b.ball(0.05 + r.next() * 0.04, 0.05, 0.02, -0.3 + r.next() * 0.6, -0.14 + r.next() * 0.26, -0.625, '#dba218', 1)
  // The face: wide eyes under a hard brow, a set mouth.
  for (const s of [1, -1]) {
    b.ball(0.16, 0.17, 0.06, s * 0.2, 0.02, 0.62, '#ffffff', 2)
    b.ball(0.08, 0.09, 0.04, s * 0.17, 0.0, 0.67, '#22262e', 1)
    b.ball(0.025, 0.025, 0.02, s * 0.2, 0.04, 0.705, '#ffffff', 0)
    b.box(0.3, 0.07, 0.06, s * 0.2, 0.19, 0.66, '#22262e', 0, 0, s * -0.42)
  }
  b.box(0.3, 0.05, 0.05, 0, -0.18, 0.635, '#22262e')
  b.box(0.05, 0.08, 0.05, -0.15, -0.16, 0.635, '#22262e', 0, 0, 0.5)
  b.box(0.05, 0.08, 0.05, 0.15, -0.16, 0.635, '#22262e', 0, 0, -0.5)
}

function token(b: Batch): void {
  // A gold wash token: a coin with a drop of water struck on each face.
  b.cyl(0.42, 0.42, 0.09, 0, 0, 0, '#ffc21a', 20, Math.PI / 2)
  b.add(new TorusGeometry(0.42, 0.055, 6, 20), ID, '#ffdf6b')
  for (const s of [1, -1]) {
    b.cyl(0.3, 0.3, 0.02, 0, 0, s * 0.05, '#ffe9a0', 16, Math.PI / 2)
    b.ball(0.15, 0.15, 0.035, 0, -0.06, s * 0.062, '#ffffff', 2)
    b.cone(0.115, 0.24, 0, 0.11, s * 0.058, '#ffffff', 10)
    b.ball(0.04, 0.06, 0.02, -0.05, -0.06, s * 0.095, '#8fd8ff', 1)
  }
}

/** Every item as a small model about its own centre, a little under a metre tall. */
export function itemModels(): Record<string, BufferGeometry> {
  return {
    token: build(token),
    shine: build((b) => bottle(b, 0, 1)),
    shine2: build((b) => {
      bottle(b, -0.24, 0.9)
      bottle(b, 0.24, 0.9)
    }),
    shine3: build((b) => {
      bottle(b, -0.42, 0.82)
      bottle(b, 0, 0.9)
      bottle(b, 0.42, 0.82)
    }),
    soap: build((b) => {
      b.add(loft([{ p: -0.4, w: 0.44, h: 0.2 }, { p: -0.32, w: 0.56, h: 0.3 }, { p: 0.32, w: 0.56, h: 0.3 }, { p: 0.4, w: 0.44, h: 0.2 }], 12, 4), mat(0, -0.1, 0, 0, Math.PI / 2), '#8fd4ff')
      b.sphere(0.2, -0.1, 0.16, 0.05, '#ffffff')
      b.sphere(0.15, 0.14, 0.14, -0.06, '#eef7ff')
      b.sphere(0.11, 0.05, 0.28, 0.04, '#ffffff')
      b.sphere(0.09, 0.28, 0.06, 0.1, '#e6f4ff')
      b.sphere(0.6, 0, -0.26, 0, '#bfe9ff', 0.08)
    }),
    slick: build(puddle),
    slickTrail: build((b) => {
      puddle(b)
      // The line it is towed on.
      b.box(0.035, 0.035, 1.08, 0, 0.2, 0.53, '#d9c9a0', 0, -0.2)
    }),
    suds: build((b) => foamBall(b, 0, 0, 0, 1, 4)),
    suds3: build((b) => {
      foamBall(b, -0.3, -0.18, 0, 0.6, 5)
      foamBall(b, 0.3, -0.18, 0, 0.6, 6)
      foamBall(b, 0, 0.28, 0, 0.6, 7)
    }),
    sponge: build(sponge),
    wax: build((b) => {
      b.cyl(0.36, 0.36, 0.34, 0, -0.1, 0, '#f2a41a', 16)
      b.cyl(0.365, 0.365, 0.12, 0, -0.1, 0, '#e02b2b', 16)
      b.cyl(0.39, 0.39, 0.07, 0, 0.1, 0, '#ffd45a', 16)
      b.cyl(0.3, 0.3, 0.03, 0, 0.14, 0, '#fff1b0', 16)
      // A gleam standing over it.
      b.ball(0.05, 0.3, 0.05, 0, 0.5, 0, '#ffffff', 1)
      b.ball(0.3, 0.05, 0.05, 0, 0.5, 0, '#ffffff', 1)
      b.ball(0.05, 0.05, 0.3, 0, 0.5, 0, '#ffffff', 1)
    }),
    mud: build((b) => {
      b.ball(0.4, 0.34, 0.4, 0, 0, 0, '#6b4226', 2)
      b.ball(0.24, 0.22, 0.24, 0.26, 0.12, 0.1, '#7a4b2a', 2)
      b.ball(0.22, 0.2, 0.22, -0.26, 0.06, -0.08, '#5a3a22', 2)
      b.ball(0.2, 0.18, 0.2, 0.02, 0.26, -0.1, '#6b4226', 2)
      b.ball(0.1, 0.05, 0.08, -0.1, 0.24, 0.2, '#b78252', 1)
      for (const [x, z, l] of [[0.2, 0.2, 0.3], [-0.22, 0.14, 0.24], [0.02, -0.28, 0.34], [-0.05, 0.3, 0.2]]) b.cone(0.08, l, x, -0.3 - l / 2 + 0.1, z, '#5a3a22', 6, Math.PI)
    }),
    bubble: build((b) => {
      b.sphere(0.42, 0, 0, 0, '#c8ecff')
      b.ball(0.12, 0.07, 0.05, -0.16, 0.2, 0.33, '#ffffff', 1)
      b.ball(0.04, 0.04, 0.03, 0.18, -0.16, 0.36, '#ffffff', 1)
      b.add(new TorusGeometry(0.43, 0.02, 4, 20), mat(0, 0, 0, 0.5, 0.4), '#ff9ad0')
    }),
  }
}

// ---------------------------------------------------------------- textures of our own

/** The skin of an item box: a soap film, clear in the middle and bright at its edge. */
function filmTexture(): Texture {
  const [c, g] = canvas(128, 128)
  const bands: [number, string][] = [
    [0, 'rgba(120,225,255,0.10)'],
    [0.45, 'rgba(150,235,255,0.16)'],
    [0.7, 'rgba(255,150,215,0.30)'],
    [0.86, 'rgba(255,240,140,0.34)'],
    [1, 'rgba(140,255,220,0.42)'],
  ]
  const gr = g.createRadialGradient(46, 44, 4, 64, 64, 88)
  for (const [at, col] of bands) gr.addColorStop(at, col)
  g.fillStyle = gr
  g.fillRect(0, 0, 128, 128)
  // A gleam across one corner.
  g.strokeStyle = 'rgba(255,255,255,0.75)'
  g.lineCap = 'round'
  g.lineWidth = 9
  g.beginPath()
  g.moveTo(22, 46)
  g.quadraticCurveTo(26, 24, 50, 20)
  g.stroke()
  g.lineWidth = 6
  g.beginPath()
  g.arc(100, 102, 3, 0, Math.PI * 2)
  g.stroke()
  g.strokeStyle = 'rgba(255,255,255,0.55)'
  g.lineWidth = 6
  g.strokeRect(3, 3, 122, 122)
  return toTexture(c)
}

function blobTexture(): Texture {
  const [c, g] = canvas(64, 64)
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 31)
  gr.addColorStop(0, 'rgba(0,0,0,0.5)')
  gr.addColorStop(0.55, 'rgba(0,0,0,0.34)')
  gr.addColorStop(1, 'rgba(0,0,0,0)')
  g.fillStyle = gr
  g.fillRect(0, 0, 64, 64)
  return toTexture(c)
}

// ---------------------------------------------------------------- the parts things are made of

function parts(): Record<string, BufferGeometry> {
  const H = 0.62
  return {
    // The item box: a crate of white bars with the wash colours at its corners.
    crate: build((b) => {
      for (const s of [1, -1]) {
        for (const t of [1, -1]) {
          b.box(H * 2, 0.085, 0.085, 0, s * H, t * H, '#f4fbff')
          b.box(0.085, H * 2, 0.085, s * H, 0, t * H, '#f4fbff')
          b.box(0.085, 0.085, H * 2, s * H, t * H, 0, '#f4fbff')
          for (const u of [1, -1]) b.ball(0.11, 0.11, 0.11, s * H, t * H, u * H, s * t * u > 0 ? '#e02b2b' : '#1f6fd6', 1)
        }
      }
    }),
    film: build((b) => {
      const p = H - 0.02
      b.quad([-p, -p, p], [p, -p, p], [p, p, p], [-p, p, p], '#ffffff')
      b.quad([p, -p, -p], [-p, -p, -p], [-p, p, -p], [p, p, -p], '#ffffff')
      b.quad([p, -p, p], [p, -p, -p], [p, p, -p], [p, p, p], '#ffffff')
      b.quad([-p, -p, -p], [-p, -p, p], [-p, p, p], [-p, p, -p], '#ffffff')
      b.quad([-p, p, p], [p, p, p], [p, p, -p], [-p, p, -p], '#ffffff')
      b.quad([-p, -p, -p], [p, -p, -p], [p, -p, p], [-p, -p, p], '#ffffff')
    }),
    blob: new PlaneGeometry(1, 1).rotateX(-Math.PI / 2),

    // A tumbleweed: a loose ball of dry stems.
    weed: build((b) => {
      const r = makeRng(77)
      b.ball(0.5, 0.5, 0.5, 0, 0, 0, '#6e5631', 1)
      for (let k = 0; k < 5; k++) b.add(new TorusGeometry(0.86 + r.next() * 0.14, 0.03, 4, 12), mat(0, 0, 0, r.next() * 3, r.next() * 3, r.next() * 3), k % 2 ? '#b08d57' : '#8a6a3c')
      for (let k = 0; k < 64; k++) {
        const a = r.next() * Math.PI * 2
        const e = Math.asin(r.next() * 2 - 1)
        const d = 0.5 + r.next() * 0.46
        b.box(0.03, 0.03, 0.5 + r.next() * 0.6, Math.cos(a) * Math.cos(e) * d, Math.sin(e) * d, Math.sin(a) * Math.cos(e) * d, k % 3 === 0 ? '#c9a877' : k % 3 === 1 ? '#a8854f' : '#8a6a3c', r.next() * 6, r.next() * 6)
      }
    }),

    // A Hereford: red coat, white face and belly.
    cowBody: build((b) => {
      b.add(loft([{ p: -1.0, w: 0.5, h: 0.5 }, { p: -0.82, w: 0.86, h: 0.84 }, { p: 0.5, w: 0.9, h: 0.88 }, { p: 0.82, w: 0.7, h: 0.76 }, { p: 0.98, w: 0.42, h: 0.5 }].map((r) => ({ ...r, y: 1.28 })), 12, 3), ID, '#8a3a26')
      // White along the chest and under the belly, and the top of the neck.
      b.ball(0.36, 0.3, 0.52, 0, 0.94, 0.3, '#f4f6fa', 2)
      b.ball(0.3, 0.42, 0.26, 0, 1.2, 0.84, '#f4f6fa', 2)
      b.ball(0.12, 0.1, 0.5, 0, 1.72, 0.2, '#f4f6fa', 1)
      b.ball(0.47, 0.34, 0.2, 0, 1.12, 0.72, '#f4f6fa', 2)
      b.ball(0.2, 0.14, 0.2, 0, 0.84, -0.5, '#f2b6b0', 1)
      // The tail and its switch.
      b.box(0.06, 0.7, 0.06, 0, 1.2, -1.04, '#8a3a26', 0, 0.16)
      b.ball(0.08, 0.14, 0.08, 0, 0.8, -1.1, '#f4f6fa', 1)
    }),
    cowHead: build((b) => {
      // About the neck: the head reaches forward (+z) and a little down.
      b.add(loft([{ p: -0.1, w: 0.46, h: 0.5 }, { p: 0.3, w: 0.44, h: 0.46 }, { p: 0.56, w: 0.36, h: 0.34, y: -0.05 }], 10, 3), ID, '#f4f6fa')
      b.ball(0.2, 0.15, 0.14, 0, -0.08, 0.6, '#f2b6b0', 2)
      for (const s of [1, -1]) {
        b.ball(0.03, 0.03, 0.02, s * 0.08, -0.06, 0.73, '#5a3a2a', 0)
        b.ball(0.05, 0.06, 0.03, s * 0.2, 0.1, 0.36, '#22262e', 1)
        b.ball(0.07, 0.12, 0.2, s * 0.27, 0.2, 0.2, '#8a3a26', 1)
        b.ball(0.16, 0.1, 0.07, s * 0.36, 0.14, 0.02, '#8a3a26', 1)
        b.cone(0.05, 0.2, s * 0.2, 0.34, 0.04, '#f3e8c4', 6, 0, 0, s * -0.5)
      }
    }),
    cowLeg: build((b) => {
      // About the hip.
      b.box(0.2, 0.74, 0.2, 0, -0.37, 0, '#8a3a26')
      b.box(0.17, 0.2, 0.17, 0, -0.74, 0, '#f4f6fa')
      b.box(0.21, 0.1, 0.23, 0, -0.84, 0.01, '#2a2018')
    }),

    // A prairie dog and the mound it lives in.
    mound: build((b) => {
      b.cyl(0.62, 1.5, 0.42, 0, 0.2, 0, '#a47c4c', 12)
      b.cyl(0.46, 0.62, 0.1, 0, 0.44, 0, '#8a6638', 12)
      b.cyl(0.4, 0.4, 0.03, 0, 0.495, 0, '#2a1d12', 12)
    }),
    dog: build((b) => {
      b.add(loft([{ p: 0, w: 0.58, h: 0.5 }, { p: 0.5, w: 0.62, h: 0.54 }, { p: 0.95, w: 0.5, h: 0.44 }], 12, 2.4), ALONG_Y, '#d9a066')
      b.ball(0.2, 0.34, 0.1, 0, 0.5, 0.22, '#f1d9b0', 2)
      b.sphere(0.33, 0, 1.12, 0.03, '#d9a066', 0.95)
      b.ball(0.2, 0.15, 0.16, 0, 1.03, 0.27, '#f1d9b0', 2)
      b.ball(0.06, 0.045, 0.04, 0, 1.08, 0.42, '#3a2a22', 1)
      b.box(0.09, 0.08, 0.03, 0, 0.94, 0.4, '#ffffff')
      for (const s of [1, -1]) {
        b.ball(0.065, 0.075, 0.04, s * 0.14, 1.2, 0.29, '#ffffff', 1)
        b.ball(0.035, 0.045, 0.03, s * 0.14, 1.2, 0.32, '#22262e', 1)
        b.ball(0.08, 0.09, 0.04, s * 0.25, 1.4, 0, '#c98f5a', 1)
        // Paws held up in front.
        b.box(0.09, 0.26, 0.09, s * 0.2, 0.62, 0.26, '#c98f5a', 0, -0.5)
      }
    }),

    // A rattlesnake: the coil that stays, the neck that reaches, the head on the end of it.
    coil: build((b) => {
      for (let k = 0; k < 3; k++) b.add(new TorusGeometry(0.56 - k * 0.14, 0.13, 6, 14), mat(0, 0.13 + k * 0.2, 0, Math.PI / 2), k % 2 ? '#a8964a' : '#8a7a3c')
      // The rattle, held up.
      b.cyl(0.05, 0.07, 0.34, 0.34, 0.66, -0.3, '#a8964a', 6, -0.3)
      for (let k = 0; k < 4; k++) b.ball(0.065 - k * 0.008, 0.045, 0.065 - k * 0.008, 0.34, 0.86 + k * 0.075, -0.36 - k * 0.022, '#e3d6a2', 1)
    }),
    neck: build((b) => {
      // One metre long along +z from the coil, stretched to its reach. It winds from side to side
      // and arches a little, so stretched out it is still a snake and not a rod.
      const bend = (u: number) => Math.sin(u * Math.PI * 3) * 0.2 * (1 - u * 0.35)
      const arch = (u: number) => Math.sin(u * Math.PI) * 0.1
      const rings: Ring[] = []
      for (let k = 0; k <= 12; k++) {
        const u = k / 12
        rings.push({ p: u, w: 0.27 - u * 0.06, h: 0.24 - u * 0.05, x: bend(u), y: arch(u) })
      }
      b.add(loft(rings, 8, 2), ID, '#a8964a')
      // Diamonds down its back.
      for (let k = 0; k < 7; k++) {
        const u = 0.08 + k * 0.13
        b.ball(0.075, 0.03, 0.05, bend(u), arch(u) + 0.115 - u * 0.025, u, '#5a4a22', 0)
      }
    }),
    snakeHead: build((b) => {
      b.ball(0.2, 0.13, 0.3, 0, 0, 0.2, '#8a7a3c', 2)
      b.ball(0.15, 0.06, 0.24, 0, -0.1, 0.2, '#e3d6a2', 1)
      for (const s of [1, -1]) {
        b.ball(0.045, 0.045, 0.045, s * 0.12, 0.08, 0.3, '#ffd23a', 1)
        b.ball(0.02, 0.04, 0.02, s * 0.135, 0.08, 0.33, '#15171c', 0)
        b.cone(0.02, 0.13, s * 0.07, -0.1, 0.42, '#ffffff', 4, Math.PI)
      }
      b.box(0.03, 0.015, 0.3, 0, -0.04, 0.6, '#e0453a')
    }),

    // A bat: the body, and one wing (the other is its mirror).
    batBody: build((b) => {
      b.ball(0.24, 0.22, 0.4, 0, 0, 0, '#3a3046', 2)
      b.ball(0.18, 0.17, 0.18, 0, 0.06, 0.36, '#473b56', 2)
      for (const s of [1, -1]) {
        b.cone(0.07, 0.22, s * 0.1, 0.26, 0.34, '#473b56', 4)
        b.ball(0.035, 0.035, 0.03, s * 0.07, 0.08, 0.52, '#ff5a5a', 0)
      }
      b.cone(0.02, 0.06, 0.04, -0.03, 0.52, '#ffffff', 3, Math.PI)
      b.cone(0.02, 0.06, -0.04, -0.03, 0.52, '#ffffff', 3, Math.PI)
    }),
    batWing: build((b) => {
      // From the shoulder out along +x: three fingers of skin with a scalloped trailing edge.
      const tint = '#2b2336'
      b.quad([0, 0, 0.3], [0.75, 0.08, 0.34], [0.62, 0.04, -0.18], [0, 0, -0.26], tint)
      b.quad([0.75, 0.08, 0.34], [1.5, 0.02, 0.22], [1.3, 0, -0.3], [0.62, 0.04, -0.18], '#352b42')
      b.quad([1.5, 0.02, 0.22], [2.05, -0.06, -0.05], [1.9, -0.06, -0.3], [1.3, 0, -0.3], tint)
      b.box(1.5, 0.03, 0.035, 0.75, 0.06, 0.32, '#473b56', 0, 0, -0.02)
    }),

    // A dust devil is a stack of these, each turning: a short open funnel, streaked.
    devil: (() => {
      const g = new CylinderGeometry(1, DEVIL_TAPER, 1, 18, 1, true).toNonIndexed()
      const b = new Batch()
      b.add(g, ID, '#d9b98a')
      const out = b.build()
      const col = out.getAttribute('color')
      for (let i = 0; i < col.count; i++) {
        const dark = Math.floor(i / 6) % 3 === 0
        col.setXYZ(i, dark ? 0.44 : 0.66, dark ? 0.31 : 0.5, dark ? 0.17 : 0.3)
      }
      return out
    })(),

    snowman: build((b) => {
      b.sphere(1.05, 0, 0.92, 0, '#f6f9fc', 0.92)
      b.sphere(0.78, 0, 2.22, 0, '#f6f9fc', 0.94)
      b.sphere(0.55, 0, 3.24, 0, '#ffffff', 0.96)
      b.cone(0.1, 0.55, 0, 3.22, 0.76, '#ff8a3a', 6, Math.PI / 2)
      for (const s of [1, -1]) {
        b.ball(0.07, 0.07, 0.05, s * 0.2, 3.4, 0.48, '#22262e', 1)
        // Stick arms.
        b.box(1.1, 0.06, 0.06, s * 1.1, 2.5, 0, '#5a3d24', 0, 0, s * 0.45)
        b.box(0.3, 0.05, 0.05, s * 1.5, 2.86, 0.06, '#5a3d24', 0.6, 0, s * 1.1)
      }
      for (let k = 0; k < 5; k++) b.ball(0.045, 0.045, 0.03, (k - 2) * 0.09, 3.06 - Math.abs(k - 2) * -0.03, 0.5, '#22262e', 0)
      for (let k = 0; k < 3; k++) b.ball(0.08, 0.08, 0.05, 0, 1.9 + k * 0.32, 0.74 - Math.abs(k - 1) * 0.04, '#22262e', 1)
      // A Mighty Wash blue hat and a red scarf.
      b.cyl(0.4, 0.42, 0.5, 0, 3.98, 0, '#1f6fd6', 12)
      b.cyl(0.66, 0.66, 0.07, 0, 3.74, 0, '#1f6fd6', 14)
      b.cyl(0.425, 0.425, 0.12, 0, 3.84, 0, '#f6f6f2', 12)
      b.add(new TorusGeometry(0.52, 0.12, 6, 14), mat(0, 2.82, 0, Math.PI / 2), '#e02b2b')
      b.box(0.2, 0.6, 0.08, 0.34, 2.5, 0.5, '#e02b2b', 0, 0, 0.2)
    }),
    snowPile: build((b) => {
      b.sphere(1.25, 0, 0.1, 0, '#f6f9fc', 0.34)
      b.sphere(0.6, 0.6, 0.3, 0.3, '#ffffff', 0.6)
      b.sphere(0.5, -0.55, 0.26, -0.2, '#eef3f8', 0.6)
      b.cone(0.1, 0.5, -0.2, 0.5, 0.6, '#ff8a3a', 6, 1.2, 0.4)
      b.cyl(0.4, 0.42, 0.5, 0.75, 0.5, -0.5, '#1f6fd6', 12, 0, 0, 1.2)
      b.cyl(0.66, 0.66, 0.07, 0.52, 0.42, -0.5, '#1f6fd6', 14, 0, 0, 1.2)
    }),
  }
}

// ---------------------------------------------------------------- what each thing remembers

interface ES {
  id: number
  seen: number
  /** Grown in: 0..1. */
  pop: number
  lastX: number
  lastZ: number
  yaw: number
  /** Metres travelled, for legs that walk and balls that roll. */
  dist: number
  /** The state last frame (a box there, a snowman standing), to catch the change. */
  was: number
  ground: number
  hole: boolean
}

const g = newGroundSample()
const out = { x: 0, y: 0, z: 0, yaw: 0 }
const m = new Matrix4()
const base = new Matrix4()
const p3 = new Vector3()
const s3 = new Vector3()
const q4 = new Quaternion()
const eu = new Euler(0, 0, 0, 'YXZ')

/** Each ring of a dust devil is this much narrower at its foot than at its top, so the ring below meets it. */
const DEVIL_TAPER = 0.78
const O_RISE: EmitOpts = { gravity: -1.2, drag: 1 }
const O_FALL: EmitOpts = { gravity: 14 }
const O_RING: EmitOpts = { grow: 9 }
const O_DUST: EmitOpts = { grow: 1.6, drag: 1 }
const O_FOAM: EmitOpts = { drag: 3 }
const BOX_TINTS = [0x8fe8ff, 0xffffff, 0xff9ad0, 0xfff08a]

function rnd(): number {
  return Math.random() - 0.5
}

/** 0..1 to 0..1 with a little overshoot on the way. */
function backOut(p: number): number {
  return p <= 0 ? 0 : p >= 1 ? 1 : 1 + 2.7 * Math.pow(p - 1, 3) + 1.7 * Math.pow(p - 1, 2)
}

/** A place, a turn (yaw, then pitch, then roll) and a size, as a matrix. */
function trs(target: Matrix4, x: number, y: number, z: number, rx: number, ry: number, rz: number, sx: number, sy = sx, sz = sx): Matrix4 {
  eu.set(rx, ry, rz)
  return target.compose(p3.set(x, y, z), q4.setFromEuler(eu), s3.set(sx, sy, sz))
}

export class EntityViews {
  private particles: Particles
  private states = new Map<number, ES>()
  private list: ES[] = []
  private frame = 0
  private geo: Record<string, BufferGeometry>
  private mats: Material[]
  private texs: Texture[]
  private pool: Record<string, InstPool>
  private pools: InstPool[]
  /** The colour of what this country's ground throws up (white on snow). */
  dust = 0xcbb489

  constructor(scene: Scene, particles: Particles, models: Record<string, BufferGeometry>) {
    this.particles = particles
    const geo = (this.geo = parts())
    const film = filmTexture()
    const blob = blobTexture()
    this.texs = [film, blob]
    const solid = new MeshLambertMaterial({ vertexColors: true })
    const both = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
    const gloss = new MeshPhongMaterial({ vertexColors: true, shininess: 80, specular: '#666666', emissive: '#3a4048' })
    const gold = new MeshPhongMaterial({ vertexColors: true, shininess: 90, specular: '#fff2c2', emissive: '#a86a00', emissiveIntensity: 0.55 })
    const filmMat = new MeshBasicMaterial({ map: film, transparent: true, depthWrite: false, side: DoubleSide })
    const blobMat = new MeshBasicMaterial({ map: blob, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
    // Unlit: lit, its flat sides shone like a stack of glass cups.
    const devil = new MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.46, depthWrite: false, side: DoubleSide })
    this.mats = [solid, both, gloss, gold, filmMat, blobMat, devil]
    const P = (g2: BufferGeometry, mat2: Material, cap: number, order = 0) => new InstPool(scene, g2, mat2, cap, false, order)
    this.pool = {
      crate: P(geo.crate, solid, 48),
      token: P(models.token, gold, 48),
      film: P(geo.film, filmMat, 48, 4),
      blob: P(geo.blob, blobMat, 96, 2),
      slick: P(models.slick, gloss, 32),
      suds: P(models.suds, gloss, 16),
      sponge: P(models.sponge, gloss, 8),
      weed: P(geo.weed, solid, 12),
      cowBody: P(geo.cowBody, solid, 8),
      cowHead: P(geo.cowHead, solid, 8),
      cowLeg: P(geo.cowLeg, solid, 32),
      mound: P(geo.mound, solid, 16),
      dog: P(geo.dog, solid, 16),
      coil: P(geo.coil, solid, 8),
      neck: P(geo.neck, solid, 8),
      snakeHead: P(geo.snakeHead, solid, 8),
      batBody: P(geo.batBody, solid, 36),
      batWing: P(geo.batWing, both, 72),
      devil: P(geo.devil, devil, 48, 4),
      snowman: P(geo.snowman, solid, 12),
      snowPile: P(geo.snowPile, solid, 12),
    }
    this.pools = Object.values(this.pool)
  }

  private state(e: Entity, race: Race): ES {
    let s = this.states.get(e.id)
    if (!s) {
      s = { id: e.id, seen: 0, pop: 0, lastX: e.x, lastZ: e.z, yaw: e.yaw, dist: 0, was: -1, ground: e.y, hole: false }
      // A box past a jump hangs in the air: its shadow belongs on the ground below.
      if (e.kind === 'box') {
        race.course.sample(e.x, e.z, e.idx, g)
        s.ground = Math.min(g.y, e.y)
        s.hole = g.hole
      }
      this.states.set(e.id, s)
      this.list.push(s)
    }
    return s
  }

  private shadow(x: number, y: number, z: number, size: number): void {
    this.pool.blob.put(trs(m, x, y + 0.05, z, 0, 0, 0, size, 1, size))
  }

  sync(race: Race, time: number, dt: number): void {
    this.frame++
    const P = this.particles
    const pool = this.pool
    const pools = this.pools
    for (let i = 0; i < pools.length; i++) pools[i].begin()
    const ents = race.entities
    for (let n = 0; n < ents.length; n++) {
      const e = ents[n]
      const s = this.state(e, race)
      s.seen = this.frame
      const dx = e.x - s.lastX
      const dz = e.z - s.lastZ
      const moved = Math.hypot(dx, dz)
      // A step, not a jump to somewhere else.
      if (moved > 0.02 && moved < 4) {
        s.yaw = Math.atan2(dx, dz)
        s.dist += moved
      }
      s.lastX = e.x
      s.lastZ = e.z
      switch (e.kind) {
        case 'box':
          this.box(e, s, time, dt)
          break
        case 'slick': {
          s.pop = Math.min(1, s.pop + dt * 6)
          pool.slick.put(trs(m, e.x, e.y + 0.02, e.z, 0, e.id * 1.7, 0, backOut(s.pop)))
          if (Math.random() < dt * 1.2) P.emit('bubble', e.x + rnd() * 1.6, e.y + 0.2, e.z + rnd() * 1.6, 0, 0.7, 0, 0.8, 0.22, 0xffffff, O_RISE)
          break
        }
        case 'suds': {
          const hop = Math.abs(Math.sin(time * 14 + e.id))
          if (s.pop === 0) {
            s.pop = 1
            s.was = s.yaw
          }
          // Rolls the way it goes; flattens a touch each time it comes down.
          const turned = Math.abs(Math.atan2(Math.sin(s.yaw - s.was), Math.cos(s.yaw - s.was)))
          if (turned > 0.5) {
            for (let i = 0; i < 8; i++) P.emit('foam', e.x, e.y, e.z, rnd() * 8, 1 + Math.random() * 3, rnd() * 8, 0.45, 0.5, 0xffffff, O_FALL)
            P.emit('ring', e.x, e.y, e.z, 0, 0, 0, 0.25, 0.6, 0xdff3ff, O_RING)
          }
          s.was = s.yaw
          const sq = 1 - (1 - hop) * 0.16
          pool.suds.put(trs(m, e.x, e.y + 0.05 + hop * 0.3, e.z, s.dist * 1.4, s.yaw, 0, 1.25 / Math.sqrt(sq), 1.25 * sq, 1.25 / Math.sqrt(sq)))
          this.shadow(e.x, e.y - 0.7, e.z, 2.2)
          if (Math.random() < dt * 46) P.emit('foam', e.x + rnd() * 0.5, e.y - 0.35 + Math.random() * 0.4, e.z + rnd() * 0.5, rnd(), 0.3, rnd(), 0.55, 0.45 + Math.random() * 0.3, 0xffffff, O_FOAM)
          if (Math.random() < dt * 16) P.emit('bubble', e.x, e.y + 0.3, e.z, rnd() * 2, 1 + Math.random(), rnd() * 2, 0.5, 0.3, 0xffffff, O_RISE)
          break
        }
        case 'seeker': {
          const sway = Math.sin(time * 9 + e.id)
          pool.sponge.put(trs(m, e.x, e.y - 0.12 + Math.abs(Math.sin(time * 11)) * 0.12, e.z, 0.06, e.yaw + sway * 0.16, Math.sin(time * 22) * 0.14, 1.15))
          this.shadow(e.x, e.y - 0.7, e.z, 2.2)
          // Its wake: foam behind, water thrown out to both sides.
          const fx = Math.sin(e.yaw)
          const fz = Math.cos(e.yaw)
          if (Math.random() < dt * 50) P.emit('foam', e.x - fx * 0.8 + rnd() * 0.5, e.y - 0.55, e.z - fz * 0.8 + rnd() * 0.5, rnd(), 0.2, rnd(), 0.6, 0.5 + Math.random() * 0.3, 0xfffbe0, O_FOAM)
          if (Math.random() < dt * 40) {
            const side = Math.random() < 0.5 ? 1 : -1
            P.emit('drop', e.x + fz * side * 0.5, e.y - 0.4, e.z - fx * side * 0.5, fz * side * 5 + fx * 6, 2.5 + Math.random() * 2, -fx * side * 5 + fz * 6, 0.4, 0.14, 0xdff3ff, O_FALL)
          }
          if (Math.random() < dt * 22) P.emit('streak', e.x - fx * 1.2 + rnd() * 0.8, e.y - 0.3 + Math.random() * 0.7, e.z - fz * 1.2 + rnd() * 0.8, fx * 12, 0, fz * 12, 0.18, 0.13, 0xffa53a)
          break
        }
        case 'hazard':
          this.hazard(e, s, race, time, dt)
          break
      }
    }
    for (let i = 0; i < pools.length; i++) pools[i].end()
    // Forget what has gone.
    const list = this.list
    for (let i = list.length - 1; i >= 0; i--) {
      if (list[i].seen !== this.frame) {
        this.states.delete(list[i].id)
        list[i] = list[list.length - 1]
        list.pop()
      }
    }
  }

  private box(e: Entity, s: ES, time: number, dt: number): void {
    const P = this.particles
    const pool = this.pool
    const there = e.a === 0 ? 1 : 0
    const y = e.y + 1.5 + Math.sin(time * 2.4 + e.id) * 0.16
    if (s.was === 1 && !there) {
      // Taken: it bursts like the bubble it is.
      for (let i = 0; i < 12; i++) P.emit('shard', e.x + rnd(), y + rnd(), e.z + rnd(), rnd() * 12, 2 + Math.random() * 7, rnd() * 12, 0.55, 0.18 + Math.random() * 0.14, BOX_TINTS[i % 4], O_FALL)
      for (let i = 0; i < 8; i++) P.emit('bubble', e.x + rnd(), y + rnd(), e.z + rnd(), rnd() * 6, 1 + Math.random() * 4, rnd() * 6, 0.7, 0.3 + Math.random() * 0.3, 0xffffff, O_RISE)
      P.emit('ring', e.x, y, e.z, 0, 0, 0, 0.3, 0.8, 0xbfeaff, O_RING)
      for (let i = 0; i < 5; i++) P.emit('glint', e.x + rnd() * 1.5, y + rnd() * 1.5, e.z + rnd() * 1.5, 0, 1, 0, 0.35, 0.7, 0xffe066)
    } else if (s.was === 0 && there) {
      // Back again, with a pop.
      P.emit('ring', e.x, y, e.z, 0, 0, 0, 0.3, 0.5, 0xffffff, O_RING)
      for (let i = 0; i < 4; i++) P.emit('glint', e.x + rnd() * 1.4, y + rnd() * 1.4, e.z + rnd() * 1.4, 0, 0.5, 0, 0.3, 0.5, 0xffffff)
    }
    s.was = there
    s.pop = there ? Math.min(1, s.pop + dt * 3.4) : 0
    if (!there) return
    const k = backOut(s.pop)
    const spin = time * 0.9 + e.id
    trs(base, e.x, y, e.z, Math.sin(time * 1.3 + e.id) * 0.14, spin, Math.cos(time * 1.1 + e.id * 2) * 0.14, k)
    pool.crate.put(base)
    pool.film.put(base)
    pool.token.put(trs(m, e.x, y, e.z, 0, -time * 3.1 + e.id, 0, k * 1.08))
    if (!s.hole) this.shadow(e.x, s.ground, e.z, 2.3 * k)
    if (Math.random() < dt * 1.4) P.emit('bubble', e.x + rnd() * 0.9, y + 0.5, e.z + rnd() * 0.9, rnd() * 0.5, 1.1, rnd() * 0.5, 0.9, 0.16 + Math.random() * 0.14, 0xffffff, O_RISE)
    if (Math.random() < dt * 0.9) P.emit('glint', e.x + rnd() * 1.3, y + rnd() * 1.3, e.z + rnd() * 1.3, 0, 0, 0, 0.3, 0.45, 0xfff2a8)
  }

  private hazard(e: Entity, s: ES, race: Race, time: number, dt: number): void {
    const P = this.particles
    const pool = this.pool
    const course = race.course
    const h = course.hazards[e.a]
    const kind: HazardKind = h.def.kind
    const on = e.c ? 1 : 0
    switch (kind) {
      case 'tumbleweed': {
        s.pop = on ? Math.min(1, s.pop + dt * 4) : Math.max(0, s.pop - dt * 4)
        if (s.pop <= 0) break
        course.sample(e.x, e.z, h.idx, g)
        pool.weed.put(trs(m, e.x, e.y + 0.3, e.z, s.dist * 0.95, s.yaw, e.id, s.pop))
        this.shadow(e.x, g.y, e.z, 2.6 * s.pop)
        // A puff each time it touches down.
        if (e.y - g.y < 0.95 && Math.random() < dt * 30) P.emit('smoke', e.x + rnd(), g.y + 0.2, e.z + rnd(), rnd() * 2, 0.8, rnd() * 2, 0.5, 0.7, this.dust, O_DUST)
        if (Math.random() < dt * 5) P.emit('shard', e.x, e.y + 0.3, e.z, rnd() * 3, 1 + Math.random() * 2, rnd() * 3, 0.5, 0.14, 0xa8854f, O_FALL)
        break
      }
      case 'cow': {
        // Walking over, or grazing at the roadside until it is time to walk back.
        const walk = s.dist * 2.3
        const grazing = !on
        const bob = grazing ? 0 : Math.abs(Math.sin(walk)) * 0.05
        trs(base, e.x, e.y + bob, e.z, 0, s.yaw, 0, 1.12)
        pool.cowBody.put(base)
        const nod = grazing ? 0.95 + Math.sin(time * 5 + e.id) * 0.06 : 0.12 + Math.sin(walk * 2) * 0.07
        pool.cowHead.put(m.multiplyMatrices(base, trs(m, 0, 1.52, 0.88, nod, grazing ? Math.sin(time * 0.7 + e.id) * 0.2 : 0, 0, 1)))
        for (let i = 0; i < 4; i++) {
          const front = i < 2
          const left = i % 2 === 0
          const swing = grazing ? 0 : Math.sin(walk + (front === left ? 0 : Math.PI)) * 0.5
          pool.cowLeg.put(m.multiplyMatrices(base, trs(m, left ? 0.26 : -0.26, 0.9, front ? 0.56 : -0.62, swing, 0, 0, 1)))
        }
        this.shadow(e.x, e.y, e.z, 3.4)
        if (!grazing && Math.random() < dt * 5) P.emit('smoke', e.x + rnd(), e.y + 0.15, e.z + rnd(), 0, 0.4, 0, 0.5, 0.5, this.dust, O_DUST)
        break
      }
      case 'prairiedog': {
        const up = e.vx
        pool.mound.put(trs(m, e.x, e.y, e.z, 0, e.id, 0, 1))
        if (up > 0.02) {
          // Stretches as it comes up, looks about once it is out.
          const stretch = 1 + (1 - up) * 0.25
          pool.dog.put(trs(m, e.x, e.y + 0.38 - 1.45 * (1 - up), e.z, 0, e.id + Math.sin(time * 2.2 + e.id) * 0.9 * up, Math.sin(time * 7 + e.id) * 0.04 * up, 1 / Math.sqrt(stretch), stretch, 1 / Math.sqrt(stretch)))
        }
        if (s.was === 0 && on) for (let i = 0; i < 7; i++) P.emit('chunk', e.x + rnd() * 0.6, e.y + 0.5, e.z + rnd() * 0.6, rnd() * 5, 2.5 + Math.random() * 3, rnd() * 5, 0.5, 0.12 + Math.random() * 0.1, 0x8a6638, O_FALL)
        s.was = on
        break
      }
      case 'rattler': {
        // The coil stays at the road's edge; the neck reaches in toward the middle.
        const side = (h.def.lat ?? 1) >= 0 ? 1 : -1
        course.at(h.idx, side * (course.hw[h.idx] - 0.4), out)
        const reach = e.vx
        // Its clock, as the rules keep it: it strikes over the middle of each cycle, and warns first.
        const period = Math.max(30, Math.round((h.def.period ?? 4) * 60))
        const t = ((race.tick + Math.round((h.def.phase ?? 0) * period)) % period) / period
        const warn = t > 0.32 && t <= 0.5 ? (t - 0.32) / 0.18 : 0
        const shake = warn > 0 || reach > 0 ? Math.sin(time * 70) * 0.07 : 0
        trs(base, out.x, out.y, out.z, 0, out.yaw - (side * Math.PI) / 2 + shake * 0.4, shake, 1)
        pool.coil.put(base)
        const rear = warn * 0.55 * (1 - Math.min(1, reach * 3))
        const len = 0.3 + reach * 4.0
        const tip = Math.sin(rear * 1.6) * 0.5
        pool.neck.put(m.multiplyMatrices(base, trs(m, 0, 0.5, 0, -rear * 1.6, 0, 0, 1, 1, len)))
        pool.snakeHead.put(m.multiplyMatrices(base, trs(m, 0, 0.5 + tip * len * 1.9, len * Math.cos(rear * 1.6), -rear * 0.6 - reach * 0.1, Math.sin(time * 3 + e.id) * 0.15 * (1 - reach), 0, 1.15)))
        break
      }
      case 'bat': {
        s.pop = on ? Math.min(1, s.pop + dt * 5) : Math.max(0, s.pop - dt * 5)
        if (s.pop <= 0) break
        course.sample(e.x, e.z, h.idx, g)
        const fx = Math.sin(s.yaw)
        const fz = Math.cos(s.yaw)
        // A leader and two that follow at its shoulders.
        for (let i = 0; i < 3; i++) {
          const back = i === 0 ? 0 : 1.5
          const side = i === 0 ? 0 : i === 1 ? 1.1 : -1.1
          const size = (i === 0 ? 1 : 0.72) * s.pop
          const bx = e.x - fx * back + fz * side
          const bz = e.z - fz * back - fx * side
          const flap = Math.sin(time * 24 + e.id + i * 2.1)
          const by = e.y + (i ? 0.35 : 0) + flap * -0.1
          trs(base, bx, by, bz, 0.1, s.yaw, 0, size)
          pool.batBody.put(base)
          pool.batWing.put(m.multiplyMatrices(base, trs(m, 0.14, 0.05, 0, 0, 0, flap * 0.75, 1)))
          // The other wing is this one turned over, not mirrored: a mirrored instance is lit from the wrong side.
          pool.batWing.put(m.multiplyMatrices(base, trs(m, -0.14, 0.05, 0, 0, 0, Math.PI - flap * 0.75, 1)))
          if (i === 0) this.shadow(bx, g.y, bz, 1.8 * s.pop)
        }
        break
      }
      case 'dustdevil': {
        // A funnel of rings, each as wide at its foot as the one below is at its top, swaying as it climbs.
        let r = 0.6
        for (let k = 0; k < 7; k++) {
          const lean = k * 0.13
          const a = time * 2.3 + k * 0.8 + e.id
          pool.devil.put(trs(m, e.x + Math.sin(a) * lean, e.y + 0.5 + k * 1.0, e.z + Math.cos(a * 1.3) * lean, 0, time * (10 - k * 0.7) + k, 0, r, 1.1, r))
          r /= DEVIL_TAPER
        }
        // Dust carried round it, and a skirt of it thrown out along the ground.
        if (Math.random() < dt * 44) {
          const an = Math.random() * 6.28
          const up = Math.random() * 6.5
          const rr = 0.6 + up * 0.32
          P.emit('smoke', e.x + Math.sin(an) * rr, e.y + up, e.z + Math.cos(an) * rr, Math.cos(an) * 7, 2.4, -Math.sin(an) * 7, 0.6, 0.9 + up * 0.12, this.dust, O_DUST)
        }
        if (Math.random() < dt * 22) {
          const an = Math.random() * 6.28
          P.emit('smoke', e.x + Math.sin(an) * 0.9, e.y + 0.25, e.z + Math.cos(an) * 0.9, Math.sin(an) * 4 + Math.cos(an) * 5, 0.5, Math.cos(an) * 4 - Math.sin(an) * 5, 0.7, 1.1, this.dust, O_DUST)
        }
        if (Math.random() < dt * 14) {
          const an = Math.random() * 6.28
          P.emit('shard', e.x + Math.sin(an) * 1.2, e.y + 0.3, e.z + Math.cos(an) * 1.2, Math.cos(an) * 8, 4 + Math.random() * 5, -Math.sin(an) * 8, 0.8, 0.16, 0x8a6a3c, O_FALL)
        }
        break
      }
      case 'snowman': {
        if (s.was === 1 && !on) {
          // Knocked to bits.
          for (let i = 0; i < 26; i++) P.emit('chunk', e.x + rnd() * 1.6, e.y + 0.5 + Math.random() * 3, e.z + rnd() * 1.6, rnd() * 14, 2 + Math.random() * 8, rnd() * 14, 0.8, 0.25 + Math.random() * 0.35, 0xffffff, O_FALL)
          for (let i = 0; i < 10; i++) P.emit('puff', e.x + rnd() * 2, e.y + 1 + Math.random() * 2, e.z + rnd() * 2, rnd() * 5, 1 + Math.random() * 2, rnd() * 5, 0.7, 1.6, 0xffffff, O_DUST)
          s.pop = 0
        } else if (s.was === 0 && on) {
          for (let i = 0; i < 8; i++) P.emit('puff', e.x + rnd() * 2, e.y + 0.4, e.z + rnd() * 2, rnd() * 3, 1.5, rnd() * 3, 0.6, 1.0, 0xffffff, O_DUST)
          s.pop = 0
        }
        s.was = on
        s.pop = Math.min(1, s.pop + dt * 3)
        const k = backOut(s.pop)
        if (on) pool.snowman.put(trs(m, e.x, e.y, e.z, 0, e.id * 2.3, Math.sin(time * 1.6 + e.id) * 0.03, 1 / Math.sqrt(0.4 + k * 0.6), 0.4 + k * 0.6, 1 / Math.sqrt(0.4 + k * 0.6)))
        else pool.snowPile.put(trs(m, e.x, e.y, e.z, 0, e.id * 2.3, 0, 0.6 + k * 0.4))
        this.shadow(e.x, e.y, e.z, on ? 3.2 : 2.6)
        break
      }
      default:
        break
    }
  }

  clear(): void {
    this.states.clear()
    this.list.length = 0
    for (const k in this.pool) {
      this.pool[k].begin()
      this.pool[k].end()
    }
  }

  dispose(): void {
    this.clear()
    for (const k in this.pool) this.pool[k].dispose()
    for (const k in this.geo) this.geo[k].dispose()
    for (const d of this.mats) d.dispose()
    for (const d of this.texs) d.dispose()
  }
}
