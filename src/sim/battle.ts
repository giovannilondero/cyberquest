import { Ops, type Random as RandomNs } from '@typeonce/ritmo'
import { Angle } from '@typeonce/ritmo-math'
import { getMission } from '../campaign.ts'
import type { Gear, Point } from '../mission.ts'
import { evolved, offer } from './evolution.ts'
import { guardian, barrage, barrageCycle, openingSalvo } from './guardians.ts'
import { signature } from './signatures.ts'
import { ExpeditionDirector } from './expedition.ts'
import { Rack } from './rack.ts'
import type {
  Biome,
  Bullet,
  Command,
  DamageCause,
  Enemy,
  GameEvent,
  Loadout,
  Pilot,
  Player,
  Run,
  View,
} from '../game.ts'
import {
  ARENA,
  BOSS_WAVE,
  DRAFT_INTRO,
  DRAFT_SECONDS,
  DT,
  HZ,
  MAX_BULLETS,
  MAX_ENEMIES,
  PLASMA_BLAST,
  PLAYER_RADIUS,
  biomes,
  bulletKinds,
  coop,
  enemyStats,
  kinds,
  legSpecs,
  roles,
  stats,
  waves,
  weapons,
  type Kind,
  type UpgradeId,
} from './catalog.ts'

// Headings use the game's yaw convention: radians from +Z towards +X.
const heading = (dx: number, dz: number): number => Ops.atan2(dx, dz)
const dirX = (a: number): number => Ops.sin(a)
const dirZ = (a: number): number => Ops.cos(a)
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))
const finite = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback)
const ticks = (seconds: number): number => Math.round(seconds * HZ)
const TAU = Math.PI * 2
// Flash, recoil and revive count whole ticks; the view normalises them to 0..1.
const FLASH = 15
const RECOIL = 12
const REVIVE = 180
// A pickup always adds firepower. The weapon in hand keeps its cadence and
// damage as auxiliary mounts deploy. Preserve the firing bonus even on delayed blasts.
const hand = { damage: 0.82, interval: 1.1 }
const auxiliary = { damage: 0.42, interval: 1.5 }
const salvageThresholds = [4, 14, 28, 44, 60, 80, 104]
const muzzleOffsets = [0, 0.46, -0.46, 0.1] as const
const prices = [0, 20, 45]
type Random = RandomNs.Random

interface Mods {
  damage: number
  fireRate: number
  speed: number
  dashCooldown: number
  iframes: number
  graze: number
  hackRadius: number
  regen: number
  leech: number
  shrapnel: number
  extraShots: number
  extraPellets: number
  breachRegen: number
  tracer: number
  spread: number
}

export interface PlayerState {
  phoenix: boolean
  credits: number
  gear: Gear | undefined
  poison: number
  quiet: number
  spool: number
  drift: Point
  pilot: Pilot
  x: number
  z: number
  yaw: number
  hp: number
  maxHp: number
  flash: number
  recoil: number
  weapon: number
  echoes: number
  echoUntil: number
  breach: number
  revive: number
  kills: number
  upgrades: UpgradeId[]
  options: UpgradeId[]
  chose: boolean
  move: { x: number; z: number }
  fire: boolean
  rack: Rack
  dashLeft: number
  dashCd: number
  dashTotal: number
  dashVx: number
  dashVz: number
  iframes: number
  mercy: number
  protection: number
  downed: boolean
  downedBy?: DamageCause
  mods: Mods
}

interface EnemyState {
  impulseX: number
  impulseZ: number
  locked: number
  risen?: boolean
  id: number
  kind: Kind
  x: number
  z: number
  yaw: number
  vx: number
  vz: number
  hp: number
  maxHp: number
  flash: number
  charge: number
  radius: number
  timer: number
  windup: number
  stun: number
  frost: number
  touch: number
  /** Per-enemy variety: orbit direction, wobble phase, spiral angle. */
  seed: number
  spin: number
  burst: number
  openingVolley?: boolean
  dashLeft: number
  // boss only
  phase: number
  slot: number
  slotTicks: number
  invuln: number
  goalX: number
  goalZ: number
}

interface BulletState {
  power?: number
  evolved?: boolean
  reflected?: boolean
  id: number
  kind: Bullet['kind']
  x: number
  z: number
  vx: number
  vz: number
  radius: number
  damage: number
  life: number
  owner: number
  homing: number
  accel: number
  maxSpeed: number
  hits: number[]
  grazed: number[]
}

type Phase = View['phase']

const baseMods = (loadout: Loadout): Mods => {
  const role = roles[loadout.role]
  const s = stats(loadout)
  return {
    damage: s.damage,
    fireRate: role.fireRate,
    speed: s.speed,
    dashCooldown: s.cooldown,
    iframes: role.iframes,
    graze: role.graze,
    hackRadius: role.hackRadius,
    regen: role.regen,
    leech: 0,
    shrapnel: 0,
    extraShots: 0,
    extraPellets: role.pellets,
    breachRegen: 0,
    tracer: 0,
    spread: legSpecs[loadout.legs].spread,
  }
}

const applyUpgrade = (m: Mods, id: UpgradeId): void => {
  switch (id) {
    case 'overclock':
      m.fireRate *= 0.85
      break
    case 'calibro':
      m.damage *= 1.2
      break
    case 'servo':
      m.speed *= 1.12
      break
    case 'piastre':
      break
    case 'nanoriparazione':
      m.regen += 1
      break
    case 'propulsori':
      m.dashCooldown *= 0.75
      break
    case 'fase':
      m.iframes += 0.15
      break
    case 'breccia':
      m.hackRadius *= 1.3
      break
    case 'rasoio':
      m.graze *= 1.5
      break
    case 'sifone':
      m.leech += 3
      break
    case 'frammenti':
      m.shrapnel += 5
      break
    case 'gemella':
      m.extraShots += 1
      m.extraPellets += 3
      break
    case 'condensatore':
      m.breachRegen += 0.03
      break
    case 'traccianti':
      m.tracer = 2.2
      break
  }
}

/**
 * The whole match: pilots, enemies, bullets, waves and drafts. Ritmo systems
 * drive it one phase of the tick at a time; nothing here reads a clock or an
 * unseeded random source, so equal commands give equal matches everywhere.
 */
export class Battle {
  readonly expedition?: ExpeditionDirector
  readonly biome: Biome
  tick = 0
  wave = 1
  phase: Phase = 'fight'
  draftLeft = 0
  players: PlayerState[] = []
  enemies: EnemyState[] = []
  bullets: BulletState[] = []
  events: GameEvent[] = []
  queue: Kind[] = []
  spawnTimer = 0
  nextId = 1
  private pulse: { tick: number; id: number; x: number; z: number; radius: number } | undefined
  private readonly solo: boolean
  private salvageKills = 0
  private readonly dropKills: number[]

  constructor(run: Run) {
    if (run.mission) {
      this.expedition = new ExpeditionDirector(getMission(run.mission), run.pilots.length, run.seed)
      this.pendingWave = false
    }
    const start = this.expedition?.start ?? { x: 0, z: -4 }
    this.biome = this.expedition?.mission.map ?? run.map
    const pilots = [...run.pilots].sort((a, b) => a.id - b.id)
    this.solo = pilots.length <= 1
    const scale = coop(pilots.length).count
    this.dropKills = salvageThresholds.map((kills) => Math.round(kills * scale))
    pilots.forEach((pilot, i) => {
      const mods = baseMods(pilot.loadout)
      const chip = this.expedition ? pilot.loadout.chip : undefined
      if (chip === 'sprint') mods.dashCooldown *= 0.88
      if (chip === 'surge') mods.fireRate /= 1.1
      if (chip === 'pulse') mods.hackRadius *= 1.15
      const hp = stats(pilot.loadout).hp + (chip === 'hull' ? 15 : 0)
      const rack = new Rack(pilot.loadout, run.seed, pilot.id)
      this.players.push({
        pilot: { ...pilot, loadout: { ...pilot.loadout, guns: rack.guns } },
        rack,
        phoenix: chip === 'phoenix',
        credits: chip === 'reserve' ? 20 : 0,
        gear: chip === 'medic' ? 'medkit' : undefined,
        poison: 0,
        quiet: 0,
        spool: 0,
        drift: { x: 0, z: 0 },
        x: start.x + (i - (pilots.length - 1) / 2) * 2.5,
        z: start.z,
        yaw: 0,
        hp,
        maxHp: hp,
        flash: 0,
        recoil: 0,
        weapon: 0,
        echoes: 0,
        echoUntil: 0,
        breach: 1,
        revive: 0,
        kills: 0,
        upgrades: [],
        options: [],
        chose: false,
        move: { x: 0, z: 0 },
        fire: false,

        dashLeft: 0,
        dashCd: 0,
        dashTotal: ticks(mods.dashCooldown),
        dashVx: 0,
        dashVz: 0,
        iframes: 0,
        mercy: 0,
        protection: 0,
        downed: false,
        mods,
      })
    })
  }

  // ── Intake ────────────────────────────────────────────────────────────

  begin(tick: number): void {
    this.tick = tick
    this.events = []
  }

  emit(kind: GameEvent['kind'], x: number, z: number, value: number, playerId: number): void {
    this.events.push({ kind, x, z, value, playerId })
  }

  leave(id: number): void {
    if (this.pulse?.id === id) this.pulse = undefined
    this.players = this.players.filter((p) => p.pilot.id !== id)
  }

  /** Validates intents: anything malformed falls back to doing nothing. */
  command(raw: Readonly<Command>): void {
    const p = this.players.find((q) => q.pilot.id === raw.id)
    if (!p) return
    let mx = clamp(finite(raw.x, 0), -1, 1)
    let mz = clamp(finite(raw.z, 0), -1, 1)
    const len = Math.sqrt(mx * mx + mz * mz)
    if (len > 1) {
      mx /= len
      mz /= len
    }
    p.move = { x: mx, z: mz }
    p.yaw = finite(raw.yaw, p.yaw)
    p.fire = raw.fire === true
    if (Number.isInteger(raw.weapon) && raw.weapon >= 0 && raw.weapon < 4) p.weapon = raw.weapon
    if (this.phase === 'draft') this.choose(p, raw.choice)
    if (this.phase !== 'fight' || p.downed) return
    if (raw.swap !== undefined) p.rack.install(raw.weapon, raw.swap)
    if (raw.dash) this.dash(p)
    if (raw.hack) this.hack(p)
    if (raw.gear) this.expedition?.use(this, p)
  }

  private dash(p: PlayerState): void {
    if (p.dashCd > 0) return
    const len = Math.sqrt(p.move.x * p.move.x + p.move.z * p.move.z)
    const dx = len > 0.1 ? p.move.x / len : dirX(p.yaw)
    const dz = len > 0.1 ? p.move.z / len : dirZ(p.yaw)
    const burst = p.mods.speed * 3.4 * (this.expedition?.mission.element === 'water' ? 1.3 : 1)
    p.dashVx = dx * burst
    p.dashVz = dz * burst
    p.dashLeft = ticks(0.18)
    p.echoUntil = this.tick + p.dashLeft
    p.iframes = ticks(p.mods.iframes)
    p.dashTotal = ticks(p.mods.dashCooldown * (this.expedition?.mission.element === 'ice' ? 0.7 : 1))
    p.dashCd = p.dashTotal
    this.emit('dash', p.x, p.z, 0, p.pilot.id)
  }

  /** Breccia: hostile bullets nearby turn on their makers; nearby enemies take a jolt. */
  hack(p: PlayerState): void {
    if (p.breach < 1) return
    p.breach = 0
    this.releasePulse(p)
  }

  private pulseRadius(p: PlayerState) {
    // Two different pilots can link overlapping pulses for one second.
    // Use the unboosted radius for the next link so a chain cannot grow forever.
    const last = this.pulse
    const radius = p.mods.hackRadius
    const linked =
      last &&
      this.tick - last.tick <= HZ &&
      last.id !== p.pilot.id &&
      (last.x - p.x) ** 2 + (last.z - p.z) ** 2 <= (last.radius + radius) ** 2
    return linked ? radius * 1.5 : radius
  }

  private releasePulse(p: PlayerState): void {
    const r = this.pulseRadius(p)
    const radius = p.mods.hackRadius
    const last = this.pulse
    this.pulse = { tick: this.tick, id: p.pilot.id, x: p.x, z: p.z, radius }
    if (last && r > radius)
      this.events.push({
        kind: 'chain',
        x: p.x,
        z: p.z,
        tx: last.x,
        tz: last.z,
        value: r,
        playerId: p.pilot.id,
      })
    const role = roles[p.pilot.loadout.role]
    for (const b of this.bullets) {
      if (b.kind !== 'hostile' || (b.x - p.x) ** 2 + (b.z - p.z) ** 2 > r * r) continue
      this.reflect(b, p)
    }
    for (const e of this.enemies.slice()) {
      if ((e.x - p.x) ** 2 + (e.z - p.z) ** 2 > (r + e.radius) ** 2) continue
      e.stun = e.kind === 'boss' ? ticks(0.4) : ticks(1.2)
      e.charge = 0
      e.windup = 0
      this.damageEnemy(e, 45 * p.mods.damage * role.hackDamage, p.pilot.id, e.x - p.x, e.z - p.z)
    }
    this.emit('hack', p.x, p.z, r, p.pilot.id)
  }

  private reflect(b: BulletState, p: PlayerState) {
    const target = this.nearestEnemy(b.x, b.z)
    const a = target ? heading(target.x - b.x, target.z - b.z) : heading(b.x - p.x, b.z - p.z)
    b.kind = 'hacked'
    b.owner = p.pilot.id
    b.damage = 14 * p.mods.damage * roles[p.pilot.loadout.role].hackDamage
    b.vx = dirX(a) * 26
    b.vz = dirZ(a) * 26
    b.homing = 3
    b.accel = 0
    b.maxSpeed = 26
    b.life = ticks(2)
    b.radius = Math.max(b.radius, 0.3)
  }

  private choose(p: PlayerState, choice: number): void {
    if (p.chose || !Number.isInteger(choice) || choice < 0) return
    const id = p.options[choice]
    if (id === undefined) return
    if (this.expedition) {
      const price = prices[choice]
      if (price === undefined || price > p.credits) return
      p.credits -= price
    }
    this.grant(p, id)
  }

  grant(p: PlayerState, id: UpgradeId): void {
    p.upgrades.push(id)
    applyUpgrade(p.mods, id)
    if (id === 'piastre') {
      p.maxHp += 25
      if (!p.downed) p.hp += 25
    }
    if (!p.downed && id === 'nanoriparazione') p.hp = p.maxHp
    p.options = []
    p.chose = true
  }

  // ── Pilots ────────────────────────────────────────────────────────────

  private move(body: Point, dx: number, dz: number, r: number) {
    if (this.expedition) this.expedition.terrain.move(body, dx, dz, r)
    else {
      body.x = clamp(body.x + dx, -ARENA.x + r, ARENA.x - r)
      body.z = clamp(body.z + dz, -ARENA.z + r, ARENA.z - r)
    }
  }

  pilots(random: Random): void {
    if (this.phase !== 'fight') return
    for (const p of this.players) {
      p.flash = Math.max(0, p.flash - 1)
      p.recoil = Math.max(0, p.recoil - 1)
      if (p.downed) {
        this.downedTick(p)
        continue
      }
      if (p.iframes > 0) p.iframes--
      if (p.mercy > 0) p.mercy--
      if (p.protection > 0) p.protection--
      if (p.dashCd > 0) p.dashCd--

      p.hp = Math.min(p.maxHp, p.hp + p.mods.regen * DT)
      p.breach = Math.min(1, p.breach + p.mods.breachRegen * DT)
      let vx = p.move.x * p.mods.speed
      let vz = p.move.z * p.mods.speed
      if (this.expedition) {
        const element = this.expedition.mission.element
        if (element === 'nature') {
          p.quiet = p.fire ? 0 : p.quiet + 1
          if (p.quiet > 2 * HZ && p.quiet % (HZ / 2) === 0) p.hp = Math.min(p.maxHp, p.hp + 1)
        }
        if (p.poison > 0 && --p.poison % HZ === 0 && this.hurt(p, 3, 'poison') && p.downed) continue
        if (element === 'water') {
          vx *= 0.85
          vz *= 0.85
        }
        const blend = element === 'ice' ? 0.065 : 0.38
        p.drift.x += (vx - p.drift.x) * blend
        p.drift.z += (vz - p.drift.z) * blend
        vx = p.drift.x
        vz = p.drift.z
      }
      if (p.dashLeft > 0) {
        p.dashLeft--
        vx = p.dashVx
        vz = p.dashVz
      }
      this.move(p, vx * DT, vz * DT, PLAYER_RADIUS)
      p.rack.tick(p, this.expedition?.terrain, p.weapon)
      p.spool = p.fire && p.rack.guns.includes(4) ? Math.min(60, p.spool + 1) : 0
      if (p.fire) {
        for (let slot = 0; slot < p.rack.guns.length; slot++) {
          if (p.rack.ready(slot)) this.shoot(p, random, slot)
        }
      }
    }
  }

  private downedTick(p: PlayerState): void {
    const helper = this.players.some(
      (q) => q !== p && !q.downed && (q.x - p.x) ** 2 + (q.z - p.z) ** 2 < 2.6 * 2.6,
    )
    if (!helper) return
    p.revive = Math.min(REVIVE, p.revive + 1)
    if (p.revive < REVIVE) return
    this.revive(p)
  }

  revive(p: PlayerState) {
    p.downed = false
    p.revive = 0
    p.hp = p.maxHp * 0.4
    p.protection = p.mercy = ticks(2)
    this.emit('revive', p.x, p.z, p.hp, p.pilot.id)
  }

  private shoot(p: PlayerState, random: Random, slot: number): void {
    const gun = p.rack.guns[slot]!
    const mount = slot === 0 ? hand : auxiliary
    const w = weapons[gun]!
    const kind = bulletKinds[gun] ?? 'rifle'
    const delay = w.cooldown + (gun === 4 ? 3 - p.spool * 0.05 : 0)
    p.rack.fired(slot, Math.max(2, delay * p.mods.fireRate * mount.interval))
    if (slot === 0) p.recoil = Math.max(p.recoil, Math.round(w.kick * RECOIL))
    // Converge on the reticle line at ten metres. Retract a mount if a wall
    // separates the muzzle from the pilot, especially when hugging a gate.
    let lateral = muzzleOffsets[slot]!
    let mx = p.x + dirX(p.yaw) * 0.9 + dirZ(p.yaw) * lateral
    let mz = p.z + dirZ(p.yaw) * 0.9 - dirX(p.yaw) * lateral
    const terrain = this.expedition?.terrain
    if (terrain && !terrain.clear(p, { x: mx, z: mz }, w.radius)) {
      mx = p.x
      mz = p.z
      lateral = 0
    }
    const aim = p.yaw - lateral / 10
    const power = p.mods.damage * mount.damage
    const evo = evolved(gun, p.upgrades)
    const pellets =
      kind === 'shotgun'
        ? w.pellets + p.mods.extraPellets
        : kind === 'rifle' || kind === 'cryo'
          ? w.pellets + p.mods.extraShots
          : w.pellets
    for (let i = 0; i < pellets; i++) {
      let a = aim + random.range(-w.spread, w.spread) * p.mods.spread
      let ox = 0
      let oz = 0
      if ((kind === 'shotgun' || kind === 'cryo') && pellets > 1)
        a = aim + (i / (pellets - 1) - 0.5) * w.spread + random.range(-0.04, 0.04)
      if (kind === 'rifle' && pellets > 1) {
        const side = (i - (pellets - 1) / 2) * 0.35
        ox = dirZ(aim) * side
        oz = -dirX(aim) * side
      }
      const speed = kind === 'shotgun' ? w.speed * random.range(0.85, 1.1) : w.speed
      this.addBullet({
        kind,
        evolved: evo && gun !== 7 && (gun !== 4 || p.spool >= 60),
        x: mx + ox,
        z: mz + oz,
        vx: dirX(a) * speed,
        vz: dirZ(a) * speed,
        radius: w.radius,
        power,
        damage: w.damage * power,
        life: w.life,
        owner: p.pilot.id,
        homing:
          kind === 'missile'
            ? 4.1 + p.mods.tracer
            : kind === 'rifle' || kind === 'plasma' || kind === 'minigun'
              ? p.mods.tracer
              : 0,
      })
    }
    if (evo && kind === 'shotgun') {
      this.addBullet({
        kind: 'rail',
        x: mx,
        z: mz,
        vx: dirX(aim) * 44,
        vz: dirZ(aim) * 44,
        radius: 0.35,
        damage: 24 * power,
        life: 18,
        owner: p.pilot.id,
      })
    }
    if (evo && kind === 'missile') {
      for (const side of [-1, 1]) {
        const a = aim + side * 0.52
        this.addBullet({
          kind: 'missile',
          x: mx,
          z: mz,
          vx: dirX(a) * 18,
          vz: dirZ(a) * 18,
          radius: 0.22,
          power,
          damage: 12 * power,
          life: 70,
          homing: 5,
          owner: p.pilot.id,
          evolved: true,
        })
      }
    }
    this.emit('shot', mx, mz, gun, p.pilot.id)
  }

  addBullet(b: Partial<BulletState> & Pick<BulletState, 'kind' | 'x' | 'z' | 'vx' | 'vz'>): void {
    if (this.bullets.length >= MAX_BULLETS) return
    const speed = Math.sqrt(b.vx * b.vx + b.vz * b.vz)
    this.bullets.push({
      id: this.nextId++,
      radius: 0.28,
      damage: 10,
      owner: -1,
      homing: 0,
      accel: 0,
      maxSpeed: speed,
      hits: [],
      grazed: [],
      ...b,
      life: Math.round((b.life ?? ticks(6)) * (this.expedition?.mission.element === 'gravity' ? 0.7 : 1)),
    })
  }

  private hostile(x: number, z: number, a: number, speed: number, extra: Partial<BulletState> = {}): void {
    // A volley needs one audio and muzzle cue, even for a 32-shot ring.
    const prior = this.events.at(-1)
    if (!prior || prior.kind !== 'shot' || prior.playerId !== -1 || prior.x !== x || prior.z !== z)
      this.emit('shot', x, z, -1, -1)
    const s = speed * biomes[this.biome].bulletSpeed
    this.addBullet({
      kind: 'hostile',
      x,
      z,
      vx: dirX(a) * s,
      vz: dirZ(a) * s,
      damage: 12,
      radius: 0.3,
      ...extra,
    })
  }

  private ring(
    x: number,
    z: number,
    count: number,
    speed: number,
    offset: number,
    extra: Partial<BulletState> = {},
  ): void {
    for (let i = 0; i < count; i++) this.hostile(x, z, offset + (i * TAU) / count, speed, extra)
  }

  private fan(
    x: number,
    z: number,
    a: number,
    count: number,
    spread: number,
    speed: number,
    extra: Partial<BulletState> = {},
  ): void {
    for (let i = 0; i < count; i++)
      this.hostile(x, z, count === 1 ? a : a + (i / (count - 1) - 0.5) * spread, speed, extra)
  }

  // ── Director: waves, drafts, outcome ──────────────────────────────────

  director(random: Random): void {
    if (this.phase === 'draft') {
      this.draftTick()
      return
    }
    if (this.phase !== 'fight') return
    if (this.expedition) {
      this.expedition.tick(this, random)
      return
    }
    if (this.pendingWave) {
      this.pendingWave = false
      this.startWave(random)
      return
    }
    if (this.spawnTimer > 0) {
      this.spawnTimer--
      return
    }
    const spec = waves[this.wave - 1]
    if (spec && this.queue.length > 0) {
      const scale = coop(this.players.length)
      const cap = Math.min(MAX_ENEMIES, Math.round(spec.cap * scale.cap))
      for (let i = 0; i < spec.burst && this.queue.length > 0 && this.enemies.length < cap; i++) {
        const kind = this.queue.shift()
        if (kind) this.spawn(kind, random)
      }
      this.spawnTimer = spec.interval
    }
  }

  startWave(random: Random): void {
    const scale = coop(this.players.length)
    this.queue = []
    const spec = waves[this.wave - 1]
    if (spec) {
      for (const [kind, n] of Object.entries(spec.roster)) {
        const k = kinds.find((x) => x === kind)
        if (k && n) for (let i = 0; i < Math.round(n * scale.count); i++) this.queue.push(k)
      }
      // Bruisers arrive in the back half so a wave builds instead of front-loading.
      const light = random.shuffle(this.queue.filter((k) => k !== 'brute'))
      const heavy = this.queue.filter((k) => k === 'brute')
      const half = Math.floor(light.length / 2)
      this.queue = [...light.slice(0, half), ...heavy, ...light.slice(half)]
    } else {
      this.spawn('boss', random)
    }
    this.spawnTimer = ticks(1.5)
    this.emit('wave', 0, 0, this.wave, -1)
  }

  spawn(kind: Kind, random: Random, at?: { x: number; z: number }): EnemyState | undefined {
    if (this.enemies.length >= MAX_ENEMIES) return undefined
    const st = enemyStats[kind]
    let x = 0
    let z = kind === 'boss' ? 9 : 0
    if (at) {
      x = at.x
      z = at.z
    } else if (kind !== 'boss') {
      for (let attempt = 0; attempt < 8; attempt++) {
        const side = random.integer(0, 4)
        x = side < 2 ? random.range(-ARENA.x + 1, ARENA.x - 1) : side === 2 ? -ARENA.x + 1 : ARENA.x - 1
        z = side >= 2 ? random.range(-ARENA.z + 1, ARENA.z - 1) : side === 0 ? -ARENA.z + 1 : ARENA.z - 1
        if (this.players.every((p) => (p.x - x) ** 2 + (p.z - z) ** 2 > 81)) break
      }
    }
    const mission = this.expedition?.mission
    const scale = mission ? (kind === 'boss' ? 0.49 + mission.id * 0.018 : 0.86 + mission.id * 0.012) : 1
    const armor = mission?.element === 'earth' && kind === 'brute' ? 1.6 : 1
    const hp = st.hp * coop(this.players.length).hp * scale * armor
    const e: EnemyState = {
      impulseX: 0,
      impulseZ: 0,
      locked: 0,
      id: this.nextId++,
      kind,
      x,
      z,
      yaw: 0,
      vx: 0,
      vz: 0,
      hp,
      maxHp: hp,
      flash: 0,
      charge: 0,
      radius: st.radius,
      timer: random.integer(30, st.period),
      windup: 0,
      stun: 0,
      frost: 0,
      touch: 0,
      seed: random.next(),
      spin: random.next() < 0.5 ? -1 : 1,
      burst: 0,
      dashLeft: 0,
      phase: 1,
      slot: 0,
      slotTicks: 0,
      invuln: kind === 'boss' ? ticks(2) : 0,
      goalX: this.expedition ? x : 0,
      goalZ: this.expedition ? z : 6,
    }
    this.enemies.push(e)
    return e
  }

  private draftTick(): void {
    if (!this.solo) {
      this.draftLeft = Math.max(0, this.draftLeft - 1)
      if (this.draftLeft === 0)
        for (const p of this.players) {
          const id = p.options[0]
          if (!p.chose && id) this.grant(p, id)
        }
    }
    if (this.players.every((p) => p.chose)) this.nextWave()
  }

  private openDraft(random: Random): void {
    this.phase = 'draft'
    this.pulse = undefined
    this.draftLeft = this.solo ? 0 : ticks(DRAFT_INTRO + DRAFT_SECONDS)
    if (!this.expedition) this.bullets = []
    for (const p of this.players) {
      p.dashLeft = 0
      p.echoUntil = 0
      p.rack.reset()
      p.dashCd = 0
      if (!this.expedition && p.downed) {
        p.downed = false
        p.revive = 0
        p.hp = p.maxHp * 0.5
        this.emit('revive', p.x, p.z, p.hp, p.pilot.id)
      }
      if (!p.downed) p.hp = Math.min(p.maxHp, p.hp + p.maxHp * (this.expedition ? 0.12 : 0.3))
      if (!this.expedition) p.breach = 1
      p.options = offer(random, p.pilot.loadout, p.upgrades, !!this.expedition)
      p.chose = p.options.length === 0
    }
  }

  private nextWave(): void {
    if (!this.expedition) this.wave++
    this.phase = 'fight'
    this.draftLeft = 0
    for (const p of this.players) {
      if (this.expedition && !p.downed) p.protection = p.mercy = Math.max(p.mercy, HZ)
      p.chose = false
      p.options = []
    }
    this.pendingWave = !this.expedition
  }

  /** Set when a wave should begin on the director's next run. */
  pendingWave = true

  outcome(random: Random): void {
    if (this.phase !== 'fight' || this.pendingWave) return
    if (this.players.length === 0 || this.players.every((p) => p.downed)) {
      this.phase = 'lost'
      return
    }
    if (this.expedition) {
      const run = this.expedition
      if (run.stage === 'boss') {
        if (!this.enemies.some((e) => e.kind === 'boss')) this.phase = 'won'
      } else if (run.readyToDraft(this)) {
        run.levelUp()
        this.openDraft(random)
      }
      return
    }
    if (this.queue.length > 0 || this.enemies.length > 0) return
    if (this.wave >= BOSS_WAVE) {
      this.phase = 'won'
      return
    }
    this.openDraft(random)
  }

  // ── Enemies ───────────────────────────────────────────────────────────

  nearestEnemy(x: number, z: number): EnemyState | undefined {
    let best: EnemyState | undefined
    let bestD = 0
    for (const e of this.enemies) {
      const d = (e.x - x) ** 2 + (e.z - z) ** 2
      if ((!best || d < bestD) && (!this.expedition || this.expedition.terrain.clear({ x, z }, e, 0.15))) {
        best = e
        bestD = d
      }
    }
    return best
  }

  private target(x: number, z: number): PlayerState | undefined {
    let best: PlayerState | undefined
    let bestD = 0
    for (const p of this.players) {
      const d = (p.x - x) ** 2 + (p.z - z) ** 2 + (p.downed ? 1e6 : 0)
      if (!best || d < bestD) {
        best = p
        bestD = d
      }
    }
    return best
  }

  enemiesTick(random: Random): void {
    if (this.phase !== 'fight') return
    for (const e of this.enemies.slice()) {
      e.flash = Math.max(0, e.flash - 1)
      if (e.touch > 0) e.touch--
      if (e.invuln > 0) e.invuln--
      const t = this.target(e.x, e.z)
      if (!t) continue
      if (e.stun > 0) {
        e.stun--
        if (e.frost > 0) e.frost--
        e.vx *= 0.9
        e.vz *= 0.9
      } else if (e.kind === 'boss') this.boss(e, t, random)
      else if (
        this.expedition &&
        ((t.x - e.x) ** 2 + (t.z - e.z) ** 2 > 17 * 17 ||
          !this.expedition.terrain.clear(e, t, Math.min(e.radius, PLAYER_RADIUS)))
      ) {
        const waypoint = this.expedition.terrain.waypoint(e, t, e.radius)
        e.windup = e.charge = e.burst = 0
        if (waypoint) this.steer(e, waypoint.x, waypoint.z, enemyStats[e.kind].speed)
        else e.vx = e.vz = 0
      } else this.mob(e, t, random)
      const element = this.expedition?.mission.element
      const step = DT * (element === 'dark' ? 1.25 : element === 'water' || element === 'gravity' ? 0.85 : 1)
      this.move(e, e.vx * step + e.impulseX * DT, e.vz * step + e.impulseZ * DT, e.radius)
      e.impulseX = Math.abs(e.impulseX) < 0.01 ? 0 : e.impulseX * 0.85
      e.impulseZ = Math.abs(e.impulseZ) < 0.01 ? 0 : e.impulseZ * 0.85
      if (
        e.kind !== 'sniper' &&
        !(e.kind === 'boss' && guardian(this.expedition?.mission.id)) &&
        e.vx * e.vx + e.vz * e.vz > 0.01
      )
        e.yaw = Angle.turnToward(e.yaw, heading(e.vx, e.vz), 8 * DT)
      this.contact(e)
    }
    this.separate()
  }

  private steer(e: EnemyState, tx: number, tz: number, speed: number, rate = 6): void {
    const dx = tx - e.x
    const dz = tz - e.z
    const len = Math.sqrt(dx * dx + dz * dz)
    const wx = len > 0.01 ? (dx / len) * speed : 0
    const wz = len > 0.01 ? (dz / len) * speed : 0
    const k = Math.min(1, rate * DT)
    e.vx += (wx - e.vx) * k
    e.vz += (wz - e.vz) * k
  }

  /** Counts the attack timer down; true on the tick the attack lands. */
  private attackReady(e: EnemyState): boolean {
    const st = enemyStats[e.kind]
    if (e.windup > 0) {
      e.windup--
      e.charge = 1 - e.windup / st.windup
      if (e.windup === 0) {
        e.charge = 0
        e.timer = st.period
        return true
      }
      return false
    }
    if (e.timer > 0) e.timer--
    else e.windup = st.windup
    return false
  }

  private mob(e: EnemyState, t: PlayerState, random: Random): void {
    const st = enemyStats[e.kind]
    const dx = t.x - e.x
    const dz = t.z - e.z
    const dist = Math.sqrt(dx * dx + dz * dz)
    const aim = heading(dx, dz)
    const life = this.tick * DT
    const biome = this.biome
    switch (e.kind) {
      case 'crawler': {
        const speed = st.speed * biomes[biome].crawlerSpeed
        if (biome === 'rain') {
          // Weaves side to side through the downpour.
          const w = Ops.sin(life * 5 + e.seed * TAU) * 4
          this.steer(e, t.x + dirZ(aim) * w, t.z - dirX(aim) * w, speed)
        } else if (biome === 'forest' && dist > 5) {
          // Pack flanking: circle out to the side, then pounce.
          const side = aim + e.spin * 1.1
          this.steer(e, t.x - dirX(side) * 4, t.z - dirZ(side) * 4, speed * 1.05)
        } else if (biome === 'forest') {
          this.steer(e, t.x, t.z, speed * 1.45, 10)
        } else {
          this.steer(e, t.x, t.z, speed)
        }
        if (biome === 'abyss' && this.attackReady(e) && dist > 4) {
          // Blink through the dark to the target's side.
          const step = Math.min(dist - 2, 4.5)
          this.move(e, dirX(aim) * step, dirZ(aim) * step, e.radius)
          this.emit('blast', e.x, e.z, 1, -1)
        }
        break
      }
      case 'spitter': {
        const want = dist < 8 ? -1 : dist > 12 ? 1 : 0
        const orbit = aim + (Math.PI / 2) * e.spin
        this.steer(
          e,
          e.x + dirX(aim) * want * 4 + dirX(orbit) * 3,
          e.z + dirZ(aim) * want * 4 + dirZ(orbit) * 3,
          st.speed,
          3,
        )
        if (e.burst > 0) {
          e.burst--
          if (e.burst % 7 === 0) {
            // Only the introductory burst gives a longer window to reflect all three shots.
            this.hostile(e.x, e.z, aim + random.range(-0.05, 0.05), e.openingVolley ? 7.5 : 11)
            if (e.burst === 0) e.openingVolley = false
          }
        }
        if (!this.attackReady(e)) break
        if (biome === 'rain') e.burst = 21
        else if (biome === 'lava') this.fan(e.x, e.z, aim, 5, 1, 6, { radius: 0.45, damage: 14 })
        else if (biome === 'forest') {
          e.spin += 0.4
          this.ring(e.x, e.z, 8, 6.5, e.spin + e.seed * TAU)
        } else {
          e.burst = 0
          const base = (e.seed + this.tick / 240) * TAU
          for (const speed of [6, 8, 10]) this.ring(e.x, e.z, 4, speed, base)
        }
        break
      }
      case 'brute': {
        if (e.dashLeft > 0) {
          e.dashLeft--
          break
        }
        const slow = e.windup > 0 ? 0.2 : 1
        this.steer(e, t.x, t.z, st.speed * slow, 3)
        if (biome === 'abyss' && e.windup > 0) this.pull(e.x, e.z, 10, 3)
        if (!this.attackReady(e)) break
        if (biome === 'rain') {
          e.vx = dirX(aim) * 17
          e.vz = dirZ(aim) * 17
          e.dashLeft = ticks(0.45)
        } else if (biome === 'lava') {
          this.ring(e.x, e.z, 16, 7, e.seed * TAU, { radius: 0.38, damage: 16 })
          this.shockwave(e.x, e.z, 3.2, 20)
        } else if (biome === 'forest') {
          this.fan(e.x, e.z, aim, 6, 2.4, 5, { homing: 1.4, life: ticks(4), radius: 0.35 })
        } else {
          this.ring(e.x, e.z, 12, 9, aim)
          this.shockwave(e.x, e.z, 2.6, 16)
        }
        break
      }
      case 'wisp': {
        const orbit = aim + (Math.PI / 2) * e.spin + Ops.sin(life * 2 + e.seed * TAU) * 0.6
        const r = dist - 7
        this.steer(
          e,
          e.x + dirX(orbit) * 5 + dirX(aim) * r,
          e.z + dirZ(orbit) * 5 + dirZ(aim) * r,
          st.speed,
          4,
        )
        if (!this.attackReady(e)) break
        if (biome === 'rain') this.hostile(e.x, e.z, aim, 13, { radius: 0.22 })
        else if (biome === 'lava') this.fan(e.x, e.z, aim, 3, 0.7, 9)
        else if (biome === 'forest') {
          for (const o of this.enemies) {
            if (o.kind === 'boss' || (o.x - e.x) ** 2 + (o.z - e.z) ** 2 > 25) continue
            o.hp = Math.min(o.maxHp, o.hp + o.maxHp * 0.15)
          }
          this.emit('blast', e.x, e.z, 5, -1)
          this.hostile(e.x, e.z, aim, 5, { homing: 1.2, life: ticks(4) })
        } else this.hostile(e.x, e.z, aim, 4, { homing: 1.4, life: ticks(5), radius: 0.4 })
        break
      }
      case 'swarm': {
        const a = aim + 0.5 * Ops.sin(life * 7 + e.seed * TAU)
        this.steer(e, e.x + dirX(a), e.z + dirZ(a), st.speed, 12)
        break
      }
      case 'reaper': {
        if (e.dashLeft > 0) {
          e.dashLeft--
          break
        }
        if (e.windup > 0) {
          e.vx *= 0.84
          e.vz *= 0.84
        } else {
          const a = aim + e.spin * (dist > 7 ? 0.32 : 1.25)
          this.steer(e, e.x + dirX(a), e.z + dirZ(a), st.speed)
        }
        if (this.attackReady(e)) {
          e.vx = dirX(aim) * 22
          e.vz = dirZ(aim) * 22
          e.dashLeft = 22
          this.fan(e.x, e.z, aim, 5, 1.8, 8)
        }
        break
      }
      case 'sniper': {
        if (e.windup === 0) {
          e.goalX = t.x
          e.goalZ = t.z
        }
        const sight = heading(e.goalX - e.x, e.goalZ - e.z)
        const speed = e.windup > 0 ? 0 : dist < 11 ? -st.speed : dist > 17 ? st.speed : 0
        this.steer(e, t.x, t.z, speed, 10)
        e.yaw = sight
        if (this.attackReady(e)) {
          for (const speed of [23, 19, 15]) this.hostile(e.x, e.z, sight, speed, { damage: 18, radius: 0.23 })
        }
        break
      }
      case 'mortar': {
        this.steer(e, t.x, t.z, dist > 13 ? st.speed : dist < 8 ? -st.speed : 0)
        if (this.attackReady(e)) {
          for (const speed of [5, 7.5, 10])
            this.fan(e.x, e.z, aim, 5, 1.1, speed, { damage: 15, radius: 0.42 })
        }
        break
      }
      case 'boss':
        break
    }
  }

  private pull(x: number, z: number, radius: number, strength: number): void {
    for (const p of this.players) {
      if (p.downed || p.dashLeft > 0) continue
      const dx = x - p.x
      const dz = z - p.z
      const d = Math.sqrt(dx * dx + dz * dz)
      if (d > radius || d < 0.5) continue
      this.move(p, (dx / d) * strength * DT, (dz / d) * strength * DT, PLAYER_RADIUS)
    }
  }

  private shockwave(x: number, z: number, radius: number, damage: number): void {
    this.emit('blast', x, z, radius, -1)
    for (const p of this.players)
      if ((p.x - x) ** 2 + (p.z - z) ** 2 < radius * radius) this.hurt(p, damage, 'shockwave')
  }

  /**
   * The boss runs three phases by remaining integrity. Each phase cycles
   * slots of emitters; every phase change detonates, summons adds, and
   * shields the boss for a breath.
   */
  private boss(e: EnemyState, t: PlayerState, random: Random): void {
    const ratio = e.hp / e.maxHp
    const phase = ratio > 0.66 ? 1 : ratio > 0.33 ? 2 : 3
    if (phase !== e.phase) {
      e.phase = phase
      e.slot = 0
      e.slotTicks = 0
      e.invuln = ticks(1.5)
      e.charge = 1
      this.clearHostile()
      if (this.expedition) {
        signature(this.expedition.mission.element, e.seed + phase * 0.27, (vx, vz, radius, homing, accel) =>
          this.addBullet({
            kind: 'hostile',
            x: e.x,
            z: e.z,
            vx,
            vz,
            damage: 12,
            radius,
            homing,
            accel,
            maxSpeed: 12,
            life: ticks(4.5),
          }),
        )
      } else this.ring(e.x, e.z, 36, 6, e.seed, { radius: 0.35 })
      this.emit('blast', e.x, e.z, 7, -1)
      const adds = 3 + phase * 2
      for (let i = 0; i < adds; i++) {
        const a = (i * TAU) / adds
        this.spawn(
          biomes[this.biome].bossAdds,
          random,
          this.expedition
            ? { x: e.x + dirX(a) * 4, z: e.z + dirZ(a) * 4 }
            : {
                x: clamp(e.x + dirX(a) * 4, -ARENA.x + 1, ARENA.x - 1),
                z: clamp(e.z + dirZ(a) * 4, -ARENA.z + 1, ARENA.z - 1),
              },
        )
      }
      return
    }
    e.charge = e.invuln > 0 ? Math.min(1, e.invuln / ticks(1.5)) : 0
    if (e.invuln > 0) {
      e.vx *= 0.9
      e.vz *= 0.9
      return
    }
    // Drift between seeded waypoints; faster and closer in later phases.
    if ((e.goalX - e.x) ** 2 + (e.goalZ - e.z) ** 2 < 1) {
      e.goalX = (this.expedition?.boss.x ?? 0) + random.range(-14, 14)
      e.goalZ = (this.expedition?.boss.z ?? 0) + (phase === 3 ? random.range(-8, 10) : random.range(2, 11))
    }
    this.steer(e, e.goalX, e.goalZ, enemyStats.boss.speed * (1 + (phase - 1) * 0.35), 2)
    const special = guardian(this.expedition?.mission.id)
    if (special) {
      const step = e.slotTicks++
      // Bring the barrels onto target during the wind-up, then commit.
      if (step % barrageCycle < 30) e.locked = heading(t.x - e.x, t.z - e.z)
      e.yaw = Angle.turnToward(e.yaw, e.locked, 6 * DT)
      e.charge = barrage(special, phase, step, e.locked, (a, speed, radius, accel) =>
        this.hostile(e.x, e.z, a, speed, { radius, accel, maxSpeed: 12, life: ticks(4.5) }),
      )
      return
    }
    const slots: readonly (readonly Emitter[])[] = bossSlots[phase - 1] ?? []
    const slotLen = ticks(phase === 3 ? 5 : 4)
    e.slotTicks++
    if (e.slotTicks >= slotLen) {
      e.slotTicks = 0
      e.slot = (e.slot + 1) % slots.length
    }
    if (e.slotTicks < ticks(0.6)) {
      e.charge = e.slotTicks / ticks(0.6)
      return
    }
    const aim = heading(t.x - e.x, t.z - e.z)
    const k = e.slotTicks
    for (const emitter of slots[e.slot] ?? []) this.emitter(emitter, e, aim, k, phase, random)
  }

  private emitter(kind: Emitter, e: EnemyState, aim: number, k: number, phase: number, random: Random): void {
    switch (kind) {
      case 'spiral':
        if (k % 5 === 0) {
          e.spin += 0.23
          this.ring(e.x, e.z, 1 + phase, 8, e.spin)
        }
        break
      case 'counter':
        if (k % 6 === 0) this.ring(e.x, e.z, 3, 7, -e.spin * 1.3)
        break
      case 'ring':
        if (k % 40 === 0)
          this.ring(e.x, e.z, 12 + phase * 6, 7, (k / 40) % 2 === 0 ? 0 : Math.PI / (12 + phase * 6))
        break
      case 'fan':
        if (k % 30 === 0) this.fan(e.x, e.z, aim, 3 + phase * 2, 0.9, 10, { radius: 0.26 })
        break
      case 'signature':
        this.signature(e, aim, k, phase, random)
        break
    }
  }

  private signature(e: EnemyState, aim: number, k: number, phase: number, random: Random): void {
    switch (this.biome) {
      case 'rain':
        // Diluvio: a curtain falling from the far edge, with lanes to read.
        if (k % Math.max(4, 10 - phase * 2) === 0) {
          const lane = random.integer(0, 12)
          this.addBullet({
            kind: 'hostile',
            x:
              (this.expedition?.boss.x ?? 0) +
              (lane - 5.5) * ((this.expedition ? 38 : 2 * ARENA.x) / 12) +
              random.range(-0.6, 0.6),
            z: (this.expedition?.boss.z ?? 0) + ARENA.z - 0.5,
            vx: random.range(-0.8, 0.8),
            vz: -9,
            radius: 0.28,
            damage: 12,
          })
        }
        break
      case 'lava':
        // Eruzione: slow rings that accelerate once they leave the core.
        if (k % 45 === 0)
          this.ring(e.x, e.z, 14 + phase * 2, 2.5, k * 0.11, {
            accel: 1.9,
            maxSpeed: 13,
            radius: 0.4,
            damage: 15,
          })
        break
      case 'forest':
        // Sciame: spores that hunt, drifting apart.
        if (k % 20 === 0)
          this.fan(e.x, e.z, aim + Math.PI, 2 + phase, 2.2, 5.5, {
            homing: 1.5,
            life: ticks(4.5),
            radius: 0.33,
          })
        break
      case 'abyss':
        // Orizzonte: the singularity pulls while rotating lines sweep.
        this.pull(e.x, e.z, 30, 1.6 + phase * 0.4)
        if (k % 6 === 0) {
          e.spin += 0.09
          this.ring(e.x, e.z, 4, 9, e.spin, { radius: 0.26 })
        }
        break
    }
  }

  private contact(e: EnemyState): void {
    if (e.touch > 0) return
    for (const p of this.players) {
      if (p.downed) continue
      const r = e.radius + PLAYER_RADIUS
      if ((p.x - e.x) ** 2 + (p.z - e.z) ** 2 > r * r) continue
      if (this.hurt(p, enemyStats[e.kind].contact)) {
        e.touch = ticks(0.6)
        const a = heading(p.x - e.x, p.z - e.z)
        this.move(p, dirX(a) * 1.2, dirZ(a) * 1.2, PLAYER_RADIUS)
      }
    }
  }

  private separate(): void {
    const list = this.enemies
    for (let i = 0; i < list.length; i++) {
      const a = list[i]
      if (!a) continue
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j]
        if (!b) continue
        const dx = b.x - a.x
        const dz = b.z - a.z
        const r = a.radius + b.radius
        const d2 = dx * dx + dz * dz
        if (d2 >= r * r || d2 < 1e-6) continue
        const d = Math.sqrt(d2)
        const push = (r - d) * 0.5
        const wa = a.kind === 'boss' ? 0 : b.kind === 'boss' ? 1 : 0.5
        if (this.expedition) {
          this.move(a, (-dx / d) * push * 2 * wa, (-dz / d) * push * 2 * wa, a.radius)
          this.move(b, (dx / d) * push * 2 * (1 - wa), (dz / d) * push * 2 * (1 - wa), b.radius)
          continue
        }
        a.x -= (dx / d) * push * 2 * wa
        a.z -= (dz / d) * push * 2 * wa
        b.x += (dx / d) * push * 2 * (1 - wa)
        b.z += (dz / d) * push * 2 * (1 - wa)
      }
    }
  }

  // ── Damage ────────────────────────────────────────────────────────────

  /** Environmental damage neither consumes nor grants post-hit immunity.
   * Dashes and protected transitions still cover all damage sources. */
  hurt(p: PlayerState, damage: number, source: DamageCause = 'contact'): boolean {
    if (p.downed || p.iframes > 0 || p.protection > 0 || this.phase !== 'fight') return false
    const impact = source === 'shot' || source === 'contact' || source === 'shockwave'
    if (impact && p.mercy > 0) return false
    p.hp -= damage
    p.flash = FLASH
    if (impact) p.mercy = ticks(0.6)
    this.emit('hurt', p.x, p.z, damage, p.pilot.id)
    if (p.hp <= 0 && p.phoenix) {
      p.phoenix = false
      p.protection = p.mercy = HZ
      p.hp = p.maxHp * 0.25
      p.poison = 0
      this.emit('revive', p.x, p.z, p.hp, p.pilot.id)
    }
    if (p.hp <= 0) {
      p.hp = 0
      p.downed = true
      p.downedBy = source
      p.poison = 0
      p.revive = 0
      p.dashLeft = 0
    }
    return true
  }

  damageEnemy(e: EnemyState, damage: number, owner: number, dx = 0, dz = 0): void {
    if (e.invuln > 0 || e.hp <= 0) return
    if (this.expedition?.mission.element === 'metal') damage *= 0.75
    e.hp -= damage
    e.flash = FLASH
    const len = Math.sqrt(dx * dx + dz * dz)
    if (len > 0.001) {
      const tx = dx / len,
        tz = dz / len
      this.events.push({ kind: 'hit', x: e.x, z: e.z, tx, tz, value: damage, playerId: owner })
      if (e.kind !== 'boss') {
        const impulse = Math.min(9, (damage * 0.12) / (e.radius * e.radius + 0.35))
        e.impulseX = clamp(e.impulseX + tx * impulse, -10, 10)
        e.impulseZ = clamp(e.impulseZ + tz * impulse, -10, 10)
      }
    } else this.emit('hit', e.x, e.z, damage, owner)
    if (e.hp > 0) return
    this.enemies = this.enemies.filter((o) => o !== e)
    this.expedition?.kill(e)
    if (e.kind !== 'boss' && !e.risen) {
      this.salvageKills++
      if (this.dropKills.includes(this.salvageKills)) for (const player of this.players) player.rack.drop(e)
    }
    this.emit('kill', e.x, e.z, kinds.indexOf(e.kind), owner)
    const killer = this.players.find((p) => p.pilot.id === owner)
    if (killer) {
      killer.kills++
      killer.breach = Math.min(1, killer.breach + enemyStats[e.kind].breach)
      if (!killer.downed)
        killer.hp = Math.min(
          killer.maxHp,
          killer.hp + killer.mods.leech + (this.expedition?.mission.element === 'holy' ? 5 : 0),
        )
      for (let i = 0; i < killer.mods.shrapnel; i++) {
        const a = (i * TAU) / killer.mods.shrapnel + e.seed
        this.addBullet({
          kind: 'rifle',
          x: e.x,
          z: e.z,
          vx: dirX(a) * 22,
          vz: dirZ(a) * 22,
          radius: 0.18,
          damage: 8 * killer.mods.damage,
          life: 20,
          owner,
          hits: [e.id],
        })
      }
    }
    if (this.biome === 'lava' && e.kind === 'crawler')
      this.ring(e.x, e.z, 6, 6, e.seed * TAU, { radius: 0.32 })
    if (e.kind === 'boss') {
      this.clearHostile()
      this.emit('blast', e.x, e.z, 12, owner)
      for (const o of this.enemies.slice()) this.damageEnemy(o, o.hp * 2 + 1, owner)
    }
  }

  // ── Bullets ───────────────────────────────────────────────────────────

  bulletsTick(): void {
    if (this.phase !== 'fight') return
    this.purged = false
    const current = this.bullets
    // Bullets born during this pass (shrapnel, lava pops) collect here and move next tick.
    this.bullets = []
    const keep: BulletState[] = []
    const echoes: PlayerState[] = []
    const element = this.expedition?.mission.element
    const wind = Math.floor(this.tick / (10 * HZ)) % 4
    for (const b of current) {
      if (this.purged && b.kind === 'hostile') continue
      b.life--
      if (b.homing > 0) this.home(b)
      if (b.accel > 0) {
        const speed = Math.sqrt(b.vx * b.vx + b.vz * b.vz)
        const next = Math.min(b.maxSpeed, speed * (1 + b.accel * DT))
        if (speed > 0) {
          b.vx *= next / speed
          b.vz *= next / speed
        }
      }
      const x = b.x,
        z = b.z
      b.x += b.vx * DT
      b.z += b.vz * DT
      if (element === 'wind') {
        if (wind % 2 === 0) b.x += (wind === 0 ? 2 : -2) * DT
        else b.z += (wind === 1 ? 2 : -2) * DT
      }
      if (element === 'crystal' && b.kind !== 'hostile' && !b.reflected && this.expedition) {
        const t = this.expedition.terrain
        if (t.blocked(b.x, b.z, b.radius) && !t.gateAt(b.x, b.z, b.radius) && !t.blocked(x, z, b.radius)) {
          const flipX = t.blocked(b.x, z, b.radius),
            flipZ = t.blocked(x, b.z, b.radius)
          if (flipX || !flipZ) b.vx *= -1
          if (flipZ || !flipX) b.vz *= -1
          b.x = x
          b.z = z
          b.damage *= 0.6
          b.reflected = true
          this.emit('hit', x, z, 0, b.owner)
        }
      }
      const out = this.expedition
        ? this.expedition.intercept(this, b)
        : b.x < -ARENA.x - 1 || b.x > ARENA.x + 1 || b.z < -ARENA.z - 1 || b.z > ARENA.z + 1
      if (out || b.life <= 0) {
        if (b.kind === 'plasma' || b.kind === 'missile') this.explode(b)
        continue
      }
      if (b.kind === 'hostile' ? this.hitPlayers(b, echoes) : this.hitEnemies(b)) continue
      keep.push(b)
    }
    const merged = [...keep, ...this.bullets]
    this.bullets = (this.purged ? merged.filter((b) => b.kind !== 'hostile') : merged).slice(0, MAX_BULLETS)
    // Resolve only after merging: the pulse must see shots on both sides
    // of the intercepted one, including shots already advanced this tick.
    for (const p of echoes) this.releasePulse(p)
  }

  private purged = false

  /** Wipes hostile fire (boss phase change, boss death, draft). */
  clearHostile(): void {
    this.bullets = this.bullets.filter((b) => b.kind !== 'hostile')
    this.purged = true
  }

  private home(b: BulletState): void {
    let tx = 0
    let tz = 0
    let found = false
    if (b.kind === 'hostile') {
      const t = this.target(b.x, b.z)
      if (t && !t.downed) {
        tx = t.x
        tz = t.z
        found = true
      }
    } else {
      const e = this.nearestEnemy(b.x, b.z)
      if (e) {
        tx = e.x
        tz = e.z
        found = true
      }
    }
    if (!found) return
    const speed = Math.sqrt(b.vx * b.vx + b.vz * b.vz)
    const a = Angle.turnToward(heading(b.vx, b.vz), heading(tx - b.x, tz - b.z), b.homing * DT)
    b.vx = dirX(a) * speed
    b.vz = dirZ(a) * speed
  }

  private hitPlayers(b: BulletState, echoes: PlayerState[]): boolean {
    for (const p of this.players) {
      if (p.downed) continue
      const d2 = (p.x - b.x) ** 2 + (p.z - b.z) ** 2
      const r = PLAYER_RADIUS + b.radius
      // Only a direct collision during the burst counts. The longer
      // invulnerability tail, grazes and post-hit mercy cannot parry.
      if (d2 < r * r && this.tick < p.echoUntil) {
        p.echoUntil = 0
        const beat = (p.echoes++ % 3) + 1
        this.reflect(b, p)
        this.emit('echo', b.x, b.z, beat, p.pilot.id)
        if (beat === 3) echoes.push(p)
        return false
      }
      if (d2 < r * r && this.hurt(p, b.damage, 'shot')) {
        if (!p.downed && !p.protection && this.expedition?.mission.element === 'toxin') p.poison = 4 * HZ
        return true
      }
      const g = r + 1 + (roles[p.pilot.loadout.role].graze > 1 ? 0.4 : 0)
      if (p.mercy === 0 && d2 < g * g && !b.grazed.includes(p.pilot.id) && d2 >= r * r * 0.25) {
        b.grazed.push(p.pilot.id)
        p.breach = Math.min(1, p.breach + 0.025 * p.mods.graze)
        this.emit('graze', b.x, b.z, p.breach, p.pilot.id)
      }
    }
    return false
  }

  private hitEnemies(b: BulletState): boolean {
    for (const e of this.enemies.slice()) {
      if (e.hp <= 0 || b.hits.includes(e.id)) continue
      const r = e.radius + b.radius
      if ((e.x - b.x) ** 2 + (e.z - b.z) ** 2 > r * r) continue
      if (b.kind === 'cryo') {
        for (const target of b.evolved ? this.enemies : [e]) {
          if (target.kind === 'boss') continue
          if (
            target !== e &&
            ((target.x - e.x) ** 2 + (target.z - e.z) ** 2 > 9 ||
              (this.expedition && !this.expedition.terrain.clear(e, target, 0)))
          )
            continue
          target.frost = 16
          target.stun = Math.max(target.stun, target.frost)
          target.vx *= 0.2
          target.vz *= 0.2
        }
      }
      this.damageEnemy(e, b.damage, b.owner, b.vx, b.vz)
      if (b.kind === 'plasma' || b.kind === 'missile' || (b.kind === 'minigun' && b.evolved)) {
        this.explode(b, e.id)
        return true
      }
      if (b.kind === 'arc' || (b.kind === 'rail' && b.evolved)) this.chainLightning(e, b)
      const pierce = b.kind === 'rifle' && b.evolved && !b.hits.length
      if (b.kind !== 'rail' && !pierce) return true
      b.hits.push(e.id)
    }
    return false
  }

  private chainLightning(first: EnemyState, b: BulletState): void {
    let source = first
    const extended = b.evolved && b.kind === 'arc'
    const count = b.kind === 'rail' ? 1 : extended ? 6 : 3
    const visited = [...b.hits]
    for (let n = 0; n < count; n++) {
      visited.push(source.id)
      let best: EnemyState | undefined
      let nearest = extended ? 81 : 36
      for (const enemy of this.enemies) {
        if (visited.includes(enemy.id)) continue
        const d = (enemy.x - source.x) ** 2 + (enemy.z - source.z) ** 2
        if (d < nearest && (!this.expedition || this.expedition.terrain.clear(source, enemy, 0.1))) {
          nearest = d
          best = enemy
        }
      }
      if (!best) break
      this.events.push({
        kind: 'arc',
        x: source.x,
        z: source.z,
        tx: best.x,
        tz: best.z,
        value: n,
        playerId: b.owner,
      })
      this.damageEnemy(
        best,
        b.damage * (b.kind === 'rail' ? 0.4 : 0.78 - n * (extended ? 0.1 : 0.18)),
        b.owner,
        best.x - source.x,
        best.z - source.z,
      )
      source = best
    }
  }

  private explode(b: BulletState, direct?: number): void {
    const power = b.power ?? 1
    const blast =
      b.kind === 'minigun'
        ? { radius: 2, damage: 3 }
        : b.kind === 'missile'
          ? b.evolved
            ? { radius: 2, damage: 10 }
            : { radius: 3.7, damage: 45 }
          : PLASMA_BLAST
    if (b.evolved && b.kind === 'plasma') {
      for (let i = 0; i < 8; i++) {
        const a = (TAU * i) / 8
        this.addBullet({
          kind: 'rifle',
          x: b.x,
          z: b.z,
          vx: dirX(a) * 24,
          vz: dirZ(a) * 24,
          radius: 0.17,
          life: 16,
          damage: 9 * power,
          hits: direct === undefined ? [] : [direct],
          owner: b.owner,
        })
      }
    }
    const dmg = blast.damage * power
    this.emit('blast', b.x, b.z, blast.radius, b.owner)
    this.expedition?.blastProps(this, b, blast.radius, dmg, b.owner)
    for (const e of this.enemies.slice()) {
      const r = blast.radius + e.radius
      if ((e.x - b.x) ** 2 + (e.z - b.z) ** 2 < r * r) this.damageEnemy(e, dmg, b.owner, e.x - b.x, e.z - b.z)
    }
  }

  // ── View ──────────────────────────────────────────────────────────────

  private guardianView(e: EnemyState) {
    // slotTicks already points to the next tick, even on the last charge frame.
    const opening =
      e.invuln || e.stun ? undefined : openingSalvo(this.expedition?.mission.id, e.slotTicks - 1, e.locked)
    return { phase: e.phase, shieldSeconds: e.invuln / HZ, ...(opening ? { opening } : {}) }
  }

  view(): View {
    return {
      ...(this.expedition ? { expedition: this.expedition.view() } : {}),
      tick: this.tick,
      wave: this.wave,
      remaining: this.enemies.length + this.queue.length,
      phase: this.phase,
      draftSeconds: this.draftLeft / HZ,
      players: this.players.map((p): Player => ({
        id: p.pilot.id,
        name: p.pilot.name,
        ...(this.expedition ? { credits: p.credits, prices: prices.slice(0, p.options.length) } : {}),
        ...(p.downed && p.downedBy ? { downedBy: p.downedBy } : {}),
        ...(p.poison ? { poison: Math.ceil(p.poison / HZ) } : {}),
        ...(p.gear ? { gear: p.gear } : {}),
        loadout: { ...p.pilot.loadout, guns: [...p.rack.guns] },
        ...p.rack.view(),
        x: p.x,
        z: p.z,
        yaw: p.yaw,
        radius: PLAYER_RADIUS,
        hp: p.hp,
        maxHp: p.maxHp,
        flash: p.flash / FLASH,
        speed: p.mods.speed,
        recoil: p.recoil / RECOIL,
        weapon: p.weapon,
        dash: p.dashTotal > 0 ? 1 - p.dashCd / p.dashTotal : 1,
        echoes: p.echoes,
        breach: p.breach,
        breachRadius: this.pulseRadius(p),
        revive: p.revive / REVIVE,
        dodging: p.iframes > 0,
        kills: p.kills,
        upgrades: [...p.upgrades],
        options: [...p.options],
      })),
      enemies: this.enemies.map((e): Enemy => ({
        id: e.id,
        kind: e.kind,
        x: e.x,
        z: e.z,
        yaw: e.yaw,
        radius: e.radius,
        hp: e.hp,
        maxHp: e.maxHp,
        flash: e.flash / FLASH,
        charge: e.charge,
        ...(e.kind === 'boss' ? { guardian: this.guardianView(e) } : {}),
        ...(e.frost > 0 ? { frost: e.frost / HZ } : {}),
      })),
      bullets: this.bullets.map((b): Bullet => ({
        id: b.id,
        x: b.x,
        z: b.z,
        vx: b.vx,
        vz: b.vz,
        radius: b.radius,
        kind: b.kind,
      })),
      events: [...this.events],
    }
  }
}

type Emitter = 'spiral' | 'counter' | 'ring' | 'fan' | 'signature'

/** Boss slots per phase: each slot is the set of emitters firing together. */
const bossSlots: readonly (readonly (readonly Emitter[])[])[] = [
  [['spiral'], ['fan'], ['signature'], ['ring', 'fan']],
  [
    ['spiral', 'ring'],
    ['signature', 'fan'],
    ['spiral', 'counter'],
    ['signature', 'ring'],
  ],
  [
    ['spiral', 'counter', 'signature'],
    ['ring', 'fan', 'signature'],
    ['spiral', 'ring', 'fan'],
  ],
]
