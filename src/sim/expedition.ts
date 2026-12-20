import { Ops, type Random } from '@typeonce/ritmo'
import type { Bullet } from '../game.ts'
import {
  TILE,
  type Drop,
  type Expedition,
  type Gear,
  type Mission,
  type Objective,
  type Point,
  type Turret,
} from '../mission.ts'
import type { Battle, PlayerState } from './battle.ts'
import { coop, HZ, type Kind } from './catalog.ts'
import { Fields } from './fields.ts'
import { Encounter, scatter, shatter } from './salvage.ts'
import type { Prop } from '../mission.ts'
import { Terrain } from './terrain.ts'

const distance2 = (a: Point, b: Point) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2
const goods: Record<string, Gear> = { '+': 'medkit', W: 'welder', T: 'turret', F: 'extinguisher' }
const gearIndex: Record<Gear, number> = { medkit: 0, welder: 1, turret: 2, extinguisher: 3 }
const objectives: Record<string, Objective['kind']> = { H: 'hack', D: 'defend', X: 'destroy' }
const roster: readonly Kind[] = [
  'crawler',
  'swarm',
  'spitter',
  'crawler',
  'wisp',
  'reaper',
  'swarm',
  'sniper',
  'mortar',
  'brute',
]
const copy = <T extends Point>(p: T): T => ({ ...p })
type Sentry = Turret & { owner: number; ticks: number }
type Projectile = Point & { kind: Bullet['kind']; damage: number; owner: number; radius: number }

// Gameplay state for a single expedition. Only the changing parts cross the View
// boundary. The mission grid is immutable and shared with the renderer.
export class ExpeditionDirector {
  readonly mission: Mission
  readonly fields: Fields
  readonly props: Prop[]
  readonly encounter: Encounter
  readonly terrain: Terrain
  readonly start: Point = { x: 0, z: 0 }
  readonly boss: Point = { x: 0, z: 0 }
  readonly objectives: Objective[] = []
  private readonly triggered = new Set<Objective>()
  private patrols: Point[] = []
  private drops: Drop[] = []
  private turrets: Sentry[] = []
  private nextId = 1
  private ticks = 0
  private nextAmbush: number
  private pressure = 0
  private ambushes = 0
  private draftDelay = 0
  private lastDraft = -300
  private earned = 0
  private scavenged = 0
  private heavyKills = 0
  private readonly rewardScale: number
  level = 1
  xp = 0
  nextXp = 90
  stage: Expedition['stage'] = 'explore'
  constructor(mission: Mission, pilots: number, seed: number) {
    this.rewardScale = coop(pilots).count
    this.mission = mission
    this.nextAmbush = mission.id === 1 ? 2.5 * HZ : 90
    this.fields = new Fields(mission.element)
    this.terrain = new Terrain(mission)
    if (mission.element === 'earth')
      for (const gate of this.terrain.gates) gate.hp = gate.maxHp = gate.maxHp * 1.5
    mission.grid.forEach((row, j) =>
      [...row].forEach((symbol, i) => {
        const x = i * TILE,
          z = j * TILE
        const kind = objectives[symbol]
        const gear = goods[symbol]
        if (symbol === 'S') Object.assign(this.start, { x, z })
        if (symbol === 'B') Object.assign(this.boss, { x, z })
        if (symbol === '!') this.patrols.push({ x, z })
        if (kind) this.objectives.push({ x, z, kind, progress: 0 })
        if (gear || symbol === '$') this.drop({ x, z }, gear ?? 'credits', gear ? 1 : 36)
      }),
    )
    const layout = scatter(mission, seed, this.start, this.boss)
    this.props = layout.props
    this.encounter = new Encounter(layout.incident)
  }
  view(): Expedition {
    const incident = copy(this.encounter.site)
    if (incident.state === 'waiting' && this.stage !== 'boss') incident.link = this.encounter.linkProgress
    return {
      mission: this.mission.id,
      props: this.props.map(copy),
      incident,
      hazards: this.fields.view(),
      boss: copy(this.boss),
      stage: this.stage,
      objectives: this.objectives.map(copy),
      gates: this.terrain.gates.map(copy),
      turrets: this.turrets.map(({ id, x, z, yaw, life }) => ({ id, x, z, yaw, life })),
      drops: this.drops.map(copy),
      level: this.level,
      xp: this.xp,
      nextXp: this.nextXp,
    }
  }
  private drop({ x, z }: Point, kind: Drop['kind'], value: number) {
    if (kind === 'credits') {
      // Merge adjacent salvage, bounding both the pickup pool and lockstep hash.
      const piles = this.drops.filter((d) => d.kind === 'credits')
      let nearest: Drop | undefined
      let min = Number.MAX_VALUE
      for (const pile of piles) {
        const d = distance2(pile, { x, z })
        if (d < min) {
          min = d
          nearest = pile
        }
      }
      if (nearest && (piles.length >= 64 || (min < 4 && this.terrain.clear(nearest, { x, z }, 0)))) {
        nearest.value += value
        return
      }
    }
    this.drops.push({ x, z, id: this.nextId++, kind, value })
  }
  private payout(b: Battle, value: number, point: Point, id: number) {
    for (const p of b.players) p.credits += value
    b.emit('pickup', point.x, point.z, value, id)
  }
  kill(enemy: Point & { kind: Kind; risen?: boolean }) {
    this.fields.kill(enemy)
    this.encounter.kill(enemy)
    if (enemy.kind === 'boss') return
    const weight = enemy.kind === 'brute' ? 3 : enemy.kind === 'mortar' || enemy.kind === 'reaper' ? 2 : 1
    if (weight >= 2 && ++this.heavyKills % 4 === 0) {
      const supplies: Gear[] = ['medkit', 'welder', 'extinguisher', 'turret']
      this.drop(enemy, supplies[(this.heavyKills / 4 - 1) % 4]!, 1)
    }
    if (this.stage === 'boss' || this.level >= 10) return
    // Carry fractional rewards so a larger co-op pack pays the same on average.
    this.earned += (weight * 10) / this.rewardScale
    this.xp += Math.floor(this.earned)
    this.earned -= Math.floor(this.earned)
    this.scavenged += (weight * (this.mission.element === 'metal' ? 4.5 : 3)) / this.rewardScale
    this.drop(enemy, 'credits', Math.floor(this.scavenged))
    this.scavenged -= Math.floor(this.scavenged)
  }
  readyToDraft(b: Battle) {
    if (this.xp < this.nextXp || this.level >= 10) return false
    if (this.ticks - this.lastDraft < 5 * HZ) return false
    if (++this.draftDelay >= 8 * HZ) return true
    return b.players.every(
      (p) =>
        p.downed ||
        (!b.enemies.some((e) => distance2(e, p) < 14 ** 2 && this.terrain.clear(e, p, 0.12)) &&
          !b.bullets.some((shot) => shot.kind === 'hostile' && distance2(shot, p) < 8 ** 2)),
    )
  }
  levelUp() {
    this.draftDelay = 0
    this.lastDraft = this.ticks
    this.xp -= this.nextXp
    this.level++
    this.nextXp += 35
    if (this.level === 10) this.xp = this.nextXp
  }
  private loot(b: Battle) {
    this.drops = this.drops.filter((drop) => {
      const credit = drop.kind === 'credits'
      for (const p of b.players) {
        if (p.downed || (!credit && p.gear)) continue
        const d = distance2(p, drop)
        if (
          d > (credit ? (p.pilot.loadout.chip === 'magnet' ? 100 : 42.25) : 3.24) ||
          !this.terrain.clear(drop, p, 0)
        )
          continue
        if (credit && d > 2.25) {
          const k = Math.min(1, 0.38 / Math.sqrt(d))
          drop.x += (p.x - drop.x) * k
          drop.z += (p.z - drop.z) * k
          break
        }
        if (drop.kind === 'credits') this.payout(b, drop.value, p, p.pilot.id)
        else {
          p.gear = drop.kind
          b.emit('pickup', p.x, p.z, 0, p.pilot.id)
        }
        return false
      }
      return true
    })
  }
  private swap(b: Battle, p: PlayerState) {
    const held = p.gear
    const spare = this.drops.find(
      (d) => d.kind !== 'credits' && distance2(d, p) < 3.24 && this.terrain.clear(d, p, 0),
    )
    if (!held || !spare || spare.kind === 'credits') return
    p.gear = spare.kind
    spare.kind = held
    b.emit('pickup', p.x, p.z, 0, p.pilot.id)
  }
  use(b: Battle, p: PlayerState) {
    const gear = p.gear
    if (!gear) return
    const id = p.pilot.id
    switch (gear) {
      case 'medkit':
        if (p.hp >= p.maxHp && !p.poison) return this.swap(b, p)
        p.poison = 0
        p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.6)
        break
      case 'welder': {
        const gate = this.terrain.gates.find(
          (g) => g.hp > 0 && distance2(g, p) < 36 && this.terrain.clear(p, g, 0, g),
        )
        if (gate) this.breakGate(b, gate, id)
        else {
          const ally = b.players
            .filter((q) => q.hp < q.maxHp && distance2(q, p) < 25 && this.terrain.clear(q, p, 0))
            .sort((a, c) => a.hp / a.maxHp - c.hp / c.maxHp)[0]
          if (!ally) return this.swap(b, p)
          if (ally.downed) b.revive(ally)
          else ally.hp = Math.min(ally.maxHp, ally.hp + 45)
        }
        break
      }
      case 'turret':
        this.deployTurret(p, p.yaw, id)
        break
      case 'extinguisher':
        this.fields.purge(p)
        b.bullets = b.bullets.filter((shot) => shot.kind !== 'hostile' || distance2(p, shot) > 100)
        for (const e of b.enemies) if (distance2(p, e) < 100 && e.kind !== 'boss') e.stun = HZ * 3
        p.protection = p.mercy = Math.max(p.mercy, HZ)
        break
    }
    b.emit('gear', p.x, p.z, gearIndex[gear], id)
    p.gear = undefined
  }
  private deployTurret({ x, z }: Point, yaw: number, owner: number) {
    this.turrets.push({ x, z, yaw, owner, life: 1, ticks: 0, id: this.nextId++ })
  }
  private sentries(b: Battle) {
    for (const gun of this.turrets) {
      gun.life = Math.max(0, 1 - ++gun.ticks / (HZ * 24))
      if (gun.ticks % 6 !== 0) continue
      const target = b.nearestEnemy(gun.x, gun.z)
      if (
        !target ||
        distance2(target, gun) > (this.mission.element === 'gravity' ? 13.6 ** 2 : 324) ||
        !this.terrain.clear(gun, target, 0.15)
      )
        continue
      const a = Ops.atan2(target.x - gun.x, target.z - gun.z)
      gun.yaw = a
      if (gun.ticks % 12 === 0) {
        b.addBullet({
          kind: 'minigun',
          x: gun.x,
          z: gun.z,
          vx: Ops.sin(a) * 34,
          vz: Ops.cos(a) * 34,
          damage: 12,
          radius: 0.15,
          life: 34,
          owner: gun.owner,
        })
        b.emit('shot', gun.x, gun.z, 4, gun.owner)
      }
    }
    this.turrets = this.turrets.filter((t) => t.life > 0)
  }
  private breakGate(b: Battle, g: Expedition['gates'][number], owner: number) {
    g.hp = 0
    b.emit('blast', g.x, g.z, 3, owner)
    if (this.level < 10) this.xp += 15
    this.drop(g, 'credits', 10)
    this.pressure += 3
  }
  private damageProp(b: Battle, prop: Prop, damage: number, owner: number) {
    prop.hp -= damage
    b.emit('hit', prop.x, prop.z, damage, owner)
    if (prop.hp > 0) return
    shatter(b, this.terrain, this.props, prop, owner, (p) => {
      for (const pilot of b.players) pilot.rack.drop(p)
      if (p.kind === 'vault') {
        this.payout(b, 45, p, owner)
        this.drop(p, 'turret', 1)
        if (this.stage !== 'boss' && this.level < 10) this.xp += 35
      } else if (p.id % 3 === 0) this.drop(p, 'medkit', 1)
      else this.drop(p, 'credits', 9)
    })
  }
  blastProps(b: Battle, center: Point, radius: number, damage: number, owner: number) {
    for (const prop of this.props)
      if (
        prop.hp > 0 &&
        distance2(prop, center) < (radius + 0.85) ** 2 &&
        this.terrain.clear(center, prop, 0)
      )
        this.damageProp(b, prop, damage, owner)
  }
  intercept(b: Battle, shot: Projectile) {
    if (this.terrain.blocked(shot.x, shot.z, shot.radius)) {
      if (shot.kind !== 'hostile') {
        const gate = this.terrain.gateAt(shot.x, shot.z, shot.radius)
        if (gate) {
          gate.hp -= shot.damage
          b.emit('hit', shot.x, shot.z, shot.damage, shot.owner)
          if (gate.hp <= 0) this.breakGate(b, gate, shot.owner)
        }
      }
      return true
    }
    if (shot.kind !== 'hostile') {
      for (const prop of this.props) {
        if (prop.hp <= 0 || distance2(prop, shot) > (0.85 + shot.radius) ** 2) continue
        this.damageProp(b, prop, shot.damage, shot.owner)
        // A piercing round can continue through the wreck.
        if (shot.kind === 'rail' && prop.hp === 0) continue
        return true
      }
    }
    if (shot.kind !== 'hostile')
      for (const obj of this.objectives) {
        if (obj.kind !== 'destroy' || obj.progress === 1 || distance2(obj, shot) > (1.65 + shot.radius) ** 2)
          continue
        this.activate(obj)
        b.emit('hit', shot.x, shot.z, shot.damage, shot.owner)
        this.progress(b, obj, shot.damage / (300 * coop(b.players.length).hp), shot.owner)
        return true
      }
    return false
  }
  private activate(obj: Objective) {
    if (this.triggered.has(obj)) return
    this.triggered.add(obj)
    this.pressure += obj.kind === 'defend' ? 10 : 5
    this.nextAmbush = Math.min(this.nextAmbush, this.ticks + 15)
  }
  private progress(b: Battle, obj: Objective, increment: number, id: number) {
    obj.progress = Math.min(1, obj.progress + increment)
    if (obj.progress < 1) return
    if (this.level < 10) this.xp += 65
    this.payout(b, 24, obj, id)
    b.emit('blast', obj.x, obj.z, 4, id)
    if (this.objectives.every((o) => o.progress === 1)) this.stage = 'hunt'
  }
  private objectivesTick(b: Battle) {
    for (const obj of this.objectives) {
      if (obj.progress >= 1 || obj.kind === 'destroy') continue
      const defend = obj.kind === 'defend'
      const pilot = b.players.find(
        (p) => !p.downed && distance2(obj, p) < (defend ? 25 : 9) && this.terrain.clear(obj, p, 0),
      )
      if (!pilot) {
        if (this.mission.element === 'void') obj.progress = Math.max(0, obj.progress - 0.05 / HZ)
        continue
      }
      this.activate(obj)
      this.progress(b, obj, 1 / ((defend ? 10 : 3) * HZ), pilot.pilot.id)
    }
  }
  private group(
    b: Battle,
    random: Random.Random,
    center: Point,
    count: number,
    lesson?: 'spitter' | 'crawler',
  ) {
    const scale = coop(b.players.length)
    const cap = Math.round((13 + this.mission.id * 0.38) * scale.cap)
    const size = Math.round(count * scale.count)
    for (let i = 0; i < size && b.enemies.length < cap; i++) {
      const kind = lesson ?? roster[random.integer(0, roster.length)]!
      for (let attempt = 0; attempt < 14; attempt++) {
        const angle = random.range(0, Math.PI * 2)
        const r = attempt < 6 ? random.range(14, lesson ? 16 : 19) : random.range(9, 14)
        const at = { x: center.x + Ops.sin(angle) * r, z: center.z + Ops.cos(angle) * r }
        if (this.terrain.blocked(at.x, at.z, 1.3) || b.players.some((p) => distance2(p, at) < 49)) continue
        if (!this.terrain.clear(center, at, 0.4)) continue
        const enemy = b.spawn(kind, random, at)
        // Let the first volley clear the landing pad before the lightning warning.
        if (enemy && lesson === 'spitter') {
          enemy.timer = 30 + i * 12
          enemy.openingVolley = true
        }
        break
      }
    }
  }
  tick(b: Battle, random: Random.Random) {
    this.ticks++
    this.fields.advance(b, random)
    this.loot(b)
    this.sentries(b)
    if (this.stage === 'boss') return
    const site = this.encounter.site
    this.encounter.tick(
      b,
      this.terrain,
      () => {
        const nearby = b.enemies.filter((e) => distance2(e, site) < 18 ** 2).length
        const reinforcements = Math.max(0, 7 - Math.ceil(nearby / this.rewardScale))
        if (reinforcements) this.group(b, random, site, reinforcements)
      },
      (pilot) => this.fields.strike(pilot, 2.4),
      () => {
        this.payout(b, 30, site, -1)
        if (this.level < 10) this.xp += 50
        // Include downed pilots. Reviving preserves the mission's modifiers.
        for (const p of b.players) {
          if (site.kind === 'relay') {
            p.breach = 1
            p.mods.breachRegen += 0.02
          } else if (site.kind === 'storm') {
            p.dashCd = 0
            p.mods.dashCooldown *= 0.85
          }
        }
        this.drop(
          site,
          site.kind === 'convoy' ? 'turret' : site.kind === 'storm' ? 'extinguisher' : 'medkit',
          1,
        )
      },
    )
    this.objectivesTick(b)
    const alive = b.players.filter((p) => !p.downed)
    if (!alive.length) return
    // During a timed event the living squad must agree to abandon it.
    const atBoss = (p: PlayerState) => distance2(p, this.boss) < 13 ** 2
    const lead = this.stage === 'hunt' && alive.find(atBoss)
    if (lead && (site.state !== 'active' || alive.every(atBoss))) {
      if (this.xp >= this.nextXp && this.level < 10) return
      if (site.state === 'active') site.state = 'lost'
      this.stage = 'boss'
      b.spawn('boss', random, this.boss)
      if (site.kind === 'convoy' && site.state === 'won') {
        // The middle three tiles of every guardian arena are clear.
        // Deploy on the far flank even if the lead pilot is carrying gear.
        const side = lead.x < this.boss.x ? 1 : -1
        const at = { x: this.boss.x + side * TILE, z: this.boss.z }
        this.deployTurret(at, (-side * Math.PI) / 2, lead.pilot.id)
        b.emit('gear', at.x, at.z, gearIndex.turret, lead.pilot.id)
      }
      b.wave = 4
      b.emit('wave', this.boss.x, this.boss.z, 4, -1)
      return
    }
    this.patrols = this.patrols.filter((at) => {
      const pilot = alive.find((p) => distance2(at, p) < 15 ** 2 && this.terrain.clear(at, p, 0.5))
      if (!pilot) return true
      this.group(b, random, pilot, 4 + Math.floor(this.mission.id / 10))
      return false
    })
    if (
      this.ticks >= this.nextAmbush &&
      (this.pressure > 0 || this.ambushes < 6 + this.objectives.length * 2)
    ) {
      const center = alive[random.integer(0, alive.length)]!
      // Portovecchio introduces ranged fire, the storm, then pursuit. Pilots
      // who already triggered an objective or broke a gate skip this sequence.
      if (
        this.mission.id === 1 &&
        this.ambushes < 2 &&
        !this.triggered.size &&
        this.terrain.gates.every((g) => g.hp > 0)
      ) {
        const opening = this.ambushes++ === 0
        this.group(b, random, center, opening ? 1 : 2, opening ? 'spitter' : 'crawler')
        this.nextAmbush = opening ? 8 * HZ : 14 * HZ
        return
      }
      if (!this.pressure) this.ambushes++
      this.group(b, random, center, (this.pressure > 0 ? 4 : 3) + Math.floor(this.mission.id / 12))
      this.pressure = Math.max(0, this.pressure - 4)
      this.nextAmbush = this.ticks + (this.pressure > 0 ? 100 : Math.max(300, 540 - this.mission.id * 8))
    }
  }
}
