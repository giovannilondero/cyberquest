import type { Bullet, Enemy, Player, View } from '../game.ts'
import { HZ } from '../sim/catalog.ts'

// Presentation view between two simulation ticks.
//
// The renderer draws `lerp(a, b, alpha)` instead of the newest tick so motion is
// even on any refresh rate and under network jitter. Interpolated fields:
//   players  x, z, yaw (yaw along the shortest arc)
//   enemies  x, z, yaw
//   bullets  x, z
// Everything else (hp, flash, charge, guardian, loadout, events, tick, phase,
// expedition, the set of entities…) comes from `newest`, the last simulated tick,
// so HUD, audio and effects keep their per-tick behaviour. Entities follow
// `newest` too: something that died there is gone (its death effect was emitted
// on that tick), a body that spawned appears at its real position, and a bullet
// fired on the shown tick is walked back along its velocity to its muzzle. In
// co-op `newest` can run a few ticks ahead of `b`: bullets fired after `b` are not
// shown until the playout reaches them, bodies spawned after `b` stand at their
// newest position.
//
// Steady state allocates nothing: the output view, its arrays and every entity
// object are pooled and rewritten in place each frame. Consumers must treat the
// result as valid until the next `present` call only.

/** A body moving farther than this between two ticks teleported: show it at its new spot. Dashes peak below 0.7. */
export const SNAP_DISTANCE = 3
const SNAP2 = SNAP_DISTANCE * SNAP_DISTANCE
const DT = 1 / HZ

const presentations = new WeakSet<object>()
/** True for views produced by a presenter (positions already between ticks: do not extrapolate them again). */
export const isPresentation = (view: View) => presentations.has(view)

/** Allocation-free id → index table (open addressing, generation-stamped so a reset is O(1)). */
export class IdIndex {
  #keys = new Int32Array(2048)
  #values = new Int32Array(2048)
  #stamps = new Uint32Array(2048)
  #generation = 1
  #size = 0
  reset() {
    this.#size = 0
    if (++this.#generation === 0xffffffff) {
      this.#stamps.fill(0)
      this.#generation = 1
    }
  }
  set(id: number, index: number) {
    if ((this.#size + 1) * 2 > this.#keys.length) this.#grow()
    const mask = this.#keys.length - 1
    let slot = Math.imul(id, 0x9e3779b1) >>> 0
    for (;;) {
      slot &= mask
      if (this.#stamps[slot] !== this.#generation) {
        this.#stamps[slot] = this.#generation
        this.#keys[slot] = id
        this.#values[slot] = index
        this.#size++
        return
      }
      if (this.#keys[slot] === id) {
        this.#values[slot] = index
        return
      }
      slot++
    }
  }
  get(id: number): number {
    const mask = this.#keys.length - 1
    let slot = Math.imul(id, 0x9e3779b1) >>> 0
    for (;;) {
      slot &= mask
      if (this.#stamps[slot] !== this.#generation) return -1
      if (this.#keys[slot] === id) return this.#values[slot]!
      slot++
    }
  }
  #grow() {
    const keys = this.#keys,
      values = this.#values,
      stamps = this.#stamps,
      generation = this.#generation
    const size = keys.length * 2
    this.#keys = new Int32Array(size)
    this.#values = new Int32Array(size)
    this.#stamps = new Uint32Array(size)
    this.#generation = 1
    this.#size = 0
    for (let i = 0; i < keys.length; i++) if (stamps[i] === generation) this.set(keys[i]!, values[i]!)
  }
}

interface Indexed {
  view: View | undefined
  enemies: IdIndex
  bullets: IdIndex
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] }
/** Pooled enemy. Optional fields stay as keys (possibly undefined) to keep one object shape. */
interface EnemySlot extends Omit<Mutable<Enemy>, 'guardian' | 'frost'> {
  guardian: Enemy['guardian'] | undefined
  frost: number | undefined
}
type BulletSlot = Mutable<Bullet>
type ViewSlot = Omit<Mutable<View>, 'expedition'> & { expedition?: View['expedition'] }

function pilot(view: View, id: number) {
  for (const p of view.players) if (p.id === id) return p
  return undefined
}

const shortest = (from: number, to: number) => {
  let d = (to - from) % (Math.PI * 2)
  if (d > Math.PI) d -= Math.PI * 2
  else if (d < -Math.PI) d += Math.PI * 2
  return d
}

/** Body position at the presentation time: interpolated, or snapped when it teleported or just spawned. */
function body(
  out: { x: number; z: number; yaw: number },
  from: Player | Enemy | undefined,
  to: Player | Enemy,
  alpha: number,
) {
  if (!from || alpha >= 1 || (to.x - from.x) ** 2 + (to.z - from.z) ** 2 > SNAP2) {
    out.x = to.x
    out.z = to.z
    out.yaw = to.yaw
    return
  }
  out.x = from.x + (to.x - from.x) * alpha
  out.z = from.z + (to.z - from.z) * alpha
  out.yaw = from.yaw + shortest(from.yaw, to.yaw) * alpha
}

export function createPresenter() {
  const out: ViewSlot = {
    tick: 0,
    wave: 0,
    remaining: 0,
    phase: 'fight',
    draftSeconds: 0,
    players: [],
    enemies: [],
    bullets: [],
    events: [],
  }
  presentations.add(out)
  const players: Player[] = []
  const playerSources: (Player | undefined)[] = []
  const enemies: EnemySlot[] = []
  const bullets: BulletSlot[] = []
  const indexes: [Indexed, Indexed] = [
    { view: undefined, enemies: new IdIndex(), bullets: new IdIndex() },
    { view: undefined, enemies: new IdIndex(), bullets: new IdIndex() },
  ]
  let recent = 0
  // Matches of `newest` entities in `a` and `b`, recomputed only when one of the three views changes.
  let matchA = new Int32Array(256),
    matchB = new Int32Array(256)
  let keyA: View | undefined, keyB: View | undefined, keyN: View | undefined

  function index(view: View): Indexed {
    for (const entry of indexes) if (entry.view === view) return entry
    recent ^= 1
    const entry = indexes[recent]!
    entry.view = view
    entry.enemies.reset()
    entry.bullets.reset()
    for (let i = 0; i < view.enemies.length; i++) entry.enemies.set(view.enemies[i]!.id, i)
    for (let i = 0; i < view.bullets.length; i++) entry.bullets.set(view.bullets[i]!.id, i)
    return entry
  }

  function match(a: View | undefined, b: View, newest: View) {
    if (a === keyA && b === keyB && newest === keyN) return
    keyA = a
    keyB = b
    keyN = newest
    const count = newest.enemies.length + newest.bullets.length
    if (count > matchA.length) {
      matchA = new Int32Array(count * 2)
      matchB = new Int32Array(count * 2)
    }
    // Look up `b` first so the two-slot cache keeps it across the next tick, when it becomes `a`.
    const ib = newest === b ? undefined : index(b)
    const ia = a ? index(a) : undefined
    let k = 0
    for (const e of newest.enemies) {
      matchB[k] = ib ? ib.enemies.get(e.id) : k
      matchA[k++] = ia ? ia.enemies.get(e.id) : -1
    }
    const offset = newest.enemies.length
    for (const bullet of newest.bullets) {
      matchB[k] = ib ? ib.bullets.get(bullet.id) : k - offset
      matchA[k++] = ia ? ia.bullets.get(bullet.id) : -1
    }
  }

  function syncPlayer(i: number, source: Player): Player {
    let slot = players[i]
    if (!slot) slot = players[i] = { ...source }
    else if (playerSources[i] !== source) {
      // Optional keys come and go (poison, downedBy, gear…): mirror them exactly.
      for (const key in slot) if (!(key in source)) delete (slot as unknown as Record<string, unknown>)[key]
      Object.assign(slot, source)
    }
    playerSources[i] = source
    return slot
  }

  return {
    /**
     * Presentation view at `alpha` ∈ [0, 1] between ticks `a` and `b` (b = a + 1), with every
     * non-spatial field from `newest` (normally `b`; in co-op it can be a few ticks ahead).
     */
    present(a: View | undefined, b: View, alpha: number, newest: View = b): View {
      alpha = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha
      match(a, b, newest)
      out.tick = newest.tick
      out.wave = newest.wave
      out.remaining = newest.remaining
      out.phase = newest.phase
      out.draftSeconds = newest.draftSeconds
      out.events = newest.events
      if (newest.expedition) out.expedition = newest.expedition
      else if (out.expedition) delete out.expedition

      const shownPlayers = out.players
      shownPlayers.length = 0
      for (let i = 0; i < newest.players.length; i++) {
        const source = newest.players[i]!
        const slot = syncPlayer(i, source)
        const to = b === newest ? source : (pilot(b, source.id) ?? source)
        body(slot, a && pilot(a, source.id), to, alpha)
        shownPlayers.push(slot)
      }

      const shownEnemies = out.enemies
      const ne = newest.enemies.length
      for (let i = 0; i < ne; i++) {
        const source = newest.enemies[i]!
        const slot = (enemies[i] ??= { ...source, guardian: undefined, frost: undefined })
        slot.id = source.id
        slot.kind = source.kind
        slot.radius = source.radius
        slot.hp = source.hp
        slot.maxHp = source.maxHp
        slot.flash = source.flash
        slot.charge = source.charge
        slot.guardian = source.guardian
        slot.frost = source.frost
        const jb = matchB[i]!
        const ja = matchA[i]!
        if (jb < 0) body(slot, undefined, source, 1)
        else body(slot, ja < 0 ? undefined : a!.enemies[ja], b.enemies[jb]!, alpha)
        shownEnemies[i] = slot as unknown as Enemy
      }
      shownEnemies.length = ne

      const shownBullets = out.bullets
      let shown = 0
      for (let i = 0; i < newest.bullets.length; i++) {
        const jb = matchB[ne + i]!
        // Fired after the shown tick (co-op playout runs behind `newest`): not out of the barrel yet.
        if (jb < 0) continue
        const source = newest.bullets[i]!
        const to = b.bullets[jb]!
        const ja = matchA[ne + i]!
        const slot = (bullets[shown] ??= { ...source })
        slot.id = source.id
        slot.kind = source.kind
        slot.radius = source.radius
        slot.vx = source.vx
        slot.vz = source.vz
        const from = ja < 0 ? undefined : a!.bullets[ja]!
        if (from && (to.x - from.x) ** 2 + (to.z - from.z) ** 2 <= SNAP2 * 9) {
          slot.x = from.x + (to.x - from.x) * alpha
          slot.z = from.z + (to.z - from.z) * alpha
        } else if (from) {
          slot.x = to.x
          slot.z = to.z
        } else {
          // Fired on the shown tick: the simulation already moved it one step from the muzzle (or
          // the boss emitter). Walk it back along its velocity so it leaves the barrel on time.
          const back = (1 - alpha) * DT
          slot.x = to.x - to.vx * back
          slot.z = to.z - to.vz * back
        }
        shownBullets[shown++] = slot
      }
      shownBullets.length = shown
      return out as View
    },
  }
}
export type Presenter = ReturnType<typeof createPresenter>
