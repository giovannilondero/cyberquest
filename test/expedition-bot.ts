import { distanceField, route, tile } from '../src/route.ts'
import { neutral, type Command, type Enemy, type Loadout, type Player, type View } from '../src/game.ts'
import { TILE, type Gate, type Mission, type Objective, type Point } from '../src/mission.ts'
import { createSimulation } from '../src/sim/index.ts'
import { HZ, PLAYER_RADIUS } from '../src/sim/catalog.ts'
import { Terrain } from '../src/sim/terrain.ts'

// Campaign autopilot. It plays through the same Command stream a human sends and
// only reads the public View plus the immutable mission grid (which the renderer
// also has). Route: BFS over the grid to the nearest unfinished objective, shoot
// any live gate on the way, then walk into the boss trigger and kill the boss.

/** A sturdy, high damage build: guns rifle, shotgun, arc, missile. */
export const botLoadout: Loadout = { role: 'engineer', armor: 'heavy', legs: 'tracks', guns: [0, 1, 6, 7] }

/** Player-to-objective distance that counts, from src/sim/expedition.ts. */
const REACH: Record<Objective['kind'], number> = { hack: 3, defend: 5, destroy: 1.65 }
/** Distance to stand from a destroy target or gate while shooting it. */
const FIRING_RANGE = 6
/** The boss spawns once a pilot is this close to its marker during the hunt. */
const BOSS_TRIGGER = 13
/** Enemies further than this are ignored while travelling. */
const ENGAGE = 18
/** Tiles the bot will walk off its route to pick up gear. */
const GEAR_DETOUR = 4
/** Swept radius for "can I walk straight there", a bit under the pilot so wall contact does not count. */
const SWEEP = PLAYER_RADIUS * 0.8
/** Weapon slots of `botLoadout.guns`. */
const RIFLE = 0,
  SHOTGUN = 1,
  ARC = 2,
  MISSILE = 3

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z)
const yawTo = (from: Point, to: Point) => Math.atan2(to.x - from.x, to.z - from.z)

/** What the bot is heading for this tick. */
type Goal = { kind: 'objective'; at: Objective } | { kind: 'boss'; at: Point } | { kind: 'drop'; at: Point }

/** Steering decision: where to move and, optionally, a static thing to shoot. */
interface Plan {
  move: Point | undefined
  shoot?: Point
}

export type Bot = (view: View, id: number) => Command

/** Builds a stateful autopilot for one pilot on `mission`. One bot per pilot. */
export function expeditionBot(mission: Mission): Bot {
  // A private Terrain copy answers line-of-sight questions; its gates mirror the View.
  const terrain = new Terrain(mission)
  const fields = new Map<string, number[][]>()
  const fieldTo = (p: Point) => {
    const key = `${tile(p.x)},${tile(p.z)}`
    let f = fields.get(key)
    if (!f) fields.set(key, (f = distanceField(mission.grid, p)))
    return f
  }
  // Position a second ago; no progress since then means we are wedged.
  let anchor: Point = { x: 0, z: 0 }
  let stuck = false
  // Where we started (a safe, cleared spot) and whether we are falling back to it.
  let home: Point | undefined
  let retreating = false

  const syncGates = (gates: readonly Gate[]) => {
    for (const g of terrain.gates) g.hp = gates.find((v) => v.x === g.x && v.z === g.z)?.hp ?? 0
  }
  const sees = (from: Point, to: Point, radius = 0.2) => terrain.clear(from, to, radius)
  const liveGate = (p: Point) => terrain.gates.find((g) => g.hp > 0 && g.x === p.x && g.z === p.z)

  /** Path step to take toward `target`, stopping in front of a live gate to shoot it. */
  const travel = (me: Player, target: Point): Plan => {
    const path = route(fieldTo(target), me)
    const centre = { x: tile(me.x) * TILE, z: tile(me.z) * TILE }
    // Furthest tile centre in a straight line, but never past a live gate.
    let move: Point | undefined
    let ahead = centre
    let gate: Gate | undefined
    for (const step of path) {
      gate = liveGate(step)
      if (gate) break
      if (sees(me, step, SWEEP)) move = step
      ahead = step
    }
    if (!path.length && sees(me, target, SWEEP)) move = target
    // Nothing in view (hugging a corner): recentre on our own tile first.
    move ??= dist(me, centre) > 0.5 ? centre : path[0]
    // Standing in a gate's own tile (gates are thin slabs at the tile centre): the
    // path's first step lies beyond it, so back off to our side and shoot it first.
    const own = liveGate(centre)
    if (own) return breach(me, own, me)
    if (!gate) return { move }
    // Walk to the tile in front of the gate, then shoot straight down the corridor.
    return dist(me, ahead) < 1.5 ? breach(me, gate, ahead) : { move }
  }

  /** Stand a few metres back from `gate` on the side of `side` and shoot it. */
  const breach = (me: Player, gate: Gate, side: Point): Plan => {
    const s = gate.alongX ? Math.sign(side.z - gate.z) || 1 : Math.sign(side.x - gate.x) || 1
    const stand = gate.alongX ? { x: gate.x, z: gate.z + s * 3 } : { x: gate.x + s * 3, z: gate.z }
    return { move: dist(me, stand) > 0.8 ? stand : undefined, shoot: gate }
  }

  const pickGoal = (view: View, me: Player): Goal | undefined => {
    const exp = view.expedition
    if (!exp) return undefined
    const here = { x: me.x, z: me.z }
    const field = fieldTo(here)
    const steps = (o: Point) => field[tile(o.z)]?.[tile(o.x)] ?? -1
    // Detour for gear lying a few tiles away when our hands are free.
    const gear = exp.drops.find(
      (d) => d.kind !== 'credits' && !me.gear && steps(d) >= 0 && steps(d) <= GEAR_DETOUR,
    )
    if (gear) return { kind: 'drop', at: gear }
    if (exp.stage !== 'explore') return { kind: 'boss', at: exp.boss }
    const open = exp.objectives.filter((o) => o.progress < 1 && steps(o) >= 0)
    open.sort((a, b) => steps(a) - steps(b) || dist(a, me) - dist(b, me))
    return open[0] && { kind: 'objective', at: open[0] }
  }

  /** Movement for the current goal, ignoring enemies. */
  const plan = (me: Player, goal: Goal, boss: Enemy | undefined): Plan => {
    const at = goal.at
    const d = dist(me, at)
    if (goal.kind === 'boss') {
      // Close in until the boss is in sight, then hold range and let combat kite.
      if (boss) return dist(me, boss) < 10 && sees(me, boss, SWEEP) ? { move: undefined } : travel(me, boss)
      return d < BOSS_TRIGGER - 2 && sees(me, at) ? { move: undefined } : travel(me, at)
    }
    if (goal.kind === 'drop') return travel(me, at)
    const kind = goal.at.kind
    if (kind === 'destroy') {
      if (d < FIRING_RANGE + 2 && sees(me, at)) return { move: d > FIRING_RANGE ? at : undefined, shoot: at }
      return travel(me, at)
    }
    // Hack and defend need a pilot inside the radius with a clear line to the marker.
    const inside = d < REACH[kind] - 0.6 && sees(me, at, 0)
    return inside ? { move: undefined } : travel(me, at)
  }

  return (view, id) => {
    const me = view.players.find((p) => p.id === id)
    const command: Command = { ...neutral, id, choice: 0 }
    if (me && view.phase === 'draft') command.choice = pickUpgrade(me)
    if (!me || me.hp <= 0 || view.phase !== 'fight') return command
    if (view.expedition) syncGates(view.expedition.gates)

    home ??= { x: me.x, z: me.z }
    const goal = pickGoal(view, me)
    const boss = view.enemies.find((e) => e.kind === 'boss')
    const near = view.enemies.filter((e) => dist(e, me) < 12).length
    // Swarmed and badly hurt: fall back toward the start while firing, until repaired.
    if (me.hp < me.maxHp * 0.4 && near >= 4 && !boss) retreating = true
    if (me.hp > me.maxHp * 0.75 || near === 0) retreating = false
    const steer = retreating
      ? { move: travel(me, home).move }
      : goal
        ? plan(me, goal, boss)
        : { move: undefined }

    // Combat: shoot the nearest visible enemy, otherwise whatever the plan wants shot.
    const foes = view.enemies
      .filter((e) => dist(e, me) < (e.kind === 'boss' ? 40 : ENGAGE) && sees(me, e))
      .sort((a, b) => dist(a, me) - dist(b, me))
    const foe = foes[0]
    const target: Point | undefined = foe ?? steer.shoot
    if (target) {
      command.fire = true
      command.yaw = yawTo(me, target)
      command.weapon = foe ? weaponFor(foe, dist(foe, me)) : RIFLE
    }

    // Movement: head for the plan, pushed away from close enemies and incoming shots.
    let mx = 0,
      mz = 0
    if (steer.move) {
      const len = dist(steer.move, me) || 1
      mx = (steer.move.x - me.x) / len
      mz = (steer.move.z - me.z) / len
    }
    // Badly hurt: stop advancing and kite while the engineer regenerates.
    const hurt = !retreating && me.hp < me.maxHp * 0.35 && foes.some((e) => dist(e, me) < 10)
    if (hurt) mx = mz = 0
    const holding = hurt || !steer.move
    for (const e of foes) {
      const gap = dist(e, me) - e.radius
      const keep = hurt ? 9 : e.kind === 'boss' ? 6 : holding ? 5 : 3
      if (gap >= keep) continue
      const w = (keep - gap) / keep
      mx += ((me.x - e.x) / (gap + e.radius || 1)) * w * 1.5
      mz += ((me.z - e.z) / (gap + e.radius || 1)) * w * 1.5
    }
    const shots = view.bullets.filter((b) => b.kind === 'hostile' && dist(b, me) < 6)
    for (const b of shots) {
      // Sidestep shots that would pass within a body width in the next half second.
      const speed = Math.hypot(b.vx, b.vz) || 1
      const toMe = { x: me.x - b.x, z: me.z - b.z }
      const along = (toMe.x * b.vx + toMe.z * b.vz) / speed
      const across = (b.vx * toMe.z - b.vz * toMe.x) / speed
      if (along <= 0 || along > speed / 2 || Math.abs(across) > me.radius + b.radius + 0.6) continue
      if (!sees(b, me, 0)) continue
      const side = Math.sign(across) || 1
      mx += (-b.vz / speed) * side
      mz += (b.vx / speed) * side
    }
    // Wriggle free when wedged on a corner.
    if (view.tick % HZ === 0) {
      stuck = !!steer.move && dist(me, anchor) < 1
      anchor = { x: me.x, z: me.z }
    }
    if (stuck) {
      const a = (view.tick / HZ) * 2.4
      mx += Math.sin(a)
      mz += Math.cos(a)
    }
    const len = Math.hypot(mx, mz)
    if (len > 0.05) {
      command.x = mx / Math.max(1, len)
      command.z = mz / Math.max(1, len)
    }

    // Abilities.
    const close = foes.filter((e) => dist(e, me) - e.radius < 6).length
    // A warning circle reaching its centre is as dangerous as a close bullet.
    // Dodge on the final pulse when pinned by a wall or holding an objective.
    const strike = view.expedition?.hazards.some(
      (zone) => zone.kind === 'storm' && zone.progress >= 0.93 && dist(zone, me) < zone.radius,
    )
    const imminent = strike || shots.some((b) => dist(b, me) < 1.8)
    command.hack = me.breach >= 1 && (close >= 3 || shots.length >= 6 || (!!boss && dist(boss, me) < 9))
    command.dash =
      !command.hack && me.dash >= 1 && (imminent || foes.some((e) => dist(e, me) - e.radius < 1.4))
    command.gear = useGear(me, close, shots.length, steer.shoot)
    return command
  }
}

/** How much the bot wants each upgrade; damage and sustain first, dash tricks last. */
const WORTH: Record<string, number> = {
  calibro: 10,
  overclock: 9,
  sifone: 8,
  piastre: 7,
  gemella: 7,
  nanoriparazione: 6,
  frammenti: 6,
  condensatore: 5,
  traccianti: 4,
  breccia: 4,
  servo: 3,
  propulsori: 2,
  rasoio: 1,
  fase: 1,
}

/** Draft index of the most wanted upgrade the pilot can afford (option 0 is free). */
export function pickUpgrade(me: Player): number {
  const credits = me.credits ?? Infinity
  let best = 0,
    score = -Infinity
  me.options.forEach((id, i) => {
    if ((me.prices?.[i] ?? 0) > credits) return
    // A full repair is worth much more when the pilot is already hurt.
    const worth = (WORTH[id] ?? 0) + (id === 'nanoriparazione' ? (1 - me.hp / me.maxHp) * 8 : 0)
    if (worth > score) [best, score] = [i, worth]
  })
  return best
}

function weaponFor(foe: Enemy, d: number): number {
  if (foe.kind === 'boss') return d < 14 ? ARC : MISSILE
  if (d < 4) return SHOTGUN
  if (d < 13) return ARC
  return RIFLE
}

function useGear(me: Player, close: number, shots: number, shooting: Point | undefined): boolean {
  switch (me.gear) {
    case 'medkit':
      return me.hp < me.maxHp * 0.45
    case 'welder':
      return (!!shooting && dist(me, shooting) < 6) || me.hp < me.maxHp * 0.5
    case 'turret':
      return close >= 3
    case 'extinguisher':
      return shots >= 8 || close >= 5
    default:
      return false
  }
}

export interface Outcome {
  mission: number
  phase: View['phase']
  /** Last expedition stage reached. */
  stage: string
  objectives: string
  ticks: number
  hp: number
  /** Wall clock milliseconds, for the CLI report only. */
  ms: number
}

/** Plays one mission solo from start to finish, or until `maxTicks` of game time. */
export function playMission(mission: Mission, seed = 7, maxTicks = 30 * 60 * HZ): Outcome {
  const started = performance.now()
  const sim = createSimulation({
    mission: mission.id,
    seed,
    map: mission.map,
    pilots: [{ id: 1, name: 'Bot', loadout: botLoadout }],
  })
  const bot = expeditionBot(mission)
  let view = sim.view()
  while (view.tick < maxTicks && view.phase !== 'won' && view.phase !== 'lost')
    view = sim.step([bot(view, 1)])
  const exp = view.expedition
  const done = exp ? exp.objectives.filter((o) => o.progress >= 1).length : 0
  return {
    mission: mission.id,
    phase: view.phase,
    stage: exp?.stage ?? 'none',
    objectives: `${done}/${exp?.objectives.length ?? 0}`,
    ticks: view.tick,
    hp: Math.round(view.players[0]?.hp ?? 0),
    ms: Math.round(performance.now() - started),
  }
}

// CLI: node test/expedition-bot.ts [missionIds...] [--seed=N]
if (import.meta.main) {
  const { getMission } = await import('../src/campaign.ts')
  const args = process.argv.slice(2)
  const seed = Number(args.find((a) => a.startsWith('--seed='))?.slice(7) ?? 7)
  const picked = args.filter((a) => !a.startsWith('--')).map(Number)
  const ids = picked.length ? picked : Array.from({ length: 30 }, (_, i) => i + 1)
  let wins = 0
  for (const id of ids) {
    const r = playMission(getMission(id), seed)
    if (r.phase === 'won') wins++
    const game = `${(r.ticks / HZ).toFixed(0)}s game`
    console.log(
      `#${String(id).padStart(2)} ${r.phase.padEnd(5)} stage=${r.stage.padEnd(7)} obj=${r.objectives} hp=${String(r.hp).padStart(3)} ${game.padStart(10)} ${r.ms}ms`,
    )
  }
  console.log(`${wins}/${ids.length} won`)
  process.exitCode = wins === ids.length ? 0 : 1
}
