// Pure helpers: tone curves, HSL / split-toning uniforms, history labels, auto-balance analysis and the one-tap AI recipes.
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const r2 = v => Math.round(v * 100) / 100

// ---------- tone curves ----------
export const CURVE0 = { m: [[0, 0], [1, 1]], r: [[0, 0], [1, 1]], g: [[0, 0], [1, 1]], b: [[0, 0], [1, 1]] }
const straight = pts => pts.length === 2 && pts[0][0] === 0 && pts[0][1] === 0 && pts[1][0] === 1 && pts[1][1] === 1
export const curvesOn = c => !!c && !['m', 'r', 'g', 'b'].every(k => straight(c[k]))
// monotone cubic (Fritsch-Carlson): smooth, never overshoots between points
export function curveFn(pts) {
  const P = [...pts].sort((a, b) => a[0] - b[0]), n = P.length
  if (n < 2) return x => x
  const dx = [], m = [], d = []
  for (let i = 0; i < n - 1; i++) { dx.push(Math.max(1e-6, P[i + 1][0] - P[i][0])); d.push((P[i + 1][1] - P[i][1]) / dx[i]) }
  m.push(d[0]); for (let i = 1; i < n - 1; i++) m.push(d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2); m.push(d[n - 2])
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = m[i + 1] = 0; continue }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i] }
  }
  return x => {
    if (x <= P[0][0]) return P[0][1]
    if (x >= P[n - 1][0]) return P[n - 1][1]
    let i = 0; while (x > P[i + 1][0]) i++
    const h = dx[i], t = (x - P[i][0]) / h, t2 = t * t, t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * P[i][1] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * P[i + 1][1] + (t3 - t2) * h * m[i + 1]
  }
}
// 256 x RGBA lookup table: each channel = its own curve applied after the master (RGB) curve; amt blends toward a straight line
export function curveLUT(c, amt = 1) {
  if (!curvesOn(c)) return null
  const fm = curveFn(c.m), fr = curveFn(c.r), fg = curveFn(c.g), fb = curveFn(c.b), out = new Uint8Array(256 * 4)
  for (let i = 0; i < 256; i++) {
    const x = i / 255, mm = clamp(fm(x), 0, 1)
    for (const [k, f] of [[0, fr], [1, fg], [2, fb]]) out[i * 4 + k] = Math.round(clamp(x + (clamp(f(mm), 0, 1) - x) * amt, 0, 1) * 255)
    out[i * 4 + 3] = 255
  }
  return out
}

// ---------- HSL mixer & split toning ----------
export const HSL_BANDS = [['Red', '#e5484d'], ['Orange', '#f08a3c'], ['Yellow', '#e8c547'], ['Green', '#46a758'], ['Aqua', '#3cb6c4'], ['Blue', '#3e7bfa'], ['Purple', '#8e5cf0'], ['Magenta', '#d6409f']]
export const HSL0 = { h: Array(8).fill(0), s: Array(8).fill(0), l: Array(8).fill(0) }
export const hslOn = h => !!h && ['h', 's', 'l'].some(k => h[k].some(v => v))
export function hslUniform(h, amt = 1) {
  if (!hslOn(h)) return null
  const a = new Float32Array(24); for (let i = 0; i < 8; i++) { a[i * 3] = h.h[i] * amt; a[i * 3 + 1] = h.s[i] * amt; a[i * 3 + 2] = h.l[i] * amt } return a
}
export const SPLIT0 = { hh: 40, hs: 0, sh: 215, ss: 0, bal: 0 }
export const hueRGB = deg => { const f = n => { const k = (n + deg / 30) % 12; return .5 - .5 * Math.max(-1, Math.min(k - 3, 9 - k, 1)) }; return [f(0), f(8), f(4)] }
export function splitUniform(s, amt = 1) {
  const tint = (deg, sat) => { const c = hueRGB(deg), l = c[0] * .299 + c[1] * .587 + c[2] * .114; return c.map(v => (v - l) * sat * .32 * amt) }
  return { hi: tint(s.hh, s.hs), sh: tint(s.sh, s.ss), bal: s.bal }
}

// ---------- history labels ----------
const ADJ_GROUP = { vasc: 'Adjusted Vascularity', veinTone: 'Adjusted Vascularity', definition: 'Adjusted Vascularity', texProt: 'Adjusted Vascularity', relight: 'Relit the photo', rim: 'Relit the photo',
  smooth: 'Retouched skin', smoothBody: 'Retouched skin', shine: 'Retouched skin', underEye: 'Retouched skin', teeth: 'Retouched skin', eyesBright: 'Retouched skin', hairRemove: 'Removed hair', bgBlur: 'Adjusted Background', bgBW: 'Adjusted Background', bgDim: 'Adjusted Background' }
const TOP = { body: 'Updated Body Proportions', shape: 'Reshaped Face', hsl: 'Adjusted HSL', curves: 'Edited Curves', split: 'Split toning', look: 'Applied Preset', lookAmt: 'Applied Preset', ratio: 'Cropped', rot: 'Straightened', rot90: 'Rotated', flip: 'Flipped', hairHex: 'Hair color', hairAmt: 'Hair color', mot: 'Motion', motAmt: 'Motion', protect: 'Protect background', lightAng: 'Relit the photo', vascMode: 'Adjusted Vascularity' }
export function describe(a, b) {
  const labels = new Set()
  for (const k of Object.keys(b)) {
    if (JSON.stringify(a[k]) === JSON.stringify(b[k])) continue
    if (k === 'adj') { for (const j of Object.keys(b.adj)) if (a.adj[j] !== b.adj[j]) labels.add(ADJ_GROUP[j] || 'Adjusted Light & Color') }
    else labels.add(TOP[k] || 'Edit')
  }
  const l = [...labels]
  return l.length === 0 ? 'Edit' : l.length === 1 ? l[0] : l.length === 2 ? `${l[0]} & ${l[1].replace(/^(Adjusted|Updated) /, '')}` : 'Several edits'
}

// ---------- blend between two parameter sets (AI strength) ----------
export function mixParams(a, b, t) {
  const mix = (x, y) => typeof x === 'number' && typeof y === 'number' ? r2(x + (y - x) * t) : t >= .5 ? y : x
  const out = { ...b }
  for (const k of ['adj', 'body', 'shape']) { out[k] = { ...b[k] }; for (const j of Object.keys(b[k])) out[k][j] = mix(a[k][j], b[k][j]) }
  for (const k of ['lightAng', 'lookAmt']) out[k] = mix(a[k], b[k])
  return out
}

// ---------- photo analysis for Auto-Balance ----------
// d: RGBA bytes of a small copy of the photo. Returns histogram percentiles and a skin-safe colour cast estimate.
export function analyze(d) {
  const H = new Uint32Array(256); let n = 0, R = 0, G = 0, B = 0, cn = 0, sum = 0, sq = 0
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255, l = r * .299 + g * .587 + b * .114
    H[Math.min(255, Math.round(l * 255))]++; n++; sum += l; sq += l * l
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx - mn
    const skin = r > g && g > b && r - b > .06 && sat < .55 // skin tones are left out of the cast estimate, so faces never turn grey/blue
    if (l > .15 && l < .9 && sat < .35 && !skin) { R += r; G += g; B += b; cn++ }
  }
  const pct = q => { let c = 0; for (let i = 0; i < 256; i++) { c += H[i]; if (c >= q * n) return i / 255 } return 1 }
  const mean = sum / n
  return { p1: pct(.01), p5: pct(.05), p50: pct(.5), p95: pct(.95), p99: pct(.995), mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)), cast: cn > n * .03 ? [R / cn, G / cn, B / cn] : null }
}
export function autoBalance(s) {
  const out = {
    exposure: clamp(Math.log2(.46 / Math.max(.05, s.p50)) * .55, -.55, .6),
    contrast: clamp((.22 / Math.max(.05, s.std) - 1) * .3, -.15, .25),
    highlights: s.p99 > .97 ? -.28 : s.p95 > .9 ? -.15 : 0,
    shadows: s.p5 < .06 ? clamp((.08 - s.p5) * 4, 0, .35) : 0,
    whites: s.p99 < .88 ? clamp((.94 - s.p99) * 2, 0, .35) : 0,
    blacks: s.p1 > .07 ? -clamp((s.p1 - .03) * 3, 0, .3) : 0,
    warmth: 0, tint: 0, vibrance: .12,
  }
  if (s.cast) { // gentle grey-world correction on the neutral (non-skin) pixels only
    const [r, g, b] = s.cast
    out.warmth = clamp((b - r) * 2.2, -.3, .3)
    out.tint = clamp((g - (r + b) / 2) * 2.5, -.25, .25)
  }
  for (const k in out) out[k] = r2(out[k])
  return out
}

// ---------- one-tap AI recipes ----------
// ctx: { stats, face, seg, body, side } -> target parameters (built on top of p)
export const AI_RECIPES = [
  { id: 'balance', name: 'Auto-Balance', icon: 'wand', sub: 'Exposure, colour & white balance', steps: ['Reading the histogram', 'Balancing light and colour'] },
  { id: 'portrait', name: 'Portrait Studio', icon: 'smooth', sub: 'Skin, light & depth', steps: ['Analyzing subject', 'Cleaning up skin', 'Refining lighting', 'Separating the background'] },
  { id: 'physique', name: 'Physique Studio', icon: 'muscle', sub: 'Definition, veins & gym light', steps: ['Analyzing subject', 'Finding muscle contours', 'Refining lighting', 'Adding depth'] },
  { id: 'rim', name: 'Rim Light', icon: 'sun', sub: 'Studio edge light', steps: ['Finding the outline', 'Placing the rim light'] },
  { id: 'gym', name: 'Gym Light', icon: 'highlights', sub: 'Overhead dramatic key', steps: ['Analyzing subject', 'Placing the overhead light', 'Shaping shadows'] },
]
export function recipe(id, p, ctx) {
  const A = { ...p.adj }, set = (k, v) => { A[k] = r2(v) }, add = (k, v) => set(k, clamp((A[k] || 0) + v, -1, 1))
  const bal = autoBalance(ctx.stats), withBal = (k = 1) => { for (const [key, v] of Object.entries(bal)) set(key, v * k) }
  let lightAng = p.lightAng ?? 90
  const sideAng = ctx.side > .04 ? 55 : ctx.side < -.04 ? 125 : 90 // light from the brighter side of the person
  if (id === 'balance') withBal(1)
  if (id === 'portrait') {
    withBal(.85)
    if (ctx.face) { set('smooth', .38); set('underEye', .45); set('shine', .35); set('teeth', .3); set('eyesBright', .25) }
    if (ctx.seg) { set('smoothBody', .12); set('bgBlur', .32); set('relight', .22); set('rim', .14); lightAng = sideAng }
    set('sharpen', .12)
  }
  if (id === 'physique') {
    withBal(.8); add('contrast', .08); set('dehaze', .1); set('sharpen', .14)
    if (ctx.seg) { set('definition', .45); set('vasc', .38); set('veinTone', .45); set('texProt', .6); set('relight', .38); set('rim', .22); set('bgDim', .22); lightAng = sideAng === 90 ? 100 : sideAng }
    if (ctx.face) { set('shine', .3); set('underEye', .3) }
  }
  if (id === 'rim') { if (ctx.seg) { set('rim', .55); set('relight', .15); lightAng = sideAng === 90 ? 60 : sideAng } }
  if (id === 'gym') {
    add('contrast', .12); set('blacks', -.15); set('highlights', -.1)
    if (ctx.seg) { set('relight', .6); set('rim', .12); set('bgDim', .3); set('definition', .35); set('vasc', .2) }
    lightAng = 90
  }
  return { ...p, adj: A, lightAng }
}
