import * as THREE from 'three';
import {
  type Ctx,
  HX,
  HZ,
  addSun,
  canvasTexture,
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

/** Lush golden-hour woodland clearing. */

const TX0 = -80;
const TX1 = 80;
const TZ0 = -75;
const TZ1 = 50;

function forestHeight(x: number, z: number): number {
  const sd = rectSd(x, z);
  if (sd < 1.6) return 0;
  const n = fbm2(x * 0.06, z * 0.06, 4);
  let h = smooth(1.6, 9, sd) * (n * 5.5 - 0.6) + smooth(8, 30, sd) * fbm2(x * 0.02 + 3, z * 0.02, 3) * 9;
  if (z > HZ) h = Math.min(h, (z - HZ) * 0.35);
  return h;
}

/** grass density / height scale */
function grassAt(x: number, z: number): [number, number] {
  const sd = rectSd(x, z);
  const path = 1 - smooth(0.3, 0.55, Math.abs(sd - 0.95) - 0.35);
  if (sd < 0.4) return [0.55 + fbm2(x * 0.2, z * 0.2, 2) * 0.5, 0.22 + fbm2(x * 0.3, z * 0.3, 2) * 0.22];
  const n = fbm2(x * 0.12 + 9, z * 0.12, 3);
  return [Math.max(0, (0.35 + n) * (1 - path)), 0.75 + n * 1.0];
}

function leafTexture(): THREE.CanvasTexture {
  return canvasTexture(256, (g, s) => {
    g.clearRect(0, 0, s, s);
    const leaves = 14;
    for (let i = 0; i < leaves; i++) {
      const a = (i / leaves) * Math.PI * 2 + Math.sin(i * 7.3) * 0.4;
      const d = 30 + ((i * 37) % 50);
      const x = s / 2 + Math.cos(a) * d;
      const y = s / 2 + Math.sin(a) * d;
      g.save();
      g.translate(x, y);
      g.rotate(a + Math.PI / 2 + Math.sin(i) * 0.5);
      const l = 34 + ((i * 13) % 20);
      const hue = 85 + ((i * 17) % 35);
      const light = 22 + ((i * 11) % 18);
      g.fillStyle = `hsl(${hue}, 55%, ${light}%)`;
      g.beginPath();
      g.moveTo(0, -l);
      g.quadraticCurveTo(l * 0.55, -l * 0.2, 0, l);
      g.quadraticCurveTo(-l * 0.55, -l * 0.2, 0, -l);
      g.fill();
      g.strokeStyle = `hsla(${hue}, 40%, ${light + 15}%, 0.6)`;
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(0, -l * 0.9);
      g.lineTo(0, l * 0.9);
      g.stroke();
      g.restore();
    }
  });
}

/** Leaf-card canopy: clusters of quads with spherical normals. */
function foliageGeometry(rng: () => number, clusters: Array<[number, number, number, number]>, cardsPer: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const corners = [
    [-0.5, -0.5, 0, 0],
    [0.5, -0.5, 1, 0],
    [0.5, 0.5, 1, 1],
    [-0.5, 0.5, 0, 1],
  ] as const;
  for (const [cx, cy, cz, r] of clusters) {
    for (let i = 0; i < cardsPer; i++) {
      const dir = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 0.7, rng() * 2 - 1).normalize();
      const d = r * (0.45 + Math.sqrt(rng()) * 0.6);
      const center = new THREE.Vector3(cx, cy, cz).addScaledVector(dir, d);
      const size = (0.9 + rng() * 0.7) * (r / 2);
      e.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      q.setFromEuler(e);
      const base = pos.length / 3;
      const n = new THREE.Vector3(center.x - cx, (center.y - cy) * 1.2 + r * 0.3, center.z - cz).normalize();
      for (const [px, py, u, w] of corners) {
        v.set(px * size * 2, py * size * 2, 0).applyQuaternion(q).add(center);
        pos.push(v.x, v.y, v.z);
        nor.push(n.x, n.y, n.z);
        uv.push(u, w);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

export function buildForest(ctx: Ctx): void {
  const r = ctx.rng;
  ctx.uFogColor.value.setRGB(0.42, 0.5, 0.42);
  ctx.uFogDensity.value = 0.009;

  /* ------------------------------------------------------------ lights */
  ctx.root.add(new THREE.HemisphereLight(0xbcd6ff, 0x2f3f18, 0.6));
  addSun(ctx, 0xffd3a0, 3.3, new THREE.Vector3(0.55, 0.85, -0.65), 36);

  /* ----------------------------------------------------------- terrain */
  const groundMat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, envMapIntensity: 0.3 }), ctx, {
    pre: /* glsl */ `
vec2 p = vW.xz;
float sd = rectSd(p, vec2(${HX}., ${HZ}.));
float n1 = fbm(p * .16);
float n2 = vnoise(p * 2.2);
float n3 = fbm3(p * .6 + 5.);
vec3 grass = mix(vec3(.07, .15, .03), vec3(.19, .29, .06), n1);
grass = mix(grass, vec3(.3, .3, .1), smoothstep(.55, .78, n3) * .55);
grass *= .8 + .35 * n2;
vec3 dirt = mix(vec3(.13, .09, .055), vec3(.25, .18, .11), n2 * .7 + n3 * .3);
float path = 1. - smoothstep(.3, .55, abs(sd - .95) - .35);
vec3 vp = voronoi(p * 3.2);
dirt = mix(dirt, vec3(.36, .33, .29) * (.7 + .5 * vp.z), step(vp.x, .2) * step(.55, vp.z) * path);
// leaf litter in the woods
vec3 vl = voronoi(p * 5.);
float woods = smoothstep(2.5, 6., sd);
vec3 litter = mix(vec3(.12, .08, .04), vec3(.24, .15, .06), vl.z) * (.6 + .5 * smoothstep(0., .3, vl.x));
vec3 alb = mix(grass, litter, woods * smoothstep(.35, .6, n3 + .2));
// flowers
vec3 vf = voronoi(p * 2.7 + 11.);
float flower = step(vf.x, .07) * step(.8, vf.z) * (1. - path) * (1. - woods * .7);
vec3 fcol = vf.z > .93 ? vec3(.9, .85, .75) : vf.z > .87 ? vec3(.95, .75, .1) : vec3(.55, .3, .8);
alb = mix(alb, fcol, flower);
alb = mix(alb, dirt, path);
// rock on slopes
float slope = 1. - smoothstep(.7, .9, vWN.y);
alb = mix(alb, vec3(.2, .19, .17) * (.7 + .5 * n2), slope);
// drifting cloud shadows
float cl = smoothstep(.45, .75, fbm3(p * .035 + uTime * vec2(.012, .006)));
alb *= mix(1., .72, cl);
diffuseColor.rgb = alb;
`,
    roughness: `roughnessFactor = mix(.95, .85, path);`,
    normal: /* glsl */ `normal = bumpN(normal, n2 * .03 + path * step(vp.x, .2) * step(.55, vp.z) * .03 - vl.x * woods * .02, 1.);`,
    emissive: /* glsl */ `
float edge = 1. - smoothstep(0., .05, abs(sd + .05));
totalEmissiveRadiance += vec3(1., .85, .45) * edge * .35;`,
  });
  const terrain = new THREE.Mesh(heightfield(TX0, TX1, TZ0, TZ1, ctx.high ? 0.6 : 1, forestHeight), groundMat);
  terrain.receiveShadow = true;
  ctx.root.add(terrain);

  /* ------------------------------------------------- terrain data tex */
  const res = 1;
  const nx = Math.round((TX1 - TX0) / res) + 1;
  const nz = Math.round((TZ1 - TZ0) / res) + 1;
  const data = new Float32Array(nx * nz * 4);
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      const x = TX0 + ix * res;
      const z = TZ0 + iz * res;
      const [dens, hs] = grassAt(x, z);
      const o = (iz * nx + ix) * 4;
      data[o] = forestHeight(x, z);
      data[o + 1] = dens;
      data[o + 2] = hs;
      data[o + 3] = 1;
    }
  const terrTex = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.FloatType);
  terrTex.magFilter = THREE.NearestFilter;
  terrTex.minFilter = THREE.NearestFilter;
  terrTex.needsUpdate = true;

  /* -------------------------------------------------------------- grass */
  const bladeBase = new THREE.PlaneGeometry(0.11, 1, 1, 4).translate(0, 0.5, 0);
  {
    const p = bladeBase.attributes['position'] as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      p.setX(i, p.getX(i) * (1 - y * 0.92));
      p.setZ(i, y * y * 0.12);
    }
  }
  const grassGeo = new THREE.InstancedBufferGeometry();
  grassGeo.index = bladeBase.index;
  grassGeo.setAttribute('position', bladeBase.attributes['position'] as THREE.BufferAttribute);
  grassGeo.setAttribute('normal', bladeBase.attributes['normal'] as THREE.BufferAttribute);
  const gCount = ctx.high ? 90000 : 38000;
  const offs = new Float32Array(gCount * 4);
  for (let i = 0; i < offs.length; i++) offs[i] = r();
  grassGeo.setAttribute('aOff', new THREE.InstancedBufferAttribute(offs, 4));
  grassGeo.instanceCount = gCount;
  const grassBox = new THREE.Vector2(62, 46);
  const grassMat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, metalness: 0, side: THREE.DoubleSide }), ctx, {
    uniforms: { uTerrTex: { value: terrTex }, uTerr: { value: new THREE.Vector4(TX0, TZ0, TX1 - TX0, TZ1 - TZ0) }, uBox: { value: grassBox } },
    vertexHead: /* glsl */ `
attribute vec4 aOff; varying float vGH; varying float vGR;
vec4 terrAt(vec2 wp){ vec2 res = vec2(textureSize(uTerrTex, 0)); vec2 t = (wp - uTerr.xy) / uTerr.zw * (res - 1.);
  vec2 i = floor(t); vec2 f = t - i; ivec2 ii = ivec2(clamp(i, vec2(0.), res - 2.));
  vec4 a = texelFetch(uTerrTex, ii, 0); vec4 b = texelFetch(uTerrTex, ii + ivec2(1, 0), 0);
  vec4 c = texelFetch(uTerrTex, ii + ivec2(0, 1), 0); vec4 d = texelFetch(uTerrTex, ii + ivec2(1, 1), 0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }`,
    vertex: /* glsl */ `
vec2 lo = uPlayer.xz - uBox * .5;
vec2 wp = lo + mod(aOff.xy * uBox - lo, uBox);
wp += (vec2(vhash12(aOff.zw * 91.), vhash12(aOff.wz * 37.)) - .5) * .3;
vec4 td = terrAt(wp);
float hs = td.b * (.55 + .9 * aOff.z);
hs *= step(aOff.w, td.g);
vec2 eg = min(wp - lo, lo + uBox - wp);
hs *= smoothstep(0., 3., min(eg.x, eg.y));
float ang = aOff.z * 43.98;
float ca = cos(ang), sa = sin(ang);
float y = position.y;
vec3 bp = vec3(position.x * ca + position.z * sa, y * hs, -position.x * sa + position.z * ca);
float wind = vnoiseV(wp * .12 + uTime * vec2(.45, .25));
float gust = vnoiseV(wp * .5 - uTime * vec2(1.3, .7));
vec2 wdir = normalize(vec2(1., .45));
vec2 bend = wdir * (.04 + wind * .3 + gust * .1) * y * y * hs;
vec2 dp = wp - uPlayer.xz; float dl = length(dp);
bend += (dl > .01 ? dp / dl : vec2(0.)) * exp(-dl * dl * .8) * .55 * y * hs;
bp.xz += bend; bp.y -= dot(bend, bend) * .5;
transformed = vec3(wp.x, td.r, wp.y) + bp;
vGH = y; vGR = aOff.z;
vNormal = normalize(normalMatrix * normalize(vec3(sa * .35 + bend.x, 1., ca * .35 + bend.y)));`,
    fragHead: 'varying float vGH; varying float vGR;',
    pre: /* glsl */ `
vec3 gb = mix(vec3(.02, .045, .01), vec3(.06, .12, .02), vGR);
vec3 gt = mix(vec3(.14, .25, .05), vec3(.26, .32, .08), vGR * vGR);
float dry = smoothstep(.5, .8, fbm3(vW.xz * .1 + 3.));
gt = mix(gt, vec3(.36, .33, .14), dry * .5);
diffuseColor.rgb = mix(gb, gt, smoothstep(0., 1., vGH));`,
    normal: 'normal = normalize(vNormal);',
    emissive: 'totalEmissiveRadiance += vec3(.5, .45, .15) * vGH * vGH * .025;',
  });
  const grass = new THREE.Mesh(grassGeo, grassMat);
  grass.frustumCulled = false;
  grass.receiveShadow = true;
  ctx.root.add(grass);

  /* -------------------------------------------------------------- trees */
  const barkMat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 }), ctx, {
    pre: /* glsl */ `
float bk = vnoise(vec2(atan(vW.x - vIO.x, vW.z - vIO.z) * 6., vW.y * .7)) * .6 + vnoise(vW.xz * 9. + vW.y * 2.) * .4;
vec3 bc = mix(vec3(.08, .06, .045), vec3(.22, .17, .12), bk);
float moss = smoothstep(.2, .7, -(normalize(vWN).z) * .6 + .5 - vW.y * .08 + fbm3(vW.xz * 2. + vW.y) * .4 - .2);
diffuseColor.rgb = mix(bc, vec3(.12, .2, .04), moss * .8);`,
    normal: 'normal = bumpN(normal, bk * .05, 1.);',
  });
  const leafTex = leafTexture();
  const leafMat = patch(
    new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.7, metalness: 0 }),
    ctx,
    {
      vertex: /* glsl */ `
float sw = vnoiseV(instO.xz * .1 + uTime * .3) - .5;
float hf = max(transformed.y - 2., 0.) * .12;
transformed.x += sw * hf * hf * 2. + sin(uTime * 2.3 + transformed.y + instO.x) * .04 * hf;
transformed.z += sw * hf * hf * 1.2 + cos(uTime * 2.1 + transformed.x + instO.z) * .04 * hf;`,
      pre: /* glsl */ `
float tv = vhash(vIO.xz);
diffuseColor.rgb *= mix(vec3(.9, 1., .75), vec3(1.15, 1.05, .7), tv) * (.75 + .5 * vnoise(vW.xz * .8 + vW.y));`,
      fragHead: 'float vhash(vec2 p){ return hash12(p * .713); }',
      normal: 'normal = normalize(vNormal);',
      emissive: 'totalEmissiveRadiance += diffuseColor.rgb * vec3(.35, .32, .12) * smoothstep(3., 8., vW.y - vIO.y);',
    },
  );
  const trunkGeo = (() => {
    const parts: THREE.BufferGeometry[] = [jitter(new THREE.CylinderGeometry(0.2, 0.36, 5.4, 9, 6).translate(0, 2.7, 0), 0.06, 3, 2)];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const b = new THREE.CylinderGeometry(0.06, 0.13, 2.4, 6).translate(0, 1.2, 0);
      b.rotateZ(0.85 + i * 0.1);
      b.rotateY(a);
      b.translate(0, 3.2 + i * 0.35, 0);
      parts.push(b);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const root = new THREE.ConeGeometry(0.22, 1.4, 6).rotateZ(Math.PI / 2 - 0.35);
      root.translate(-0.55, 0.15, 0);
      root.rotateY(a);
      parts.push(root);
    }
    return merge(parts);
  })();
  const canopyGeo = foliageGeometry(
    r,
    [
      [0, 6.2, 0, 2.4],
      [1.6, 5.2, 0.6, 1.7],
      [-1.5, 5.4, -0.7, 1.7],
      [0.4, 5.0, -1.7, 1.6],
      [-0.5, 4.8, 1.6, 1.6],
      [0.2, 7.4, 0.3, 1.5],
    ],
    ctx.high ? 70 : 40,
  );
  const bushGeo = foliageGeometry(
    r,
    [
      [0, 0.7, 0, 1.0],
      [0.7, 0.5, 0.3, 0.7],
      [-0.6, 0.5, -0.2, 0.75],
    ],
    ctx.high ? 40 : 24,
  );

  const trees = scatter(r, ctx.high ? 95 : 55, -62, 62, -62, 45, (x, z) => {
    const sd = rectSd(x, z);
    if (z > HZ) return z > HZ + 13 && sd > 12;
    return sd > 6.8;
  }).map(([x, z]) => {
    const s = 0.85 + r() * 0.6;
    return { x, y: forestHeight(x, z) - 0.1, z, s: new THREE.Vector3(s, s * (0.9 + r() * 0.3), s), ry: r() * 6.28 };
  });
  instanced(ctx, trunkGeo, barkMat, trees, { cast: true, receive: true });
  instanced(ctx, canopyGeo, leafMat, trees, { cast: true, receive: true });

  const bushes = scatter(r, ctx.high ? 120 : 70, -50, 50, -45, 32, (x, z) => {
    const sd = rectSd(x, z);
    return sd > 2.4 && sd < 16;
  }).map(([x, z]) => {
    const s = 0.6 + r() * (z > HZ ? 0.5 : 0.9);
    return { x, y: forestHeight(x, z) - 0.15, z, s: new THREE.Vector3(s * 1.2, s, s * 1.2), ry: r() * 6.28 };
  });
  instanced(ctx, bushGeo, leafMat, bushes, { cast: true, receive: true });

  /* -------------------------------------------------- rocks & logs */
  const mossyMat = patch(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0 }), ctx, {
    pre: /* glsl */ `
float rn = fbm3(vW.xz * 1.4 + vW.y * 1.2);
vec3 rc = mix(vec3(.18, .17, .16), vec3(.38, .36, .33), rn);
float moss = smoothstep(.35, .8, vWN.y + fbm3(vW.xz * 2.1) * .5 - .1);
diffuseColor.rgb = mix(rc, mix(vec3(.08, .17, .03), vec3(.2, .3, .06), rn), moss);`,
    normal: 'normal = bumpN(normal, rn * .08, 1.);',
  });
  const rockGeo = jitter(new THREE.IcosahedronGeometry(1, 2), 0.5, 1.2, 9);
  const rocks = scatter(r, ctx.high ? 70 : 40, -50, 50, -45, 30, (x, z) => rectSd(x, z) > 2.2).map(([x, z]) => {
    const s = 0.3 + Math.pow(r(), 2) * (z > HZ ? 0.6 : 1.6);
    return { x, y: forestHeight(x, z) - s * 0.3, z, s: new THREE.Vector3(s * 1.2, s * 0.75, s), ry: r() * 6.28 };
  });
  // river stones lining the path (border marker)
  for (let i = 0; i < (ctx.high ? 160 : 90); i++) {
    const t = r();
    const side = Math.floor(r() * 4);
    const off = 0.35 + r() * 0.15;
    const outer = 1.55 + r() * 0.2;
    const d = r() < 0.5 ? off : outer;
    let x = 0;
    let z = 0;
    if (side === 0) [x, z] = [-HX - d + t * (HX * 2 + d * 2), -HZ - d];
    else if (side === 1) [x, z] = [-HX - d + t * (HX * 2 + d * 2), HZ + d];
    else if (side === 2) [x, z] = [-HX - d, -HZ - d + t * (HZ * 2 + d * 2)];
    else [x, z] = [HX + d, -HZ - d + t * (HZ * 2 + d * 2)];
    const s = 0.1 + r() * 0.12;
    rocks.push({ x, y: -s * 0.35, z, s: new THREE.Vector3(s * 1.3, s * 0.7, s), ry: r() * 6.28 });
  }
  instanced(ctx, rockGeo, mossyMat, rocks, { cast: true, receive: true });

  const logs = scatter(r, 9, -40, 40, -34, 18, (x, z) => {
    const sd = rectSd(x, z);
    return sd > 3 && sd < 10;
  }).map(([x, z]) => {
    const s = 0.8 + r() * 0.5;
    return { x, y: forestHeight(x, z) + 0.28 * s, z, s, ry: r() * 6.28 };
  });
  instanced(ctx, jitter(new THREE.CylinderGeometry(0.3, 0.36, 5, 10, 4).rotateZ(Math.PI / 2), 0.05, 2, 5), barkMat, logs, { cast: true, receive: true });

  // wooden posts + rope along the border, lanterns at corners
  const postItems: Array<{ x: number; y: number; z: number; s: number; ry: number }> = [];
  const ropes: THREE.BufferGeometry[] = [];
  const ring: Array<[number, number]> = [];
  const PD = 1.7;
  for (let x = -HX - PD; x <= HX + PD + 0.01; x += (HX + PD) / 6) ring.push([x, -HZ - PD]);
  for (let z = -HZ - PD + (HZ + PD) / 4; z <= HZ + PD + 0.01; z += (HZ + PD) / 4) ring.push([HX + PD, z]);
  for (let x = HX + PD - (HX + PD) / 6; x >= -HX - PD - 0.01; x -= (HX + PD) / 6) ring.push([x, HZ + PD]);
  for (let z = HZ + PD - (HZ + PD) / 4; z > -HZ - PD + 0.01; z -= (HZ + PD) / 4) ring.push([-HX - PD, z]);
  ring.forEach(([x, z], i) => {
    postItems.push({ x, y: 0, z, s: 1, ry: r() * 6 });
    const nx2 = ring[(i + 1) % ring.length];
    if (!nx2) return;
    const [x2, z2] = nx2;
    const len = Math.hypot(x2 - x, z2 - z);
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, 0.72, z), new THREE.Vector3((x + x2) / 2, 0.45, (z + z2) / 2), new THREE.Vector3(x2, 0.72, z2));
    ropes.push(new THREE.TubeGeometry(curve, Math.max(6, Math.round(len)), 0.025, 4, false));
  });
  instanced(ctx, jitter(new THREE.CylinderGeometry(0.08, 0.1, 0.85, 7, 2).translate(0, 0.42, 0), 0.03, 6, 1), barkMat, postItems, { cast: true, receive: true });
  const rope = new THREE.Mesh(merge(ropes), new THREE.MeshStandardMaterial({ color: 0x8a7350, roughness: 0.9 }));
  rope.castShadow = true;
  ctx.root.add(rope);
  const lanternSpots = ring.filter((_, i) => i % 2 === 0);
  const lanternMat = patch(new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffffff, roughness: 0.4 }), ctx, {
    emissive: 'totalEmissiveRadiance = vec3(1., .62, .25) * (3.5 + .8 * sin(uTime * 7. + vIO.x * 3.) * sin(uTime * 3.1 + vIO.z));',
  });
  instanced(
    ctx,
    new THREE.SphereGeometry(0.09, 10, 8).translate(0, 0.95, 0),
    lanternMat,
    lanternSpots.map(([x, z]) => ({ x, y: 0, z, s: 1 })),
    { cast: false, receive: false },
  );

  /* ------------------------------------------------------------- atmos */
  lightShafts(
    ctx,
    Array.from({ length: ctx.high ? 9 : 5 }, (_, i) => {
      const side = i % 3;
      const x = side === 0 ? -30 - r() * 6 : side === 1 ? 30 + r() * 6 : -20 + r() * 40;
      const z = side === 2 ? -24 - r() * 6 : -16 + r() * 28;
      return { x, z, w: 2.5 + r() * 3, h: 18, tilt: -0.5, ry: 0.9 + (r() - 0.5) * 0.4 };
    }),
    new THREE.Color(1, 0.85, 0.55),
    0.09,
  );
  particles(ctx, {
    count: ctx.high ? 260 : 120,
    box: new THREE.Vector3(60, 4, 44),
    y0: 0.2,
    vel: new THREE.Vector3(0.15, 0.05, 0.1),
    size: new THREE.Vector2(0.09, 0.09),
    color: new THREE.Color(2.2, 2.6, 0.6),
    opacity: 1,
    mode: 'soft',
    jitter: 1.2,
    twinkle: 0.95,
  });
  particles(ctx, {
    count: ctx.high ? 700 : 300,
    box: new THREE.Vector3(60, 8, 44),
    y0: 0,
    vel: new THREE.Vector3(0.3, 0.06, 0.12),
    size: new THREE.Vector2(0.035, 0.035),
    color: new THREE.Color(1.3, 1.15, 0.8),
    opacity: 0.7,
    mode: 'soft',
    jitter: 0.6,
    twinkle: 0.5,
  });
  particles(ctx, {
    count: ctx.high ? 220 : 90,
    box: new THREE.Vector3(60, 10, 44),
    y0: 0,
    vel: new THREE.Vector3(0.9, -0.7, 0.35),
    size: new THREE.Vector2(0.12, 0.09),
    color: new THREE.Color(0.55, 0.35, 0.06),
    color2: new THREE.Color(0.28, 0.4, 0.06),
    opacity: 1,
    mode: 'leaf',
    jitter: 0.8,
  });
}
