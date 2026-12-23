import { entry } from './entry.ts'
import { load } from './load.ts'
import { play } from './play.ts'
import { software } from './software.ts'
import type { Scenario } from './types.ts'

/** Every scenario, in run order. Adding one is a new file plus one line here. */
export const scenarios: Scenario[] = [load, entry, play, software]
