// Body reshape: turns a detected pose (MediaPipe pose landmarks, normalised, y down) and the Body sliders
// into up to 16 smooth warps that the shader applies (see bodyOp in gl.js).
// Every warp is a "pull" toward or away from the body's own bones, so muscles grow along the limb,
// arms stretch along the arm, and the waist pinches toward the spine — never a generic blob.
export const BODY_DEFAULT = { muscle: 0, arms: 0, armLen: 0, shoulders: 0, chest: 0, waist: 0, hips: 0, legs: 0, slim: 0, head: 0 }
export const NO_BODY = { n: 0, A: new Float32Array(64), B: new Float32Array(64) }
const T = { thick: 0, long: 1, point: 2, band: 3, stretch: 4, shift: 5 }

export function bodyOps(pose, aspect, b) {
  if (!pose || !Object.values(b).some(v => v)) return NO_BODY
  const A = new Float32Array(64), B = new Float32Array(64); let n = 0
  const P = i => [pose[i].x * aspect, 1 - pose[i].y]
  const vis = (...ids) => ids.every(i => (pose[i].visibility ?? 1) > .35)
  const add = (type, a, bb, R, k) => { if (n >= 16 || !k || !isFinite(R) || R <= 0) return; A.set([a[0], a[1], bb[0], bb[1]], n * 4); B.set([R, k, type, 0], n * 4); n++ }
  const lerp = (a, c, t) => [a[0] + (c[0] - a[0]) * t, a[1] + (c[1] - a[1]) * t]
  const len = (a, c) => Math.hypot(a[0] - c[0], a[1] - c[1])
  if (!vis(11, 12)) return NO_BODY
  const sL = P(11), sR = P(12), sMid = lerp(sL, sR, .5), sw = len(sL, sR)
  const hipsOK = vis(23, 24), hL = hipsOK ? P(23) : [sL[0], sL[1] - sw * 1.4], hR = hipsOK ? P(24) : [sR[0], sR[1] - sw * 1.4]
  const hMid = lerp(hL, hR, .5), torso = Math.max(sw * .8, len(sMid, hMid))
  const m = b.muscle, Ra = .13 * sw, Rf = .105 * sw
  // arms: thickness (Arms + Muscle - Slim) and length
  const armK = .5 * b.arms + .4 * m - .3 * b.slim
  for (const [s, e, w] of [[11, 13, 15], [12, 14, 16]]) {
    if (vis(s, e)) add(T.thick, P(s), P(e), Ra, armK)
    if (vis(e, w)) add(T.thick, P(e), P(w), Rf, armK * .8)
  }
  for (const [s, w] of [[11, 15], [12, 16]]) if (vis(s, w)) add(T.long, P(s), P(w), Ra * 1.5, .16 * b.armLen)
  // shoulders: push each shoulder outward along the shoulder line
  const shK = .4 * b.shoulders + .15 * m
  if (shK) for (const [s, o] of [[sL, sR], [sR, sL]]) { const d = len(s, o) || 1; add(T.shift, s, [(s[0] - o[0]) / d, (s[1] - o[1]) / d], .45 * sw, shK) }
  // chest: grow two points between the shoulders and the hips
  const chK = .3 * b.chest + .15 * m
  if (chK) for (const [s, h] of [[sL, hL], [sR, hR]]) { const c = lerp(lerp(s, h, .25), lerp(sMid, hMid, .25), .2); add(T.point, c, c, .34 * sw, chK) }
  // waist and hips: pinch toward the body's centre line (positive = slimmer)
  const hw = Math.max(len(hL, hR) / 2, sw * .3)
  const waist = lerp(sMid, hMid, .8), wK = .2 * b.waist + .08 * m + .12 * b.slim
  if (wK && hipsOK) add(T.band, waist, [hw * 1.25, 0], .22 * torso, wK)
  const hpK = .17 * b.hips + .1 * b.slim
  if (hpK && hipsOK) add(T.band, [hMid[0], hMid[1] - .08 * torso], [hw * 1.35, 0], .2 * torso, hpK)
  // thighs (Slim)
  if (b.slim) for (const [h, k] of [[23, 25], [24, 26]]) if (vis(h, k)) add(T.thick, P(h), P(k), .2 * sw, -.25 * b.slim)
  // legs: stretch everything below the hips (feet move down)
  if (b.legs && hipsOK) add(T.stretch, [hMid[0], hMid[1] - .06 * torso], [sw * .95, 0], .3 * torso, .15 * b.legs)
  // head size
  if (b.head && vis(0)) { const nose = P(0); const c = [nose[0], nose[1] + .05 * sw]; add(T.point, c, c, .62 * sw, .22 * b.head) }
  return { n, A, B }
}
