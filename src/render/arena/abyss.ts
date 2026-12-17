import * as THREE from 'three';
import {
  type Ctx,
  HX,
  HZ,
  addSun,
  fbm2,
  heightfield,
  instanced,
  jitter,
  lightShafts,
  merge,
  particles,
  patch,
  rectSd,
  scatter,
  smooth,
} from './common.ts';

/** Underwater coral shelf above a bioluminescent abyss, with caustics. */

function seabed(x: number, z: number): number {
  const sd = rectSd(x, z);
  if (sd < 0.6) return 0;
  const n = fbm2(x * 0.08, z * 0.08, 4);
  // reef ridge just outside the border
  let h = smooth(0.6, 2.2, sd) * 0.5 * (1 - smooth(3.5, 6, sd)) + smooth(2, 9, sd) * (n - 0.35) * 3;
  // shelf break into the abyss
  const brk = 13 + fbm2(x * 0.05 + 7, z * 0.05, 3) * 10;
  h -= smooth(brk, brk + 14, sd) * 38;
  if (z > HZ) h = Math.min(h, -(z - HZ - 3) * 1.2);
  return h;
}

export function buildAbyss(ctx: Ctx): void {
  const r = ctx.rng;
  ctx.uFogColor.value.setRGB(0.008, 0.07, 0.11);
  ctx.uFogDensity.value = 0.021;

  /* ------------------------------------------------------------ lights */
  ctx.root.add(new THREE.HemisphereLight(0x2f90b8, 0x061624, 0.4));
  addSun(ctx, 0xbfeeff, 0.9, new THREE.Vector3(0.2, 1, -0.25));
  const glow: Array<[number, number, number]> = ctx.high
    ? [
        [-HX - 4, -8, 0x20ffd0],
        [HX + 4, 6, 0xb040ff],
        [-6, -HZ - 4, 0x30a0ff],
        [12, -HZ - 5, 0xff4fb0],
        [-12, HZ + 3, 0x20ffd0],
        [14, HZ + 3, 0x30a0ff],
      ]
    : [
        [-HX - 4, 0, 0x20ffd0],
        [HX + 4, 0, 0xb040ff],
        [0, -HZ - 4, 0x30a0ff],
      ];
  const glowLights = glow.map(([x, z, c]) => {
    const l = new THREE.PointLight(c, 18, 14, 1.7);
    l.position.set(x, 1.2, z);
    ctx.root.add(l);
    return l;
  });
  ctx.updaters.push((t) => {
    glowLights.forEach((l, i) => (l.intensity = 14 + 6 * Math.sin(t * 0.9 + i * 1.9)));
  });

  /* ---------------------------------------------------------- seabed */
  const CAUSTIC = /* glsl */ `
float caus(vec2 p){ float t = uTime * .55;
  float a = caustic(mod(p * .8, 6.2831) - 250., t);
  float b = caustic(mod(p * .55 + vec2(1.7, 3.1), 6.2831) - 250., t * .8 + 9.);
  return min(a + b * .7, 2.2); }`;
  const sandMat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0, envMapIntensity: 0.1 }), ctx, {
    fragHead: CAUSTIC,
    pre: /* glsl */ `
vec2 p = vW.xz;
float sd = rectSd(p, vec2(${HX}., ${HZ}.));
float n1 = fbm(p * .2);
float n2 = vnoise(p * 4.);
// sand ripples
float warp = fbm3(p * .25) * 4.;
float rip = sin(p.x * 2.4 + p.y * .9 + warp) * .5 + .5;
vec3 sand = mix(vec3(.24, .22, .17), vec3(.4, .36, .28), n1) * (.85 + .25 * n2);
sand *= .9 + .12 * rip;
// arena: ancient tiled plaza under the sand
vec2 tg = abs(fract(p / 3.) - .5) * 3.;
float joint = (1. - smoothstep(.02, .05, 1.5 - max(tg.x, tg.y))) * (1. - smoothstep(-.2, .3, sd));
float sanded = smoothstep(.3, .55, fbm3(p * .3 + 2.));
vec3 stone = mix(vec3(.13, .16, .16), vec3(.22, .25, .24), n1) * (.85 + .3 * n2);
float inA = 1. - smoothstep(-.3, .3, sd);
vec3 alb = mix(sand, stone, inA * (1. - sanded) * .85);
alb *= 1. - joint * (1. - sanded) * .4;
// reef rubble & algae outside
float out1 = smoothstep(.6, 3., sd);
vec3 vr = voronoi(p * 1.3);
vec3 rubble = mix(vec3(.16, .11, .12), vec3(.09, .16, .13), smoothstep(.3, .7, fbm3(p * .4 + 8.))) * (.85 + .3 * vr.z);
alb = mix(alb, rubble, out1 * smoothstep(.4, .6, n1 + .15) * (1. - smoothstep(10., 18., sd)));
// abyss darkening with depth
alb *= mix(1., .25, smoothstep(-3., -20., vW.y));
alb *= vec3(.6, .85, .95);
diffuseColor.rgb = alb;
float cs = min(caus(p), 1.4) * smoothstep(-25., -2., vW.y) * smoothstep(.2, .7, vWN.y);
`,
    roughness: 'roughnessFactor = mix(.95, .75, inA * (1. - sanded));',
    normal: /* glsl */ `normal = bumpN(normal, rip * .04 * (1. - inA * (1. - sanded)) + n2 * .015 - joint * (1. - sanded) * .03, 1.);`,
    emissive: /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * vec3(.55, .95, 1.) * cs * 1.6;
// bioluminescent border runes
float edge = 1. - smoothstep(0., .08, abs(sd + .1));
float run = .5 + .5 * sin((p.x + p.y) * .5 - uTime * 1.6);
totalEmissiveRadiance += vec3(.15, 1., .85) * edge * (.9 + 1.6 * run);
vec2 dg = abs(fract(p / 2.) - .5);
float dots = (1. - smoothstep(.05, .1, length(vec2(dg.x, abs(sd + .55)) ))) * inA;
totalEmissiveRadiance += vec3(.2, .8, 1.) * dots * (1. + run);
// glow specks in the deep
float spk = step(.985, hash12(floor(p * 3.))) * smoothstep(-4., -14., vW.y);
totalEmissiveRadiance += vec3(.2, .6, 1.) * spk * (.6 + .4 * sin(uTime * 2. + p.x * 7.)) * 2.;`,
  });
  const floor = new THREE.Mesh(heightfield(-85, 85, -85, 55, ctx.high ? 0.6 : 1, seabed), sandMat);
  floor.receiveShadow = true;
  ctx.root.add(floor);

  /* ------------------------------------------------------------- reef */
  const coralMat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.7, metalness: 0, envMapIntensity: 0.3 }), ctx, {
    fragHead: CAUSTIC,
    vertex: /* glsl */ `
float sway = sin(uTime * 1.1 + instO.x * .3 + instO.z * .2) * .06 * max(position.y, 0.);
transformed.x += sway; transformed.z += sway * .6;`,
    pre: /* glsl */ `
float cn = fbm3(vW.xz * 4. + vW.y * 3.);
diffuseColor.rgb *= .7 + .5 * cn;
float tipv = smoothstep(.4, 1.2, vW.y - vIO.y);
float cs = caus(vW.xz) * smoothstep(-.2, .8, vWN.y);`,
    normal: 'normal = bumpN(normal, cn * .04, 1.);',
    emissive: /* glsl */ `
totalEmissiveRadiance += diffuseColor.rgb * vec3(.5, .9, 1.) * cs * .9;
totalEmissiveRadiance += diffuseColor.rgb * tipv * (.25 + .2 * sin(uTime * 1.7 + vIO.x));`,
  });
  // branching coral
  const branch = (() => {
    const parts: THREE.BufferGeometry[] = [];
    const grow = (x: number, y: number, z: number, dir: THREE.Vector3, len: number, rad: number, depth: number): void => {
      const g = new THREE.CylinderGeometry(rad * 0.7, rad, len, 6).translate(0, len / 2, 0);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      g.applyQuaternion(q);
      g.translate(x, y, z);
      parts.push(g);
      const end = new THREE.Vector3(x, y, z).addScaledVector(dir, len);
      if (depth <= 0) {
        parts.push(new THREE.SphereGeometry(rad * 0.85, 6, 5).translate(end.x, end.y, end.z));
        return;
      }
      for (let i = 0; i < 2 + (depth > 1 ? 1 : 0); i++) {
        const nd = dir
          .clone()
          .add(new THREE.Vector3(r() - 0.5, r() * 0.4, r() - 0.5).multiplyScalar(1.4))
          .normalize();
        nd.y = Math.max(nd.y, 0.25);
        grow(end.x, end.y, end.z, nd.normalize(), len * 0.75, rad * 0.7, depth - 1);
      }
    };
    grow(0, 0, 0, new THREE.Vector3(0, 1, 0), 0.5, 0.1, 3);
    return merge(parts);
  })();
  const brain = jitter(new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), 0.15, 3.5, 4);
  const tubes = (() => {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 7; i++) {
      const a = r() * 6.28;
      const d = r() * 0.35;
      const h = 0.5 + r() * 1.1;
      parts.push(new THREE.CylinderGeometry(0.11, 0.08, h, 9, 1, true).translate(Math.cos(a) * d, h / 2, Math.sin(a) * d));
    }
    return merge(parts);
  })();
  const fan = (() => {
    const g = new THREE.CircleGeometry(1, 18, 0, Math.PI).translate(0, 0.1, 0);
    return jitter(g, 0.08, 3, 2);
  })();
  const palette = [0xff6a8a, 0xff9a3c, 0xb05cff, 0x3ce0c8, 0xffd04a, 0xff4f6e, 0x7a8cff].map((c) => new THREE.Color(c));
  const pick = (): THREE.Color => (palette[Math.floor(r() * palette.length)] ?? palette[0] ?? new THREE.Color()).clone().multiplyScalar(0.42);
  const reefSpot = (x: number, z: number): boolean => {
    const sd = rectSd(x, z);
    return sd > 1.0 && sd < 16 && seabed(x, z) > -4 && (z < HZ || sd < 4);
  };
  const place = (n: number, sMin: number, sMax: number, southMax: number): Array<{ x: number; y: number; z: number; s: THREE.Vector3; ry: number; c: THREE.Color }> =>
    scatter(r, n, -45, 45, -40, 26, reefSpot).map(([x, z]) => {
      let s = sMin + r() * (sMax - sMin);
      if (z > HZ) s = Math.min(s, southMax);
      return { x, y: seabed(x, z) - 0.05, z, s: new THREE.Vector3(s, s * (0.8 + r() * 0.5), s), ry: r() * 6.28, c: pick() };
    });
  // dense reef ring right outside the border
  const ringItems = (k: number): Array<[number, number]> => {
    const out: Array<[number, number]> = [];
    for (let i = 0; i < k; i++) {
      const t = r() * 2 * (HX * 2 + HZ * 2);
      const off = 1.2 + r() * 2.2;
      if (t < HX * 2) out.push([-HX + t, -HZ - off]);
      else if (t < HX * 4) out.push([-HX + t - HX * 2, HZ + off]);
      else if (t < HX * 4 + HZ * 2) out.push([-HX - off, -HZ + t - HX * 4]);
      else out.push([HX + off, -HZ + t - HX * 4 - HZ * 2]);
    }
    return out;
  };
  const nB = ctx.high ? 1 : 0.6;
  const branchItems = place(Math.round(110 * nB), 0.9, 2.2, 1.2);
  for (const [x, z] of ringItems(Math.round(70 * nB))) branchItems.push({ x, y: seabed(x, z), z, s: new THREE.Vector3(1, 1, 1).multiplyScalar(0.7 + r() * 0.6), ry: r() * 6, c: pick() });
  instanced(ctx, branch, coralMat, branchItems, { cast: true, receive: true });
  const brainItems = place(Math.round(70 * nB), 0.4, 1.3, 0.8);
  for (const [x, z] of ringItems(Math.round(50 * nB))) brainItems.push({ x, y: seabed(x, z) - 0.1, z, s: new THREE.Vector3(1, 0.7, 1).multiplyScalar(0.3 + r() * 0.5), ry: r() * 6, c: pick() });
  instanced(ctx, brain, coralMat, brainItems, { cast: true, receive: true });
  instanced(ctx, tubes, coralMat, place(Math.round(60 * nB), 0.7, 1.6, 0.9), { cast: true, receive: true });
  const fanItems = place(Math.round(40 * nB), 0.8, 1.8, 0.9).map((it) => ({ ...it, rx: (r() - 0.5) * 0.3 }));
  instanced(ctx, fan, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, side: THREE.DoubleSide, envMapIntensity: 0.3 }), fanItems, { cast: true, receive: true });

  // rocks
  const rockMat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, envMapIntensity: 0.3 }), ctx, {
    fragHead: CAUSTIC,
    pre: /* glsl */ `
float rn = fbm3(vW.xz * 1.2 + vW.y);
vec3 rc = mix(vec3(.14, .17, .18), vec3(.28, .3, .28), rn);
float alg = smoothstep(.4, .85, vWN.y + rn * .4 - .1);
diffuseColor.rgb = mix(rc, mix(vec3(.1, .2, .12), vec3(.35, .15, .25), step(.6, fbm3(vW.xz * .7))), alg);
float cs = caus(vW.xz) * smoothstep(.2, .8, vWN.y);`,
    normal: 'normal = bumpN(normal, rn * .1, 1.);',
    emissive: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.5, .9, 1.) * cs * 1.1;',
  });
  const rockGeo = jitter(new THREE.IcosahedronGeometry(1, 2), 0.6, 1.1, 2);
  const rocks = scatter(r, ctx.high ? 80 : 45, -60, 60, -55, 28, (x, z) => rectSd(x, z) > 2 && (z < HZ || rectSd(x, z) < 6)).map(([x, z]) => {
    const s = 0.5 + Math.pow(r(), 2) * (z > HZ ? 0.8 : 3.5);
    return { x, y: seabed(x, z) - s * 0.3, z, s: new THREE.Vector3(s * 1.3, s * 0.8, s), ry: r() * 6.28 };
  });
  instanced(ctx, rockGeo, rockMat, rocks, { cast: true, receive: true });

  // kelp forest (north and sides only, so it never hides the arena)
  const kelpGeo = (() => {
    const g = new THREE.PlaneGeometry(0.5, 1, 1, 12).translate(0, 0.5, 0);
    const p = g.attributes['position'] as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setX(i, p.getX(i) * (0.6 + 0.6 * Math.sin(y * 9) ** 2));
    }
    const g2 = g.clone().rotateY(Math.PI / 2);
    return merge([g, g2]);
  })();
  const kelpMat = patch(new THREE.MeshStandardMaterial({ color: 0x3a5218, roughness: 0.6, side: THREE.DoubleSide, envMapIntensity: 0.3 }), ctx, {
    vertex: /* glsl */ `
float ky = position.y;
float ph = uTime * .8 + instO.x * .21 + instO.z * .17;
transformed.x += sin(ph + ky * 1.4) * .35 * ky * ky * .12 + ky * .05;
transformed.z += cos(ph * .8 + ky * 1.1) * .3 * ky * ky * .1;`,
    pre: 'diffuseColor.rgb *= .6 + .6 * smoothstep(0., 1., (vW.y - vIO.y) * .1);',
    emissive: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.15, .3, .1);',
  });
  const kelp = scatter(r, ctx.high ? 140 : 70, -55, 55, -55, 10, (x, z) => {
    const sd = rectSd(x, z);
    return sd > 4 && seabed(x, z) > -10 && z < HZ - 2;
  }).map(([x, z]) => {
    const h = 6 + r() * 10;
    return { x, y: seabed(x, z), z, s: new THREE.Vector3(1, h, 1), ry: r() * 6.28 };
  });
  instanced(ctx, kelpGeo, kelpMat, kelp, { cast: true, receive: true });

  // glowing anemones lining the border
  const anemone = (() => {
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const t = new THREE.CylinderGeometry(0.012, 0.03, 0.45, 4).translate(0, 0.22, 0).rotateZ(0.5).rotateY(a);
      parts.push(t);
    }
    parts.push(new THREE.CylinderGeometry(0.1, 0.13, 0.12, 8).translate(0, 0.06, 0));
    return merge(parts);
  })();
  const aneMat = patch(new THREE.MeshStandardMaterial({ color: 0x223040, roughness: 0.5 }), ctx, {
    vertex: 'transformed.xz *= 1. + .25 * sin(uTime * 2.2 + instO.x * 1.3 + instO.z) * position.y;',
    emissive: /* glsl */ `
float tip = smoothstep(.05, .32, vW.y - vIO.y);
vec3 hue = mix(vec3(.1, 1., .8), vec3(.8, .2, 1.), step(.5, hash12(vIO.xz)));
totalEmissiveRadiance += hue * tip * (1.5 + 1.5 * sin(uTime * 1.7 + vIO.x * .4 + vIO.z * .3));`,
  });
  const anes: Array<{ x: number; y: number; z: number; s: number; ry: number }> = [];
  for (let x = -HX; x <= HX; x += 2) {
    anes.push({ x: x + r() * 0.6, y: 0, z: -HZ - 0.8 - r() * 0.4, s: 0.9 + r() * 0.5, ry: r() * 6 });
    anes.push({ x: x + r() * 0.6, y: 0, z: HZ + 0.8 + r() * 0.4, s: 0.9 + r() * 0.5, ry: r() * 6 });
  }
  for (let z = -HZ + 2; z <= HZ - 2; z += 2) {
    anes.push({ x: -HX - 0.8 - r() * 0.4, y: 0, z: z + r() * 0.6, s: 0.9 + r() * 0.5, ry: r() * 6 });
    anes.push({ x: HX + 0.8 + r() * 0.4, y: 0, z: z + r() * 0.6, s: 0.9 + r() * 0.5, ry: r() * 6 });
  }
  for (const a of anes) a.y = seabed(a.x, a.z) - 0.02;
  instanced(ctx, anemone, aneMat, anes, { cast: false, receive: true });

  /* -------------------------------------------------------------- fish */
  const fishGeo = (() => {
    const g = new THREE.SphereGeometry(0.5, 10, 6);
    g.scale(1, 0.38, 0.16);
    const tail = new THREE.ConeGeometry(0.18, 0.35, 4).rotateZ(Math.PI / 2).scale(1, 1, 0.2).translate(-0.6, 0, 0);
    return merge([g, tail]);
  })();
  const fishMat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.5 }), ctx, {
    vertexHead: 'varying float vSide;',
    vertex: /* glsl */ `
float seed = vhash12(instO.xz);
float school = floor(seed * 3.);
float spd = .16 + .05 * school;
float ang = uTime * spd * (school == 1. ? -1. : 1.) + school * 2.1 + seed * .25;
float rx = 30. + school * 4.;
float rz = 23. + school * 3.;
vec3 c = vec3(cos(ang) * rx, 2.5 + school * 1.3 + sin(uTime * .7 + seed * 20.) * .3, sin(ang) * rz);
vec3 tang = normalize(vec3(-sin(ang) * rx, 0., cos(ang) * rz)) * (school == 1. ? -1. : 1.);
vec3 lp = transformed * (.6 + .5 * fract(seed * 7.));
lp.z += sin(uTime * 9. + seed * 30. + lp.x * 3.) * .08 * smoothstep(.2, -.6, lp.x);
vec3 side = normalize(cross(vec3(0., 1., 0.), tang));
transformed = c + instO * .8 + tang * lp.x + vec3(0., lp.y, 0.) + side * lp.z - instO;
vSide = lp.y;`,
    fragHead: 'varying float vSide;',
    pre: 'diffuseColor.rgb = mix(vec3(.75, .8, .85), vec3(.2, .3, .45), smoothstep(-.05, .12, vSide));',
  });
  const fishItems = Array.from({ length: ctx.high ? 90 : 45 }, () => ({
    x: (r() - 0.5) * 6,
    y: 0,
    z: (r() - 0.5) * 6,
    s: 1,
  }));
  instanced(ctx, fishGeo, fishMat, fishItems, { cast: true, receive: false });

  /* ------------------------------------------------------------- atmos */
  lightShafts(
    ctx,
    Array.from({ length: ctx.high ? 12 : 7 }, (_, i) => ({
      x: i % 3 === 0 ? (r() - 0.5) * 70 : (i % 2 ? -1 : 1) * (28 + r() * 14),
      z: i % 3 === 0 ? -26 - r() * 12 : -22 + r() * 30,
      w: 2 + r() * 4,
      h: 26,
      tilt: -0.25,
      ry: 0.2 + (r() - 0.5) * 0.5,
    })),
    new THREE.Color(0.35, 0.8, 1),
    0.07,
  );
  particles(ctx, {
    count: ctx.high ? 1600 : 700,
    box: new THREE.Vector3(60, 14, 44),
    y0: -2,
    vel: new THREE.Vector3(0.15, -0.12, 0.05),
    size: new THREE.Vector2(0.04, 0.04),
    color: new THREE.Color(0.7, 0.9, 1),
    opacity: 0.55,
    mode: 'soft',
    jitter: 0.5,
  });
  particles(ctx, {
    count: ctx.high ? 300 : 130,
    box: new THREE.Vector3(60, 14, 44),
    y0: -1,
    vel: new THREE.Vector3(0.05, 1.6, 0),
    size: new THREE.Vector2(0.06, 0.06),
    color: new THREE.Color(0.8, 1, 1.1),
    opacity: 0.6,
    mode: 'soft',
    jitter: 0.15,
    mask: new THREE.Vector4(-1e4, -1e4, 1e4, 1e4),
  });
  particles(ctx, {
    count: ctx.high ? 220 : 100,
    box: new THREE.Vector3(64, 8, 48),
    y0: -6,
    vel: new THREE.Vector3(0.1, 0.05, -0.05),
    size: new THREE.Vector2(0.08, 0.08),
    color: new THREE.Color(0.2, 1.6, 1.4),
    color2: new THREE.Color(1.2, 0.4, 1.8),
    opacity: 1,
    mode: 'soft',
    jitter: 1.4,
    twinkle: 0.9,
  });
}
