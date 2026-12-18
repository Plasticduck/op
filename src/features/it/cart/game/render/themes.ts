// What each part of Texas and New Mexico looks like: sky, light, ground, haze, what stands on
// the horizon and what blows through the air.
import type { ThemeId } from '../types'

export type Weather = 'none' | 'dust' | 'snow' | 'pollen'

/** The sky a theme is given: painted in render/skypaint.ts, hung and moved in render/backdrop.ts. */
export interface SkySpec {
  /** Which place's clouds, horizon and wildlife are painted. */
  scene: ThemeId
  /**
   * How high the sun is drawn, degrees (its bearing is sunDir's). The light keeps sunDir: a
   * sundown sun sits lower than its light. Under 0 it has set and only its glow is left.
   */
  sunAlt: number
  /** Its width, degrees. A real sun is half a degree; a drawn one wants more. */
  sunSize: number
  /** The light round the sun and on the horizon under it, and how far round and up it reaches (degrees). */
  glow: string
  glowSpan: [number, number]
  /** Clouds: the sunlit side, the body, the shaded side. */
  cloudLit: string
  cloudBody: string
  cloudShade: string
  /** Clouds on the far side of the sky from a low sun are multiplied by this. */
  cloudAway?: string
  /** Degrees a second the clouds drift. */
  drift: number
  /** 0 by day, up to 1 as the far side of the sky goes dark. */
  dusk?: number
  /** How many stars are out, 0 to 1. */
  stars?: number
  /** A moon: degrees round from the sun, degrees up, phase (0 new, 1 full), width in degrees. */
  moon?: { bearing: number; alt: number; phase: number; size: number }
  /** Blowing dust or snow along the horizon, 0 to 1. */
  haze?: number
}

export interface Theme {
  skyTop: string
  skyMid: string
  skyLow: string
  /** Haze colour: also the far-off ground. */
  fog: string
  fogNear: number
  fogFar: number
  sun: string
  /** Where the sun stands (a direction, not normalised). */
  sunDir: [number, number, number]
  sunPower: number
  skyLight: string
  groundLight: string
  ambient: number
  /** Rough ground beside the road, two tones that mottle together. */
  ground: string
  ground2: string
  shoulder: string
  road: string
  roadLine: string
  curbA: string
  curbB: string
  /** Height of the far hills, metres, and how wide they roll. */
  hills: number
  hillScale: number
  /** Tints of the far and the near horizon silhouettes. */
  far: string
  near: string
  clouds: number
  cloud: string
  weather: Weather
  /** Inside a cave on this track: haze and how much light is left. */
  caveFog?: string
  caveLight?: number
  water?: string
  /** Bare rock where the land breaks into a cliff. Left out, the land works it out from the ground's colour. */
  rock?: string
  /** Loose boulders, dark and light. Left out they take the horizon's tints, which suits red country but not a green bank or a dusk sky. */
  boulder?: [string, string]
  sky: SkySpec
}

export const THEMES: Record<ThemeId, Theme> = {
  // Lubbock: the South Plains. A huge blue sky with a band of dust low down, red-brown dirt, dry grass.
  plains: {
    skyTop: '#2a78d8',
    skyMid: '#6fb1ee',
    skyLow: '#e9dcc0',
    fog: '#e3d6b8',
    fogNear: 120,
    fogFar: 620,
    sun: '#fff4d6',
    sunDir: [0.5, 0.8, 0.35],
    sunPower: 2.2,
    skyLight: '#cfe2ff',
    groundLight: '#b08a5a',
    ambient: 1.25,
    ground: '#b58a54',
    ground2: '#a89a58',
    shoulder: '#c9a36b',
    road: '#5c5c66',
    roadLine: '#f3efe2',
    curbA: '#e23a34',
    curbB: '#f5f1e6',
    hills: 1,
    hillScale: 180,
    far: '#c9b78f',
    near: '#a48a5c',
    clouds: 9,
    cloud: '#ffffff',
    weather: 'dust',
    // A summer afternoon: cumulus building into towers, thunderheads far off over the Caprock.
    sky: { scene: 'plains', sunAlt: 33, sunSize: 4.5, glow: '#fff3d2', glowSpan: [46, 34], cloudLit: '#ffffff', cloudBody: '#f3f1ec', cloudShade: '#a7adbf', drift: 0.11, haze: 0.4 },
  },
  // Midland: the Permian Basin at sundown. Pumpjacks nodding against an orange sky, the Tall City's towers behind.
  oilpatch: {
    skyTop: '#27307e',
    skyMid: '#c7577a',
    skyLow: '#ffc267',
    fog: '#f0a868',
    fogNear: 110,
    fogFar: 560,
    sun: '#ffb35e',
    sunDir: [-0.75, 0.32, 0.3],
    sunPower: 2.4,
    skyLight: '#b9a3ff',
    groundLight: '#a85a3c',
    ambient: 1.15,
    ground: '#9c7448',
    ground2: '#86714a',
    shoulder: '#b08a5e',
    road: '#4c4a55',
    roadLine: '#ffe9b8',
    curbA: '#f2a03a',
    curbB: '#3b3a45',
    hills: 1.2,
    hillScale: 160,
    far: '#7a3f6c',
    near: '#3d2440',
    clouds: 7,
    cloud: '#ffb89a',
    weather: 'none',
    boulder: ['#6e5240', '#8f6f56'],
    // The sun a few degrees up, long streaks of cloud lit from underneath.
    sky: { scene: 'oilpatch', sunAlt: 5.5, sunSize: 7, glow: '#ffd070', glowSpan: [105, 30], cloudLit: '#ffd58a', cloudBody: '#ea7c88', cloudShade: '#6d4a90', cloudAway: '#a58fd2', drift: 0.07, dusk: 0.55 },
  },
  // Hobbs: the Llano Estacado's New Mexico side. Hard turquoise sky, pale sand, yucca and prickly pear.
  desert: {
    skyTop: '#1f8ad6',
    skyMid: '#62c3ec',
    skyLow: '#f7e8c4',
    fog: '#f1dfb6',
    fogNear: 130,
    fogFar: 640,
    sun: '#fffbe6',
    sunDir: [0.3, 0.9, -0.3],
    sunPower: 2.6,
    skyLight: '#d6f0ff',
    groundLight: '#d9a86a',
    ambient: 1.3,
    ground: '#dcbb7f',
    ground2: '#cf9c66',
    shoulder: '#e5c990',
    road: '#66636a',
    roadLine: '#fff6dc',
    curbA: '#2bb7b0',
    curbB: '#f7f0dc',
    hills: 5,
    hillScale: 140,
    far: '#d9a98a',
    near: '#b9774f',
    clouds: 4,
    cloud: '#ffffff',
    weather: 'dust',
    // A hard clear noon with thin cirrus very high up.
    sky: { scene: 'desert', sunAlt: 38, sunSize: 4.5, glow: '#ffffff', glowSpan: [40, 34], cloudLit: '#ffffff', cloudBody: '#f6f8fb', cloudShade: '#b9c6d6', drift: 0.05, haze: 0.3 },
  },
  // Waco: the Brazos. Green banks, live oaks, bluebonnets, a river under a suspension bridge.
  river: {
    skyTop: '#3d8fe6',
    skyMid: '#8cc4f4',
    skyLow: '#e4f3fb',
    fog: '#d3ead8',
    fogNear: 110,
    fogFar: 560,
    sun: '#fff6dd',
    sunDir: [0.45, 0.85, 0.25],
    sunPower: 2.3,
    skyLight: '#d9ecff',
    groundLight: '#5f8f4a',
    ambient: 1.25,
    ground: '#5f9c45',
    ground2: '#4f8a3c',
    shoulder: '#8fb35e',
    road: '#55575f',
    roadLine: '#f4f4ea',
    curbA: '#2e6fd9',
    curbB: '#f4f4ea',
    hills: 16,
    hillScale: 150,
    far: '#7fae8a',
    near: '#3f7a48',
    clouds: 10,
    cloud: '#ffffff',
    weather: 'pollen',
    water: '#3a86b4',
    // The Brazos cuts white limestone.
    rock: '#e2dac2',
    boulder: ['#c9c0a4', '#e4dcc4'],
    // A humid Central Texas morning: soft full cumulus, the sky pale low down.
    sky: { scene: 'river', sunAlt: 34, sunSize: 4.5, glow: '#fffbe8', glowSpan: [44, 34], cloudLit: '#ffffff', cloudBody: '#f0f4f8', cloudShade: '#9cb0c8', drift: 0.09 },
  },
  // Carlsbad: Chihuahuan desert foothills at dusk outside, the caverns inside.
  cavern: {
    skyTop: '#2a2466',
    skyMid: '#8a4f9c',
    skyLow: '#f2a57a',
    fog: '#b98a8a',
    fogNear: 100,
    fogFar: 520,
    sun: '#ffc48a',
    sunDir: [0.7, 0.4, -0.3],
    sunPower: 2.0,
    skyLight: '#b6a7ff',
    groundLight: '#8a5a4a',
    ambient: 1.15,
    ground: '#b58a66',
    ground2: '#9a7458',
    shoulder: '#c39a74',
    road: '#57525c',
    roadLine: '#ffe7c2',
    curbA: '#9b5de5',
    curbB: '#f2e9dc',
    hills: 10,
    hillScale: 110,
    far: '#6a4a8a',
    near: '#43305e',
    clouds: 5,
    cloud: '#f7b8a8',
    weather: 'none',
    boulder: ['#7a5c4a', '#9a765e'],
    caveFog: '#231a42',
    caveLight: 0.6,
    // Just after sundown: the Guadalupes against the afterglow, a thin moon, the first stars, the bats coming out.
    sky: { scene: 'cavern', sunAlt: -3, sunSize: 6, glow: '#ffae6c', glowSpan: [90, 24], cloudLit: '#9a7ab0', cloudBody: '#5b4a8a', cloudShade: '#ff9a72', cloudAway: '#8f86c8', drift: 0.05, dusk: 1, stars: 0.75, moon: { bearing: 40, alt: 16, phase: 0.17, size: 5.5 } },
  },
  // Big Spring: where the caprock breaks. Red mesas, cliffs, cedar scrub.
  mesa: {
    skyTop: '#2f7fdc',
    skyMid: '#7fbdf0',
    skyLow: '#f3dcc0',
    fog: '#e6c8a6',
    fogNear: 120,
    fogFar: 640,
    sun: '#fff0d0',
    sunDir: [-0.4, 0.75, 0.4],
    sunPower: 2.4,
    skyLight: '#d3e6ff',
    groundLight: '#b5643c',
    ambient: 1.2,
    ground: '#b9683e',
    ground2: '#a4744a',
    shoulder: '#cc8a5c',
    road: '#59565e',
    roadLine: '#fff2dc',
    curbA: '#d94f2b',
    curbB: '#f6ead6',
    hills: 14,
    hillScale: 100,
    far: '#c98a6a',
    near: '#a2553a',
    clouds: 7,
    cloud: '#ffffff',
    weather: 'none',
    // Afternoon over the breaks: scattered cumulus, one storm far off trailing rain.
    sky: { scene: 'mesa', sunAlt: 31, sunSize: 4.5, glow: '#fff1d6', glowSpan: [44, 32], cloudLit: '#ffffff', cloudBody: '#f4efe8', cloudShade: '#ab9fae', drift: 0.1 },
  },
  // Sweetwater: rolling ranch land under hundreds of wind turbines. Breezy and bright.
  windfarm: {
    skyTop: '#3586e0',
    skyMid: '#86c2f2',
    skyLow: '#e8f3f7',
    fog: '#dde9d8',
    fogNear: 120,
    fogFar: 640,
    sun: '#fffbe8',
    sunDir: [0.2, 0.85, 0.5],
    sunPower: 2.4,
    skyLight: '#dcecff',
    groundLight: '#9a9a4e',
    ambient: 1.3,
    ground: '#b8693f',
    ground2: '#a9a455',
    shoulder: '#c2b56e',
    road: '#5a5b63',
    roadLine: '#f6f4e8',
    curbA: '#f2c230',
    curbB: '#3d3d46',
    hills: 8,
    hillScale: 130,
    far: '#a9c0a4',
    near: '#7f9a5c',
    clouds: 14,
    cloud: '#ffffff',
    weather: 'pollen',
    boulder: ['#96684a', '#b98c68'],
    // A windy day: rows of small cumulus going over fast.
    sky: { scene: 'windfarm', sunAlt: 36, sunSize: 4.5, glow: '#ffffff', glowSpan: [42, 34], cloudLit: '#ffffff', cloudBody: '#f2f6fa', cloudShade: '#9fb2ca', drift: 0.32 },
  },
  // Dalhart: the top of the Panhandle in January. Snow on the plains, grain elevators, cattle.
  snow: {
    skyTop: '#7d97b8',
    skyMid: '#b4c5d8',
    skyLow: '#e9eef4',
    fog: '#e3e9f0',
    fogNear: 70,
    fogFar: 420,
    sun: '#f4f6ff',
    sunDir: [0.35, 0.7, 0.4],
    sunPower: 1.7,
    skyLight: '#e6efff',
    groundLight: '#b9c6d8',
    ambient: 1.55,
    ground: '#eef3f8',
    ground2: '#d6dfea',
    shoulder: '#dfe7ef',
    road: '#676c78',
    roadLine: '#fdfdfd',
    curbA: '#2e6fd9',
    curbB: '#f7f9fc',
    hills: 3,
    hillScale: 170,
    far: '#c4d0de',
    near: '#9fb0c4',
    clouds: 0,
    cloud: '#ffffff',
    weather: 'snow',
    // A heavy snow sky, the low January sun a pale disc behind it.
    sky: { scene: 'snow', sunAlt: 19, sunSize: 5, glow: '#ffffff', glowSpan: [50, 30], cloudLit: '#d5dce6', cloudBody: '#97a4b8', cloudShade: '#5f6c84', drift: 0.06, haze: 0.9 },
  },
  // The battle arenas: a Mighty Wash lot in the evening, lamps on.
  lot: {
    skyTop: '#1d2a6e',
    skyMid: '#6a5aa8',
    skyLow: '#f5a878',
    fog: '#a98aa0',
    fogNear: 90,
    fogFar: 420,
    sun: '#ffd0a0',
    sunDir: [-0.6, 0.45, 0.4],
    sunPower: 2.0,
    skyLight: '#c9c0ff',
    groundLight: '#6a6070',
    ambient: 1.35,
    ground: '#8a8f6a',
    ground2: '#7c8a5c',
    shoulder: '#9a9aa2',
    road: '#55545e',
    roadLine: '#f7e9a8',
    curbA: '#e23a34',
    curbB: '#f5f1e6',
    hills: 4,
    hillScale: 120,
    far: '#6a5a8a',
    near: '#3f3a5e',
    clouds: 6,
    cloud: '#ffc0a8',
    weather: 'none',
    boulder: ['#5e5a58', '#7a7470'],
    // Evening in town: the afterglow one way, a full moon coming up the other, lights on.
    sky: { scene: 'lot', sunAlt: -2, sunSize: 6, glow: '#ffb47a', glowSpan: [88, 24], cloudLit: '#b08ab4', cloudBody: '#5d5596', cloudShade: '#ffa27a', cloudAway: '#8c8fd0', drift: 0.06, dusk: 0.85, stars: 0.45, moon: { bearing: 152, alt: 17, phase: 0.97, size: 6.5 } },
  },
}
