import * as T from 'three'
import { type Ctx, fbm2, patch, smooth } from '../arena/common.ts'
import type { Field } from './field.ts'
import type { Theme } from './theme.ts'
import { finish, type Job } from '../slice.ts'

export const CHUNK = 32

/** Terrain height: exactly 0 on walkable ground, low lips at the edges, rising inland but never hiding floor to the north. */
export function heightFn(field: Field, th: Theme): (x: number, z: number) => number {
  const city = th.biome === 'rain'
  return (x, z) => {
    const s = field.sdAt(x, z)
    if (s < -0.05) return 0
    const n = fbm2(x * 0.16 + 3.1, z * 0.16 - 1.7, 3)
    const r = fbm2(x * 0.62 - 7, z * 0.62 + 2, 2)
    const e = s - 0.15 - n * th.wobble
    if (e <= 0) return 0
    let h: number
    if (city) {
      // poured concrete barrier with a chamfered top, then a raised plinth for buildings
      h = th.lip * smooth(0, 0.32, e) + 0.08 * smooth(0.5, 0.6, e) - 0.1 * smooth(0.9, 1.05, e)
      h += 0.25 * smooth(1.4, 1.6, e)
    } else {
      h = th.lip * smooth(0, th.lipW, e) * (0.75 + r * 0.5)
      h += th.rise * smooth(1.5, 9, e) * (0.35 + n * 1.3) + Math.pow(r, 3) * 1.6 * smooth(0.6, 2, e)
      if (th.biome === 'lava')
        h += Math.abs(Math.sin(x * 1.7 + r * 4) * Math.cos(z * 1.3 - r * 3)) * 0.35 * smooth(0.3, 1.2, e)
      if (th.pits > 0) {
        const p = fbm2(x * 0.07 - 11, z * 0.07 + 5, 3)
        const pit = smooth(0.48, 0.58, p) * smooth(1.6, 3.2, e)
        h = h * (1 - pit) + (th.biome === 'lava' ? -0.9 : -2.2) * pit
      }
    }
    const cap = th.lip + 0.35 + field.northAt(x, z) * 1.55
    return Math.min(h, cap)
  }
}

const VERT_HEAD = 'attribute float aSd; varying float vSd;'
const FRAG_HEAD = /* glsl */ `
varying float vSd;
// Descending fades have defined behavior even on strict mobile drivers.
float fade(float hi, float lo, float x) { return 1. - smoothstep(lo, hi, x); }
`

/** Procedural PBR surface shading for floor and walls of the four biomes, all in world space. */
const PRE = /* glsl */ `
vec2 P = vW.xz;
float up = clamp(vWN.y, 0., 1.);
float fl = fade(.22, .03, vW.y) * smoothstep(.8, .97, up);
float sd = vSd;
vec3 colF; vec3 colW; float rF; float rW; float hF = 0.; float hW = 0.; float mF = 0.; float mW = 0.;
vec3 emi = vec3(0.);
float n1 = fbm(P * .35);
// Keep grain in the albedo. Filter the finest octave as it approaches pixel size.
float footprint = max(length(dFdx(P)), length(dFdy(P)));
float detail = 1. - smoothstep(.03, .065, footprint);
vec2 grain = P * 2.25 + 7.;
float n2 = .5 * vnoise(grain) + .25 * vnoise(OCT_M * grain)
         + .125 * mix(.5, vnoise(OCT_M * OCT_M * grain), detail);
#if defined(B_RAIN)
  // ---- wet industrial plaza: poured panels, drains, hazard paint, puddles with rain rings
  vec2 q = P + 4.;
  vec2 cell = floor(q / 4.);
  vec2 f = q - cell * 4. - 2.;
  float hc = hash12(cell);
  float seam = smoothstep(-.07, -.02, rectSd(f, vec2(1.98)));
  colF = mix(vec3(.085, .09, .1), vec3(.16, .16, .17), hc * .6 + n1 * .5) * (.85 + n2 * .3);
  colF *= 1. - seam * .6;
  rF = .72 + n2 * .2;
  hF = -seam * .135 + n2 * .085;
  // bolted steel plates on a quarter of the panels
  float plate = step(.78, hc);
  float tread = abs(fract((f.x + f.y) * 2.6) - .5) * abs(fract((f.x - f.y) * 2.6) - .5);
  colF = mix(colF, vec3(.2, .21, .23) * (.8 + n2 * .4), plate * (1. - seam));
  hF += plate * smoothstep(.02, .06, tread) * .067 * detail;
  mF = plate * .64;
  // drain grates
  float dr = length(f - vec2(.9, -.8));
  float grate = step(.88, fract(hc * 13.7)) * fade(.5, .46, dr);
  float slots = step(.5, fract(f.x * 7.));
  colF = mix(colF, vec3(.03) + slots * .05, grate);
  hF -= grate * (1. - slots) * .09;
  mF = max(mF, grate * .8);
  // painted tile codes + hazard chevrons along the barrier foot
  vec2 tc = mod(P + 4., 8.) - 4.;
  float ring = fade(.06, 0., abs(length(tc) - 2.7)) * step(.55, hash12(floor((P + 4.) / 8.)));
  float band = smoothstep(-1.25, -1.15, sd) * fade(-.45, -.55, sd);
  float chev = step(.5, fract((P.x + P.y) * .55));
  float wear = smoothstep(.25, .6, fbm(P * 1.7 + 3.));
  vec3 paint = mix(vec3(.02), vec3(.95, .62, .06), chev);
  colF = mix(colF, paint * .8, band * wear);
  colF = mix(colF, vec3(.65, .67, .7), ring * wear * .28);
  // puddles (glossy, dark) with animated rain rings
  float pud = smoothstep(.56, .62, fbm3(P * .11) + .12 * n2) * (1. - seam * .7);
  vec2 g = floor(P * 1.4); vec2 lf = fract(P * 1.4) - .5 - (hash22(g) - .5) * .5;
  float ph = fract(uTime * .85 + hash12(g));
  // Cover a full pixel at the thin edge of each expanding ripple.
  float width = max(.035, footprint * 1.4);
  float rr = fade(width, 0., abs(length(lf) - ph * .48)) * (1. - ph) * .035 / width;
  colF = mix(colF, colF * .31, pud);
  rF = mix(rF, .145 + n2 * .07, pud);
  hF = mix(hF, rr * .04 + n2 * .008, pud);
  // accent guide light at the foot of every barrier
  emi += uAccent * fade(.1, 0., abs(sd + .32)) * (1.6 + .6 * sin(uTime * 2.3 - (P.x + P.y) * .35));
  // walls: board-formed concrete with rain streaks and an inset light strip
  float along = dot(P, vec2(.7071));
  float streak = fbm(vec2(along * 3., vW.y * .35 - uTime * .0));
  colW = mix(vec3(.2, .21, .23), vec3(.34, .35, .37), streak) * (.75 + .25 * smoothstep(0., .6, vW.y));
  float form = fade(.02, 0., abs(fract(vW.y * 2.5) - .5) - .47);
  hW = form * .3 + streak * .3;
  rW = .55 + streak * .3;
  float strip = fade(.04, .0, abs(vW.y - .78)) * (1. - up);
  emi += uAccent * strip * 2.2;
  colW = mix(colW, vec3(.12, .12, .13) * (.8 + n2 * .3), smoothstep(.6, .9, up) * step(.5, vW.y));
#elif defined(B_LAVA)
  // ---- cooled basalt crust with incandescent seams, ash drifts
  vec3 v = voronoi(P * .32 + fbm3(P * .4) * .8);
  float crack = fade(.07, .0, v.y);
  float fine = fade(.035, 0., voronoi(P * 1.4 + 3.).y) * smoothstep(.4, .6, n1);
  colF = mix(vec3(.07, .062, .06), vec3(.19, .17, .155), v.z * .27 + n2 * .3 + n1 * .3);
  colF = mix(colF, vec3(.36, .34, .32), smoothstep(.6, .85, fbm3(P * .17 - 3.)) * .7);
  colF = mix(colF, vec3(.02, .015, .015), max(crack * .85, fine * .48));
  rF = .86 - v.z * .15;
  hF = -crack * .7 - fine * .25 + n2 * .2 + v.x * .15;
  float heat = .55 + .45 * sin(uTime * 1.3 + v.z * 30. + n1 * 6.);
  float hot = smoothstep(.55, .72, fbm3(P * .09 + 4.));
  vec3 lavaC = mix(vec3(1., .3, .04), uAccent, .3);
  emi += lavaC * crack * heat * hot * .82 + lavaC * crack * .05;
  emi += lavaC * fade(.3, 0., abs(sd + .2)) * .6 * (.6 + .4 * heat);
  float strata = sin(vW.y * 5. + fbm(vec2(dot(P, vec2(.6, .8)) * .7, vW.y)) * 5.);
  colW = mix(vec3(.025, .022, .024), vec3(.09, .065, .055), .5 + .5 * strata) * (.7 + n2 * .5);
  hW = strata * .3 + n2 * .6;
  rW = .7 + .2 * n2;
  float glow = fade(.12, .0, voronoi(vec2(dot(P, vec2(.7071)) * .9, vW.y * 1.3)).y) * fade(.85, .4, up);
  emi += lavaC * glow * heat * hot * .7;
  float pool = fade(-.35, -.75, vW.y);
  vec2 flow = P * .3 + vec2(uTime * .06, uTime * .03);
  float lf2 = fbm(flow + fbm(flow * 2.) * 1.5);
  vec3 molten = mix(vec3(.9, .12, .01), vec3(1., .45, .08), lf2 * lf2) * 1.15;
  float skin = smoothstep(.45, .7, lf2);
  colW = mix(colW, vec3(.05), pool);
  emi += mix(molten, molten * .15, skin) * pool;
  rW = mix(rW, .35, pool);
#elif defined(B_FOREST)
  // ---- loam, moss and leaf litter with worn flagstone trails down the middle of paths
  vec3 soil = vec3(.11, .08, .055) * (.8 + n2 * .4);
  vec3 moss = vec3(.11, .19, .05) * (.8 + n2 * .5);
  colF = mix(soil, moss, smoothstep(.35, .7, n1 + sd * -.03));
  vec3 lv = voronoi(P * 3.1);
  float leaf = step(.72, lv.z) * fade(.3, .1, lv.x);
  colF = mix(colF, mix(vec3(.36, .17, .04), vec3(.42, .32, .08), hash12(vec2(lv.z * 91.))), leaf * .8);
  hF = n2 * .5 + leaf * .2;
  rF = .9;
  vec3 st = voronoi(P * .75);
  float path = fade(-2.4, -3.6, sd + n1 * 1.2);
  float stone = smoothstep(.05, .16, st.y) * path;
  colF = mix(colF, vec3(.22, .23, .2) * (.64 + st.z * .56) * (.8 + n2 * .3), stone);
  hF += stone * (.38 + n2 * .24);
  rF = mix(rF, .7, stone);
  float rock = fbm(vW.xz * .9 + vW.y * .7);
  colW = mix(vec3(.13, .13, .12), vec3(.25, .25, .22), rock) * (.8 + n2 * .3);
  float mossW = smoothstep(.45, .8, up + (rock - .5) * .6);
  colW = mix(colW, vec3(.1, .2, .045) * (.8 + n2 * .5), mossW);
  hW = rock * .8 + n2 * .3;
  rW = .85;
  // fireflies of the element: bioluminescent fungus specks at the wall foot
  float spec = step(.93, voronoi(P * 2.).z) * fade(.2, .05, voronoi(P * 2.).x) * smoothstep(-.8, .2, sd) * fade(1.5, .5, sd);
  emi += uAccent * spec * (.8 + .6 * sin(uTime * 2. + P.x * 3.));
#else
  // ---- abyssal sand ripples, caustics, glowing reef polyps
  vec2 w2 = P + vec2(fbm3(P * .2), fbm3(P * .2 + 9.)) * 4.;
  float rip = sin(dot(w2, vec2(.8, .6)) * 3.4);
  colF = mix(vec3(.085, .12, .12), vec3(.2, .21, .17), n1) * (.85 + rip * .08 + n2 * .15);
  hF = rip * .35 + n2 * .2;
  rF = .92;
  vec3 sh = voronoi(P * 1.6);
  float shell = step(.9, sh.z) * fade(.22, .12, sh.x);
  colF = mix(colF, vec3(.55, .48, .42), shell * .68);
  vec3 rv = voronoi(vec2(dot(P, vec2(.7071)) * 1.3, vW.y * 1.3) + P * .3);
  colW = mix(vec3(.06, .1, .11), vec3(.16, .2, .18), fbm(P * .8 + vW.y)) * (.8 + n2 * .3);
  colW = mix(colW, vec3(.03, .05, .06), fade(.2, .05, rv.x) * .7);
  hW = -fade(.25, .05, rv.x) * .9 + n2 * .4;
  rW = .8;
  float polyp = step(.86, rv.z) * fade(.12, .02, rv.x);
  emi += uAccent * polyp * (1.2 + .8 * sin(uTime * 1.7 + rv.z * 40.));
  colW = mix(colW, vec3(.12, .22, .14), smoothstep(.6, .9, up) * .6);
  float trench = fade(-.6, -1.8, vW.y);
  colW = mix(colW, vec3(.0, .01, .02), trench);
  emi += uAccent * trench * smoothstep(.85, 1., voronoi(P * 3.).z) * .5;
  float cst = min(caustic(mod(P * .3, 6.2831) - 250., uTime * .55), 2.) * (.5 + .5 * up);
  emi += vec3(.25, .65, .75) * cst * .32;
  emi += uAccent * fade(.14, 0., abs(sd + .25)) * .55;
#endif
// Ambient occlusion at wall feet and mottled large-scale lighting.
float shade = mix(.53,1.,smoothstep(.0,2.1,abs(sd)));
float cloud = fbm3(P * .09 + vec2(uTime * .021, 0.));
#if defined(B_RAIN)
  // Dark wet surfaces catch narrow bands of reflected signage. The distorted
  // reflection stays anchored to the street as the camera moves.
  float wet = pud * (.65 + .35 * n2);
  vec2 mirror = P + vec2(.4, .55) * (n2 + rr) + cloud * 1.5;
  float signage = pow(max(0.,cos(mirror.x*.87+sin(mirror.y*.3))),12.);
  vec3 neon = mix(vec3(.032,.27,.54),vec3(.69,.14,.026),smoothstep(.4,.65,cloud));
  emi += neon * wet * signage * (.14+.53*n1) * smoothstep(.18,.58,n2) * fl;
  colF *= vec3(.48,.57,.72) * (.47+.74*cloud);
  // Hairline rubber scuffs and stippled runoff collect between plates.
  float rubber = fade(.12,.03,abs(fract(dot(P,vec2(.14,.08))+cloud*.19)-.5)-.04);
  colF *= 1.-rubber*.38*smoothstep(.35,.58,n2);
#elif defined(B_LAVA)
  vec3 moltenEdge=vec3(1.,.125,.009);
  float fissure=fade(.067,.0,v.y);
  float heatMap=smoothstep(.18,.67,n1+cloud*.3);
  emi += moltenEdge*fl*heatMap*(.078*fade(.3,.03,v.y)+fissure*(.16+heat*.68));
  colF *= vec3(.5,.4,.36)*(.55+.6*cloud);
#elif defined(B_FOREST)
  // Irregular clearings break up the stone path. Dappled sunlight drifts
  // independently of the moss and the specular leaf litter.
  float clearing=smoothstep(.32,.68,fbm3(P*.21 + n2*.28));
  float sunfleck=smoothstep(.36,.6,fbm3(P*.38+cloud+uTime*.019)+.22*(n2-.5));
  colF=mix(colF,mix(soil*.6,moss,n2),clearing*.91);
  colF *= mix(vec3(.26,.39,.35),vec3(1.54,1.34,.9),sunfleck);
  hF += n2*clearing*.4;
#else
  // Two moving refracted light networks across rippled sand.
  vec2 bent=P*.43+vec2(n1,cloud)+vec2(.24,-.17)*sin(P.yx*.9+uTime*.48);
  float braid=voronoi(bent+uTime*.044).y;
  float caustics=fade(.14,.0,braid)*(.3+.7*cloud);
  emi += vec3(.057,.174,.167)*caustics*fl;
  colF *= mix(vec3(.23,.48,.54),vec3(.62,.95,.93),smoothstep(.22,.67,cloud+n1*.12));
#endif
vec3 alb = mix(colW, colF, fl)*shade;
diffuseColor.rgb = alb;
float tRough = mix(rW, rF, fl);
float tMetal = mix(mW, mF, fl);
float tH = mix(hW, hF, fl);
`

export function buildSurface(ctx: Ctx, field: Field, th: Theme): void {
  finish(surfaceJob(ctx, field, th))
}

/** `buildSurface` as a resumable job (see slice.ts): it pauses between rows of vertices. */
export function* surfaceJob(ctx: Ctx, field: Field, th: Theme): Job {
  const h = heightFn(field, th)
  const step = ctx.high ? 0.6 : 1.1
  const defines: Record<string, string> = { [`B_${th.biome.toUpperCase()}`]: '' }
  const mat = patch(new T.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0 }), ctx, {
    uniforms: { uAccent: { value: th.accent } },
    vertexHead: VERT_HEAD,
    vertex: 'vSd = aSd;',
    fragHead: FRAG_HEAD,
    pre: PRE,
    roughness: 'roughnessFactor = tRough;',
    metalness: 'metalnessFactor = tMetal;',
    normal: 'normal = bumpN(normal, tH, mix(.44, .29, fl));',
    emissive: 'totalEmissiveRadiance += emi;',
  })
  mat.defines = { ...mat.defines, ...defines }
  const e = step * 0.5
  for (let cz = field.z0; cz < field.z1; cz += CHUNK)
    for (let cx = field.x0; cx < field.x1; cx += CHUNK) {
      const x1 = Math.min(field.x1, cx + CHUNK)
      const z1 = Math.min(field.z1, cz + CHUNK)
      // flat floor chunks far from any wall get a coarse grid
      let maxSd = -1e9
      for (let z = cz; z <= z1; z += 2)
        for (let x = cx; x <= x1; x += 2) maxSd = Math.max(maxSd, field.sdAt(x, z))
      const st = maxSd < -2 ? 4 : step
      const nx = Math.max(1, Math.round((x1 - cx) / st))
      const nz = Math.max(1, Math.round((z1 - cz) / st))
      const count = (nx + 1) * (nz + 1)
      const pos = new Float32Array(count * 3)
      const nor = new Float32Array(count * 3)
      const sdA = new Float32Array(count)
      const v = new T.Vector3()
      let k = 0
      for (let j = 0; j <= nz; j++) {
        yield
        for (let i = 0; i <= nx; i++) {
          const x = cx + ((x1 - cx) * i) / nx
          const z = cz + ((z1 - cz) * j) / nz
          const y = h(x, z)
          pos[k * 3] = x
          pos[k * 3 + 1] = y
          pos[k * 3 + 2] = z
          if (y === 0 && maxSd < -2) v.set(0, 1, 0)
          else v.set(h(x - e, z) - h(x + e, z), 2 * e, h(x, z - e) - h(x, z + e)).normalize()
          nor[k * 3] = v.x
          nor[k * 3 + 1] = v.y
          nor[k * 3 + 2] = v.z
          sdA[k] = field.sdAt(x, z)
          k++
        }
      }
      const idx: number[] = []
      for (let j = 0; j < nz; j++)
        for (let i = 0; i < nx; i++) {
          const a = j * (nx + 1) + i
          const b = a + 1
          const c = a + nx + 1
          const d = c + 1
          idx.push(a, c, b, b, c, d)
        }
      const g = new T.BufferGeometry()
      g.setAttribute('position', new T.BufferAttribute(pos, 3))
      g.setAttribute('normal', new T.BufferAttribute(nor, 3))
      g.setAttribute('aSd', new T.BufferAttribute(sdA, 1))
      g.setIndex(count > 65535 ? new T.Uint32BufferAttribute(idx, 1) : new T.Uint16BufferAttribute(idx, 1))
      g.computeBoundingSphere()
      g.computeBoundingBox()
      const m = new T.Mesh(g, mat)
      m.receiveShadow = true
      m.castShadow = maxSd > 0
      m.name = 'terrain:chunk'
      ctx.root.add(m)
    }
}
