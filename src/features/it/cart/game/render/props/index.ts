// Every prop that lives in a file of its own, by its full name: '<file>.<name>'.
import type { PropBuilder } from '../propkit'
import { PROPS as town } from './town'
import { PROPS as side } from './side'
import { PROPS as lubbock } from './lubbock'
import { PROPS as midland } from './midland'
import { PROPS as hobbs } from './hobbs'
import { PROPS as waco } from './waco'
import { PROPS as carlsbad } from './carlsbad'
import { PROPS as bigspring } from './bigspring'
import { PROPS as sweetwater } from './sweetwater'
import { PROPS as dalhart } from './dalhart'
import { PROPS as arena } from './arena'

const SETS: Record<string, Record<string, PropBuilder>> = { town, side, lubbock, midland, hobbs, waco, carlsbad, bigspring, sweetwater, dalhart, arena }

export const REGISTRY: Record<string, PropBuilder> = {}
for (const file in SETS) for (const name in SETS[file]) REGISTRY[`${file}.${name}`] = SETS[file][name]
