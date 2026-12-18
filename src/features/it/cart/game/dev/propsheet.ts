// Dev only: every prop on a contact sheet, each in a cell of its own with its name, its size
// and what it costs. http://localhost:<port>/dev/cart.html?view=props   (scripts/cart/props-sheet.mjs
// photographs the pages).
//
//   set=all|base|town|side|<file>   which props (default all; base is the plain-named set in props.ts)
//   only=town.diner,windmill        just these (or match=<text> for every name containing it)
//   page=<n>  cols=4  rows=3        the page, and how many cells it has
//   theme=plains|oilpatch|...       the light they stand in (oilpatch, cavern and lot are dusk: windows lit)
//   az=28 el=14                     where the camera stands: degrees round from the prop's front, and up
//   text=<words>  seed=<n>  scale=<n>   handed to every prop on the page (default: each prop's own sample text)
//   side=1|-1  halfw=9  off=<m>     the road they are told they stand beside
//   noroad=1                        tell them there is no road, as in a battle arena
//   slope=<rise per metre>          tilt the ground about each prop's origin (0.12 is a steep hillside), rising
//                                   toward +x: shows what a prop looks like where the land is not level
//   road=1                          draw that road under every prop (it is always drawn under the ones that span it)
//   table=1                         build every prop once, measure it, and draw nothing: for PROPS.md
//   street=1                        instead of the sheet: the same props standing down both sides of a
//                                   straight road in one sink, as on a track, seen from a kart.
//                                   at=<m> where the kart is, eye=<m> lane=<m> gap=<m between props>,
//                                   repeat=<n> to stand each prop n times in a row (rails, power lines).
//                                   window.__props.street: length, placed, drive(x) -> { calls, triangles }
//
// window.__props: ready, names (all that match), pages, list (this page: name, tris, calls, box, warn),
//   table (with table=1: every prop), advance(seconds) to run the moving ones forward.
import { AmbientLight, Box3, BoxGeometry, Color, DirectionalLight, Fog, GridHelper, Group, HemisphereLight, Mesh, MeshBasicMaterial, MeshLambertMaterial, PerspectiveCamera, PlaneGeometry, Scene, SRGBColorSpace, TextureLoader, Vector3, WebGLRenderer } from 'three'
import type { Object3D, Texture } from 'three'
import { BASE_PROPS, addProp, finishProps, newPropSink } from '../render/props'
import type { PropSink } from '../render/props'
import { REGISTRY } from '../render/props/index'
import { THEMES } from '../render/themes'
import type { PropKind, ThemeId } from '../types'

/** What the sheet hands a prop when the address gives nothing: words that suit it, and whether to draw the road. */
const SAMPLE: Record<string, { text?: string; road?: boolean; off?: number; az?: number; follow?: boolean }> = {
  'side.blimp': { follow: true },
  'side.crop_duster': { follow: true },
  'side.balloon': { follow: true },
  watertower: { text: 'LUBBOCK' },
  sign: { text: 'PRAIRIE DOG TOWN' },
  shop: { text: 'FEED & SEED' },
  'town.storefront': { text: 'HARDWARE' },
  'town.storefront_row': { text: 'HARDWARE|CAFE|DRUGS|BOOTS' },
  'town.gas_station': { text: 'STAR FUEL' },
  'town.diner': { text: 'CACTUS CAFE' },
  'town.drive_in': { text: 'SODA STOP' },
  'town.motel': { text: 'PLAINSMAN' },
  'town.courthouse': { text: 'HOWARD COUNTY' },
  'town.school': { text: 'DALHART HIGH' },
  'town.bank': { text: 'WEST TEXAS BANK' },
  'town.fire_station': { text: 'HOBBS FIRE' },
  'town.feed_store': { text: 'RANCH SUPPLY' },
  'town.coop': { text: 'PLAINS CO-OP' },
  'town.strip_mall': { text: 'SUNSET PLAZA' },
  'town.car_lot': { text: 'BIG COUNTRY AUTO' },
  'town.adobe_shop': { text: 'TRADING POST' },
  'town.stadium': { text: 'BULLDOGS' },
  'town.water_tower_ball': { text: 'HOBBS' },
  'town.water_tower_legs': { text: 'SWEETWATER' },
  'town.water_tower_stand': { text: 'WACO' },
  'town.water_tower_old': { text: 'DALHART' },
  'town.overpass': { road: true, off: 6, text: 'LOOP 289', az: -38 },
  'town.theater': { text: 'RITZ' },
  'town.hotel': { text: 'SETTLES' },
  'town.welcome_sign': { text: 'BIG SPRING' },
  'town.office_tower': { text: 'PETROLEUM' },
  'town.warehouse': { text: 'WEST TEX SUPPLY' },
  'town.depot': { text: 'SWEETWATER' },
  'side.banner': { road: true, off: 3, text: 'MIGHTY KART', az: -38 },
  'side.start_gantry': { road: true, off: 3, text: 'MIGHTY KART', az: -38 },
  'side.arch_inflatable': { road: true, off: 3, az: -38 },
  'side.guide_gantry': { road: true, off: 3, text: 'MIDLAND|ODESSA', az: -38 },
  'side.bunting': { road: true, off: 3 },
  'side.traffic_light': { road: true, off: 2, text: 'BROADWAY', az: -38 },
  'side.traffic_signal_span': { road: true, off: 3, az: -38 },
  'side.arrow_left': { off: 4, az: -12 },
  'side.arrow_right': { off: 4, az: -12 },
  'side.chevron_left': { az: -20 },
  'side.chevron_right': { az: -20 },
  'side.distance_board': { text: '200', az: -62 },
  'side.speed_limit': { text: '55', az: -62 },
  'side.warning_sign': { text: 'JUMP', az: -62 },
  'side.stop_sign': { az: -62 },
  'side.guide_sign': { text: 'LUBBOCK 12\nSLATON 28', az: -62 },
  'side.city_limit': { text: 'HOBBS\nPOP 40,508', az: -62 },
  'side.route_shield': { text: '84', az: -62 },
  'side.mile_marker': { text: '289', az: -62 },
  'side.railroad_crossing': { az: -62 },
  'side.historical_marker': { az: -40 },
  'side.timing_tower': { text: 'LUBBOCK', az: -30 },
  'side.wash_pylon': { az: -62 },
  'side.wash_queue': { az: -20 },
  'side.flagpole': { text: 'TX' },
  'side.ranch_gate': { text: 'ROCKING M' },
  'side.train': { text: 'WEST TEXAS & PACIFIC', follow: true },
  'side.tent': { text: 'MERCH' },
}

interface Row {
  name: string
  /** Triangles in all, and how many meshes of its own it needs beyond the shared ones. */
  tris: number
  calls: number
  /** Its box in its own space, metres. */
  min: [number, number, number]
  max: [number, number, number]
  /** Shapes in the shared meshes: sign faces, logos, swaying vertices. */
  signs: number
  logos: number
  wave: number
  animated: number
  warn: string
}

function meshes(root: Object3D): Mesh[] {
  const out: Mesh[] = []
  root.traverse((o) => {
    if ((o as Mesh).isMesh) out.push(o as Mesh)
  })
  return out
}

function triangles(m: Mesh): number {
  const g = m.geometry
  const idx = g.getIndex()
  return (idx ? idx.count : g.getAttribute('position').count) / 3
}

const r1 = (v: number) => Math.round(v * 10) / 10

export async function startPropSheet(root: HTMLElement, q: URLSearchParams): Promise<void> {
  const themeId = (q.get('theme') ?? 'plains') as ThemeId
  const theme = THEMES[themeId] ?? THEMES.plains
  const logo: Texture | null = await new TextureLoader()
    .loadAsync('/mighty-wash-logo.png')
    .then((t) => {
      t.colorSpace = SRGBColorSpace
      t.anisotropy = 4
      return t
    })
    .catch(() => null)

  const set = q.get('set') ?? 'all'
  const only = (q.get('only') ?? '').split(',').filter(Boolean)
  const match = q.get('match')
  const every: string[] = [...BASE_PROPS, ...Object.keys(REGISTRY)]
  const names = every.filter((n) => {
    if (only.length) return only.includes(n)
    if (match) return n.includes(match)
    if (set === 'all') return true
    if (set === 'base') return !n.includes('.')
    return n.startsWith(`${set}.`)
  })
  const cols = Number(q.get('cols') ?? 4)
  const rows = Number(q.get('rows') ?? 3)
  const per = cols * rows
  const pageNo = Number(q.get('page') ?? 0)
  const pages = Math.max(1, Math.ceil(names.length / per))
  const halfW = Number(q.get('halfw') ?? 9)
  const side = Number(q.get('side') ?? 1) < 0 ? -1 : 1
  const scale = Number(q.get('scale') ?? 1)
  const seed = Number(q.get('seed') ?? 0)

  const warnings: string[] = []
  const realWarn = console.warn
  console.warn = (...a: unknown[]) => {
    warnings.push(a.map(String).join(' '))
    realWarn(...a)
  }

  /** One prop alone in a sink of its own, measured. */
  const build = (name: string): { sink: PropSink; row: Row; off: number } => {
    const sample = SAMPLE[name] ?? {}
    const off = Number(q.get('off') ?? sample.off ?? 14)
    const sink = newPropSink(theme, logo)
    const before = warnings.length
    let threw = ''
    try {
      addProp(sink, name as PropKind, 0, 0, 0, 0, scale, q.get('text') ?? sample.text, seed, q.get('noroad') === '1' ? null : { halfW, off, side })
    } catch (err) {
      threw = `threw: ${err instanceof Error ? err.message : String(err)}`
      console.error(`[props] ${name} ${threw}`)
    }
    const own = meshes(sink.group).length
    finishProps(sink)
    sink.group.updateMatrixWorld(true)
    const all = meshes(sink.group)
    // Its size is what stands ABOVE the ground: footings run on under it (propkit's FOOT), often
    // wider than what shows, so each triangle is cut off at y = 0 before it is measured.
    const box = new Box3()
    const tri = [new Vector3(), new Vector3(), new Vector3()]
    const cut = new Vector3()
    for (const m of all) {
      m.geometry.computeBoundingBox()
      const pos = m.geometry.getAttribute('position')
      const idx = m.geometry.getIndex()
      const n = idx ? idx.count : pos.count
      for (let i = 0; i + 2 < n; i += 3) {
        for (let k = 0; k < 3; k++) tri[k].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(m.matrixWorld)
        for (let k = 0; k < 3; k++) {
          const a = tri[k]
          const b = tri[(k + 1) % 3]
          if (a.y >= 0) box.expandByPoint(a)
          if (a.y < 0 !== b.y < 0) box.expandByPoint(cut.lerpVectors(a, b, a.y / (a.y - b.y)))
        }
      }
    }
    if (box.isEmpty()) box.set(new Vector3(-1, 0, -1), new Vector3(1, 1, 1))
    const row: Row = {
      name,
      tris: Math.round(all.reduce((n, m) => n + triangles(m), 0)),
      calls: own,
      min: [r1(box.min.x), r1(box.min.y), r1(box.min.z)],
      max: [r1(box.max.x), r1(box.max.y), r1(box.max.z)],
      signs: sink.signs ? sink.signs.pages.reduce((n, p) => n + p.quads.count, 0) : 0,
      logos: sink.logos?.count ?? 0,
      wave: sink.wave ? sink.wave.count / 3 : 0,
      // The one update that drives the swaying mesh is not the prop's own.
      animated: sink.animated.length - (sink.wave?.count ? 1 : 0),
      warn: [threw, ...warnings.slice(before)].filter(Boolean).join('; '),
    }
    return { sink, row, off }
  }
  const drop = (sink: PropSink) => {
    for (const d of sink.disposables) d.dispose()
  }

  const api = {
    ready: false,
    names,
    pages,
    list: [] as Row[],
    table: [] as Row[],
    advance: (() => {}) as (seconds: number) => void,
  }
  ;(window as unknown as { __props: typeof api }).__props = api

  if (q.get('table') === '1') {
    for (const n of names) {
      const { sink, row } = build(n)
      api.table.push(row)
      drop(sink)
    }
    const pre = document.createElement('pre')
    pre.style.cssText = 'color:#dfe6f0;font:12px/1.4 monospace;padding:12px;margin:0;height:100%;overflow:auto;box-sizing:border-box'
    pre.textContent = api.table.map((t) => `${t.name.padEnd(30)} ${String(t.tris).padStart(6)} tris  ${t.calls} calls  ${t.max[0] - t.min[0]} x ${t.max[2] - t.min[2]} x ${t.max[1]}  ${t.warn}`).join('\n')
    root.appendChild(pre)
    api.ready = true
    return
  }

  const canvas = document.createElement('canvas')
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block'
  root.appendChild(canvas)
  const renderer = new WebGLRenderer({ canvas, antialias: true })
  renderer.outputColorSpace = SRGBColorSpace

  if (q.get('street') === '1') {
    // The props as a driver meets them: all in one sink as on a track, standing down both sides
    // of a straight road, seen from a kart. The cars drive toward +x; the left side is -z.
    const sink = newPropSink(theme, logo)
    const scene = new Scene()
    scene.background = new Color(theme.skyLow)
    scene.fog = new Fog(theme.fog, theme.fogNear, theme.fogFar)
    const sun = new DirectionalLight(theme.sun, theme.sunPower)
    sun.position.set(...theme.sunDir).normalize().multiplyScalar(100)
    scene.add(new HemisphereLight(theme.skyLight, theme.groundLight, theme.ambient), sun)
    const ground = new Mesh(new PlaneGeometry(6000, 6000), new MeshLambertMaterial({ color: theme.ground }))
    ground.rotation.x = -Math.PI / 2
    ground.position.y = -0.05
    const roadMesh = new Mesh(new PlaneGeometry(6000, halfW * 2), new MeshLambertMaterial({ color: theme.road }))
    roadMesh.rotation.x = -Math.PI / 2
    const line = new Mesh(new PlaneGeometry(6000, 0.3), new MeshBasicMaterial({ color: theme.roadLine }))
    line.rotation.x = -Math.PI / 2
    line.position.y = 0.02
    scene.add(ground, roadMesh, line)
    const gap = Number(q.get('gap') ?? 5)
    const cursor = { 1: 10, [-1]: 10 } as Record<number, number>
    let n = 0
    const placed: { name: string; x: number; side: number }[] = []
    const repeat = Math.max(1, Number(q.get('repeat') ?? 1))
    for (const name of names.flatMap((nm) => Array.from({ length: repeat }, () => nm))) {
      const { sink: scratch, row } = build(name)
      drop(scratch)
      if (row.warn) api.list.push(row)
      const sample = SAMPLE[name] ?? {}
      const spans = !!sample.road
      // One on the left, the next on the right; a run of the same prop (repeat) stays on one side.
      const s = spans ? 1 : Math.floor(n++ / repeat) % 2 ? -1 : 1
      const w = row.max[0] - row.min[0]
      const off = Number(q.get('off') ?? sample.off ?? Math.max(4, row.max[2] + 2.5))
      // Its own +x runs with the road on the left side and against it on the right.
      const x = (spans ? Math.max(cursor[1], cursor[-1]) : cursor[s]) + (s > 0 ? -row.min[0] : row.max[0])
      addProp(sink, name as PropKind, x, 0, -s * (halfW + off), s > 0 ? 0 : Math.PI, scale, q.get('text') ?? sample.text, seed + n, { halfW, off, side: s as 1 | -1 })
      placed.push({ name, x, side: s })
      if (spans) cursor[1] = cursor[-1] = x + 14
      else cursor[s] += w + gap
    }
    finishProps(sink)
    scene.add(sink.group)
    const camera = new PerspectiveCamera(64, 16 / 9, 0.3, 2400)
    const length = Math.max(cursor[1], cursor[-1])
    let at = Number(q.get('at') ?? 0)
    let time = 0
    const frame = () => {
      const W = root.clientWidth
      const H = root.clientHeight
      renderer.setSize(W, H, false)
      camera.aspect = W / H
      camera.updateProjectionMatrix()
      camera.position.set(at, Number(q.get('eye') ?? 2.6), Number(q.get('lane') ?? 0))
      camera.lookAt(at + 30, 2.2, Number(q.get('lane') ?? 0))
      renderer.render(scene, camera)
    }
    const street = {
      length,
      placed,
      /** How many 1024 px sheets the words and painted faces took: a draw call each. */
      sheets: sink.signs?.pages.length ?? 0,
      drive(x: number) {
        at = x
        for (let t = 0; t < 0.5; t += 1 / 30) {
          time += 1 / 30
          for (const a of sink.animated) a.update(time, 1 / 30)
        }
        frame()
        return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles }
      },
    }
    Object.assign(api, { street })
    const loopStreet = () => {
      if (q.get('manual') !== '1') {
        time += 1 / 60
        for (const a of sink.animated) a.update(time, 1 / 60)
        frame()
      }
      api.ready = true
      requestAnimationFrame(loopStreet)
    }
    frame()
    requestAnimationFrame(loopStreet)
    return
  }

  renderer.setScissorTest(true)
  renderer.autoClear = false
  const scene = new Scene()
  const hemi = new HemisphereLight(theme.skyLight, theme.groundLight, theme.ambient)
  const sun = new DirectionalLight(theme.sun, theme.sunPower)
  sun.position.set(...theme.sunDir).normalize().multiplyScalar(100)
  scene.add(hemi, sun, new AmbientLight('#ffffff', 0.05))
  const ground = new Mesh(new PlaneGeometry(4000, 4000), new MeshLambertMaterial({ color: theme.ground }))
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.03
  // A line every 5 m.
  const grid = new GridHelper(1000, 200, new Color(theme.ground).multiplyScalar(0.72), new Color(theme.ground).multiplyScalar(0.86))
  grid.position.y = -0.01
  const land = new Group()
  land.add(ground, grid)
  land.rotation.z = Math.atan(Number(q.get('slope') ?? 0))
  scene.add(land)
  const roadMat = new MeshLambertMaterial({ color: theme.road })
  const lineMat = new MeshBasicMaterial({ color: theme.roadLine })
  const stickMat = new MeshBasicMaterial({ color: '#ff2e88' })
  const stickGeo = new BoxGeometry(0.5, 1.8, 0.5)
  const unitPlane = new PlaneGeometry(1, 1)

  const here = names.slice(pageNo * per, pageNo * per + per)
  const azAll = q.get('az')
  const cells: { group: Group; row: Row; box: Box3; sink: PropSink; az: number; follow: Mesh[] }[] = []
  for (const name of here) {
    const { sink, row, off } = build(name)
    const group = new Group()
    group.add(sink.group)
    const box = new Box3(new Vector3(...row.min), new Vector3(...row.max))
    // Something 1.8 m tall beside it, to judge its size by: about a kart with its driver.
    const az = (Number(azAll ?? SAMPLE[name]?.az ?? 28) * Math.PI) / 180
    const stick = new Mesh(stickGeo, stickMat)
    // On the far side from the camera, so it never hides the prop.
    if (az < 0) stick.position.set(box.max.x + 1.2, 0.9, Math.min(box.max.z, off) - 0.4)
    else stick.position.set(box.min.x - 1.2, 0.9, Math.min(box.max.z, off) + 0.4)
    group.add(stick)
    const own = meshes(sink.group).filter((m) => m.material === sink.partMat)
    if (q.get('road') === '1' || SAMPLE[name]?.road) {
      const strip = new Mesh(unitPlane, roadMat)
      strip.rotation.x = -Math.PI / 2
      strip.scale.set(140, halfW * 2, 1)
      strip.position.set(0, 0.0, off + halfW)
      const mid = new Mesh(unitPlane, lineMat)
      mid.rotation.x = -Math.PI / 2
      mid.scale.set(140, 0.3, 1)
      mid.position.set(0, 0.02, off + halfW)
      // An arrow head on the centre line: the way the cars go.
      const head = new Mesh(unitPlane, lineMat)
      head.rotation.x = -Math.PI / 2
      head.rotation.z = Math.PI / 4
      head.scale.set(2.2, 2.2, 1)
      head.position.set(side * 10, 0.02, off + halfW)
      group.add(strip, mid, head)
      box.expandByPoint(new Vector3(0, 0, off + halfW * 2))
    }
    group.visible = false
    scene.add(group)
    cells.push({ group, row, box, sink, az, follow: SAMPLE[name]?.follow ? own : [] })
    api.list.push(row)
  }

  // The names, sizes and costs, as HTML over the picture.
  const labels: HTMLDivElement[] = cells.map(({ row }) => {
    const d = document.createElement('div')
    const w = r1(row.max[0] - row.min[0])
    const dp = r1(row.max[2] - row.min[2])
    d.style.cssText = 'position:absolute;box-sizing:border-box;padding:4px 8px;font:600 13px/1.25 system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000,0 0 3px #000;pointer-events:none;display:flex;flex-direction:column;justify-content:flex-end;border:1px solid rgba(0,0,0,0.35)'
    const extra = [row.calls ? `+${row.calls} draw` : '', row.wave ? 'sways' : '', row.animated ? 'moves' : ''].filter(Boolean).join(' · ')
    d.innerHTML = `<div style="font-size:15px">${row.name}</div><div style="font-weight:500">${w} x ${dp} x ${r1(row.max[1])} m · ${row.tris} tris${extra ? ` · ${extra}` : ''}</div><div style="font-weight:500">front ${row.max[2]} · back ${-row.min[2]}${row.warn ? ` · <span style="color:#ff6a6a">${row.warn}</span>` : ''}</div>`
    root.appendChild(d)
    return d
  })
  const foot = document.createElement('div')
  foot.style.cssText = 'position:absolute;right:8px;top:6px;font:600 13px system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px #000'
  foot.textContent = `${set}${only.length ? ` (${only.length})` : ''} · page ${pageNo + 1} of ${pages} · ${themeId} · the pink post is 1.8 m`
  root.appendChild(foot)

  const camera = new PerspectiveCamera(32, 1, 0.5, 4000)
  const el = (Number(q.get('el') ?? 14) * Math.PI) / 180
  const centre = new Vector3()
  const size = new Vector3()
  const tmpBox = new Box3()
  const sky = new Color(theme.skyMid)
  let time = 0

  const draw = () => {
    const W = root.clientWidth
    const H = root.clientHeight
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.setSize(W, H, false)
    const cw = W / cols
    const ch = H / rows
    renderer.setViewport(0, 0, W, H)
    renderer.setScissor(0, 0, W, H)
    renderer.setClearColor('#10131a')
    renderer.clear()
    cells.forEach((cell, i) => {
      const cx = (i % cols) * cw
      const cy = Math.floor(i / cols) * ch
      labels[i].style.left = `${cx}px`
      labels[i].style.top = `${cy}px`
      labels[i].style.width = `${cw}px`
      labels[i].style.height = `${ch}px`
      renderer.setViewport(cx, H - cy - ch, cw, ch)
      renderer.setScissor(cx, H - cy - ch, cw, ch)
      renderer.setClearColor(sky)
      renderer.clear()
      // A prop that travels (a blimp, a train) is framed where its moving part is now.
      if (cell.follow.length) {
        cell.box.makeEmpty()
        for (const m of cell.follow) {
          m.updateMatrixWorld(true)
          cell.box.union(tmpBox.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld))
        }
      }
      cell.box.getCenter(centre)
      cell.box.getSize(size)
      const radius = Math.max(1.2, size.length() / 2)
      const az = cell.az
      camera.aspect = cw / ch
      // Room left under it for the label.
      const fit = (radius * 1.22) / Math.sin(((camera.fov / 2) * Math.PI) / 180) / Math.min(1, camera.aspect)
      camera.position.set(centre.x + Math.sin(az) * Math.cos(el) * fit, centre.y + Math.sin(el) * fit, centre.z + Math.cos(az) * Math.cos(el) * fit)
      if (camera.position.y < 0.4) camera.position.y = 0.4
      camera.lookAt(centre.x, centre.y - radius * 0.16, centre.z)
      camera.updateProjectionMatrix()
      cell.group.visible = true
      renderer.render(scene, camera)
      cell.group.visible = false
    })
  }

  const run = (dt: number) => {
    time += dt
    for (const cell of cells) for (const a of cell.sink.animated) a.update(time, dt)
  }
  api.advance = (seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 30) run(1 / 30)
    draw()
  }
  window.addEventListener('resize', draw)
  const manual = q.get('manual') === '1'
  let last = performance.now()
  const loop = (now: number) => {
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    if (!manual) run(dt)
    draw()
    api.ready = true
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)
}
