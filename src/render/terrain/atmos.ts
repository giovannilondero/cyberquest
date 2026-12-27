import * as T from 'three'
import { type Ctx, addSun, lightShafts, particles } from '../arena/common.ts'
import type { Field } from './field.ts'
import type { Theme } from './theme.ts'

/** Lights, fog colour, weather particles and light shafts for one biome. */
export function buildAtmosphere(ctx: Ctx, field: Field, th: Theme): void {
  ctx.uFogColor.value.copy(th.fog)
  ctx.uFogDensity.value = th.fogDensity
  const hemi = new T.HemisphereLight(th.sky, th.ground, th.hemi)
  ctx.root.add(hemi)
  const sun = addSun(ctx, th.sun, th.sunIntensity, th.sunDir, 30)
  sun.castShadow = ctx.high
  // Back light from the far side of the frame, low and coloured: the camera looks
  // along -z, so this edges every silhouette against the darker ground.
  const rim = new T.DirectionalLight(th.rim, th.rimIntensity)
  rim.position.set(0.35, 0.42, -1)
  ctx.root.add(rim)

  const r = ctx.rng
  const k = ctx.high ? 1 : 0.5
  const box = new T.Vector3(70, 22, 56)
  const mask = new T.Vector4(field.x0 + 8, field.z0 + 8, field.x1 - 8, field.z1 - 8)
  const accent = th.accent.clone()
  const n = (c: number): number => Math.max(16, Math.round(c * k))
  // Element motes everywhere: slow drifting accent sparks.
  particles(ctx, {
    count: n(260),
    box: new T.Vector3(60, 8, 48),
    y0: 0.2,
    vel: new T.Vector3(0.15, 0.25, -0.1),
    size: new T.Vector2(0.09, 0),
    color: accent,
    color2: accent.clone().lerp(new T.Color(1, 1, 1), 0.5),
    opacity: 0.5,
    mode: 'soft',
    jitter: 0.6,
    twinkle: 0.8,
    mask,
  })
  switch (th.biome) {
    case 'rain': {
      particles(ctx, {
        count: n(5200),
        box,
        y0: -1,
        vel: new T.Vector3(-2.2, -26, 3),
        size: new T.Vector2(0.022, 0.79),
        color: new T.Color(0.7, 0.8, 1),
        opacity: 0.265,
        mode: 'streak',
        mask,
      })
      particles(ctx, {
        count: n(900),
        box: new T.Vector3(60, 1, 48),
        y0: 0.02,
        vel: new T.Vector3(),
        size: new T.Vector2(0.22, 0),
        color: new T.Color(0.65, 0.75, 0.95),
        opacity: 0.34,
        mode: 'splash',
        rate: 2.2,
        mask,
      })
      // drifting low mist
      particles(ctx, {
        count: n(120),
        box: new T.Vector3(70, 3, 56),
        y0: 0,
        vel: new T.Vector3(0.6, 0, 0.2),
        size: new T.Vector2(4.5, 0),
        color: th.fog.clone().multiplyScalar(2.2),
        opacity: 0.06,
        mode: 'soft',
        additive: false,
        jitter: 1,
        mask,
      })
      break
    }
    case 'lava': {
      particles(ctx, {
        count: n(700),
        box: new T.Vector3(60, 16, 48),
        y0: 0,
        vel: new T.Vector3(0.4, 2.2, -0.6),
        size: new T.Vector2(0.07, 0),
        color: new T.Color(1, 0.45, 0.1),
        color2: new T.Color(1, 0.8, 0.3).lerp(accent, 0.3),
        opacity: 0.8,
        mode: 'soft',
        jitter: 0.8,
        twinkle: 0.6,
        mask,
      })
      particles(ctx, {
        count: n(900),
        box: new T.Vector3(64, 18, 52),
        y0: 0,
        vel: new T.Vector3(0.8, -0.5, 0.3),
        size: new T.Vector2(0.05, 0),
        color: new T.Color(0.35, 0.32, 0.3),
        opacity: 0.7,
        mode: 'soft',
        additive: false,
        jitter: 0.7,
        mask,
      })
      break
    }
    case 'forest': {
      particles(ctx, {
        count: n(420),
        box: new T.Vector3(60, 14, 48),
        y0: 0,
        vel: new T.Vector3(0.7, -0.9, 0.4),
        size: new T.Vector2(0.11, 0.08),
        color: new T.Color(0.45, 0.3, 0.08),
        color2: new T.Color(0.3, 0.42, 0.1),
        opacity: 0.8,
        mode: 'leaf',
        jitter: 0.9,
        mask,
      })
      particles(ctx, {
        count: n(160),
        box: new T.Vector3(50, 3, 40),
        y0: 0.3,
        vel: new T.Vector3(0.1, 0.05, 0.1),
        size: new T.Vector2(0.07, 0),
        color: new T.Color(0.9, 1, 0.45),
        color2: accent,
        opacity: 0.8,
        mode: 'soft',
        jitter: 1.4,
        twinkle: 1,
        mask,
      })
      break
    }
    default: {
      particles(ctx, {
        count: n(700),
        box: new T.Vector3(60, 16, 48),
        y0: 0,
        vel: new T.Vector3(0.1, 1.4, 0),
        size: new T.Vector2(0.06, 0),
        color: new T.Color(0.6, 0.9, 1),
        opacity: 0.8,
        mode: 'soft',
        jitter: 0.25,
        mask,
      })
      particles(ctx, {
        count: n(1100),
        box: new T.Vector3(60, 16, 48),
        y0: 0,
        vel: new T.Vector3(0.25, -0.18, 0.1),
        size: new T.Vector2(0.035, 0),
        color: new T.Color(0.75, 0.85, 0.8),
        opacity: 0.5,
        mode: 'soft',
        jitter: 0.5,
        twinkle: 0.3,
        mask,
      })
    }
  }
  if (th.biome === 'forest' || th.biome === 'abyss') {
    const shafts: Array<{ x: number; z: number; w: number; h: number; tilt: number; ry: number }> = []
    const count = Math.round(((field.x1 - field.x0) * (field.z1 - field.z0)) / 260)
    for (let i = 0; i < count; i++) {
      const x = field.x0 + r() * (field.x1 - field.x0)
      const z = field.z0 + r() * (field.z1 - field.z0)
      // only on open ground, and keep them slim so they never veil the action
      if (field.sdAt(x, z) > -1) continue
      shafts.push({
        x,
        z,
        w: 1.5 + r() * 2.5,
        h: 16 + r() * 8,
        tilt: th.biome === 'forest' ? 0.35 : 0.12,
        ry: r() * 0.6 - 0.3,
      })
    }
    if (shafts.length)
      lightShafts(
        ctx,
        shafts,
        th.biome === 'forest' ? new T.Color(1, 0.9, 0.6) : new T.Color(0.45, 0.8, 1),
        ctx.high ? 0.09 : 0.06,
      )
  }
}
