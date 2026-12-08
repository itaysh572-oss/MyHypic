// Face + body reshape as ONE smooth displacement field.
// Every tool adds a soft, bone/feature-aligned offset into a low-res grid (in "a-space": x scaled by aspect, y up),
// then the grid is blurred, so the final warp has no ridges, creases or lumps however many tools are stacked.
// The shader samples it per pixel (backward mapping: output pixel shows the photo at p - offset).

export const FACE_DEFAULT = { slim: 0, jaw: 0, chin: 0, forehead: 0, eyes: 0, eyeDist: 0, nose: 0, noseLen: 0, lips: 0, mouth: 0, smile: 0 }
export const BODY_DEFAULT = { muscle: 0, arms: 0, armLen: 0, shoulders: 0, taper: 0, chest: 0, waist: 0, hips: 0, height: 0, torso: 0, legs: 0, slim: 0, head: 0 }

const LONG = 384
const g3 = t => (t >= 1 ? 0 : (1 - t * t) ** 3)               // compact, C2-smooth bump (1 at 0, 0 at 1)
const ramp = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

export function buildField({ aspect, faces = [], shape = FACE_DEFAULT, pose = null, body = BODY_DEFAULT, mask = null }) {
  const faceOn = faces.length && Object.values(shape).some(v => v)
  const bodyOn = pose && Object.values(body).some(v => v)
  if (!faceOn && !bodyOn) return null
  const gw = aspect >= 1 ? LONG : Math.max(8, Math.round(LONG * aspect)), gh = aspect >= 1 ? Math.max(8, Math.round(LONG / aspect)) : LONG
  const ox = new Float32Array(gw * gh), oy = new Float32Array(gw * gh)
  // run fn(px, py, idx) for every cell whose centre lies in the a-space box
  const each = (x0, y0, x1, y1, fn) => {
    const i0 = Math.max(0, Math.floor(x0 / aspect * gw)), i1 = Math.min(gw - 1, Math.ceil(x1 / aspect * gw))
    const j0 = Math.max(0, Math.floor(y0 * gh)), j1 = Math.min(gh - 1, Math.ceil(y1 * gh))
    for (let j = j0; j <= j1; j++) { const py = (j + .5) / gh; for (let i = i0; i <= i1; i++) fn((i + .5) / gw * aspect, py, j * gw + i) }
  }
  const P = l => [l.x * aspect, 1 - l.y]
  if (faceOn) for (const f of faces) faceOps(f, shape, P, each, ox, oy)
  if (bodyOn) bodyOps(pose, body, P, each, ox, oy, aspect, mask)
  // blur the field twice with a 5-tap binomial kernel: removes any remaining kinks
  blur(ox, gw, gh); blur(oy, gw, gh); blur(ox, gw, gh); blur(oy, gw, gh)
  // pack to 16-bit fixed point (same encoding as the liquify field), rows bottom-up
  const bytes = new Uint8Array(gw * gh * 4)
  for (let k = 0; k < gw * gh; k++) {
    const a = Math.min(65535, Math.max(0, Math.round(Math.max(-.49, Math.min(.49, ox[k] / aspect)) * 65535 + 32768)))
    const b = Math.min(65535, Math.max(0, Math.round(Math.max(-.49, Math.min(.49, oy[k])) * 65535 + 32768)))
    bytes[k * 4] = a >> 8; bytes[k * 4 + 1] = a & 255; bytes[k * 4 + 2] = b >> 8; bytes[k * 4 + 3] = b & 255
  }
  return { w: gw, h: gh, bytes }
}
function blur(a, w, h) {
  const t = new Float32Array(a.length), K = [1, 4, 6, 4, 1]
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -2; k <= 2; k++) s += a[y * w + Math.min(w - 1, Math.max(0, x + k))] * K[k + 2]; t[y * w + x] = s / 16 }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = -2; k <= 2; k++) s += t[Math.min(h - 1, Math.max(0, y + k)) * w + x] * K[k + 2]; a[y * w + x] = s / 16 }
}

// ---------------- face (works in the face's own tilted frame) ----------------
// Convention for every tool: (dx, dy) = the direction the photo content moves at that point.
function faceOps(lm, S, P, each, ox, oy) {
  const L = P(lm[234]), R = P(lm[454]), F = Math.hypot(R[0] - L[0], R[1] - L[1])
  if (!(F > 1e-4)) return
  const C = [(L[0] + R[0]) / 2, (L[1] + R[1]) / 2]
  const rx = [(R[0] - L[0]) / F, (R[1] - L[1]) / F], up = [-rx[1], rx[0]]           // face right / up axes
  const loc = p => [(p[0] - C[0]) * rx[0] + (p[1] - C[1]) * rx[1], (p[0] - C[0]) * up[0] + (p[1] - C[1]) * up[1]]
  const lp = i => loc(P(lm[i]))
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const eyeL = mid(lp(33), lp(133)), eyeR = mid(lp(362), lp(263)), eyeW = (dist(lp(33), lp(133)) + dist(lp(362), lp(263))) / 2
  const eyeY = (eyeL[1] + eyeR[1]) / 2, nose = lp(1), mouth = mid(lp(13), lp(14)), chin = lp(152), top = lp(10)
  const mouthW = Math.max(dist(lp(61), lp(291)), .2 * F), browY = eyeY + (top[1] - eyeY) * .35, cornerL = lp(61), cornerR = lp(291)
  const box = 1.35 * F
  each(C[0] - box, C[1] - box * 1.5, C[0] + box, C[1] + box * 1.3, (px, py, i) => {
    const [x, y] = loc([px, py]); let dx = 0, dy = 0
    const wx = g3(Math.max(0, Math.abs(x) - .3 * F) / (.75 * F))                       // full across the face, fades past the cheeks
    if (S.slim) dx -= x * .1 * S.slim * wx * bandY(y, chin[1] - .1 * F, eyeY, .35 * F)   // cheeks + jaw toward the centre
    if (S.jaw) dx -= x * .15 * S.jaw * wx * bandY(y, chin[1] - .05 * F, mouth[1], .3 * F) * (1 - .4 * g3(Math.abs(x) / (.15 * F))) // V-line: lower jaw
    if (S.chin) dy -= .07 * F * S.chin * g3(Math.hypot(x - chin[0], (y - chin[1]) * .85) / (.42 * F)) * (y < mouth[1] ? 1 : 1 - ramp(mouth[1], mouth[1] + .12 * F, y)) // + = longer chin
    if (S.forehead) dy += Math.max(0, y - browY) * .22 * S.forehead * g3(Math.hypot(x / 1.15, y - top[1]) / (.7 * F))              // + = taller forehead
    for (const e of [eyeL, eyeR]) {
      const d = Math.hypot(x - e[0], (y - e[1]) * 1.25)
      if (S.eyes) { const w = g3(d / (1.15 * eyeW)) * .3 * S.eyes; dx += (x - e[0]) * w; dy += (y - e[1]) * w }
      if (S.eyeDist) dx += Math.sign(e[0]) * .05 * F * S.eyeDist * g3(d / (1.5 * eyeW))
    }
    if (S.nose) dx -= (x - nose[0]) * .26 * S.nose * g3(Math.hypot((x - nose[0]) / .28, (y - (nose[1] + eyeY) / 2 + .04 * F) / .42) / F) // + = slimmer nose
    if (S.noseLen) dy -= .04 * F * S.noseLen * g3(Math.hypot(x - nose[0], (y - nose[1]) * 1.2) / (.2 * F))                       // + = longer nose
    if (S.lips || S.mouth) {
      const w = g3(Math.hypot((x - mouth[0]) / (mouthW * .95), (y - mouth[1]) / (mouthW * .55)))
      if (S.lips) { dy += (y - mouth[1]) * .4 * S.lips * w; dx += (x - mouth[0]) * .06 * S.lips * w }                          // + = fuller lips
      if (S.mouth) dx += (x - mouth[0]) * .2 * S.mouth * w                                                                       // + = wider mouth
    }
    if (S.smile) for (const c of [cornerL, cornerR]) dy += .03 * F * S.smile * g3(Math.hypot(x - c[0], y - c[1]) / (.2 * F))  // corners up
    if (dx || dy) { ox[i] += dx * rx[0] + dy * up[0]; oy[i] += dx * rx[1] + dy * up[1] }
  })
}
// scale around a centre by (1+k): uniform inside rIn, smooth fade to zero by rOut (no lumps, no folds)
function scaleAround(c, rIn, rOut, k, each, ox, oy) {
  if (!k) return
  const r1 = rIn * (1 + Math.max(0, k)), m1 = r1 * k / (1 + k)
  each(c[0] - rOut, c[1] - rOut, c[0] + rOut, c[1] + rOut, (px, py, i) => {
    const d = Math.hypot(px - c[0], py - c[1]); if (d < 1e-7) return
    const mag = d <= r1 ? d * k / (1 + k) : m1 * g3((d - r1) / (rOut - r1))
    ox[i] += (px - c[0]) / d * mag; oy[i] += (py - c[1]) / d * mag
  })
}
// a soft vertical band from y0 (bottom) to y1 (top), fading out over `soft` on both sides
const bandY = (y, y0, y1, soft) => ramp(y0 - soft, y0, y) * (1 - ramp(y1, y1 + soft, y))

// ---------------- body ----------------
function bodyOps(pose, B, P, each, ox, oy, aspect, mask) {
  const vis = (...ids) => ids.every(i => (pose[i]?.visibility ?? 1) > .35)
  if (!vis(11, 12)) return
  const sL = P(pose[11]), sR = P(pose[12]), sw = Math.hypot(sL[0] - sR[0], sL[1] - sR[1])
  const sMid = [(sL[0] + sR[0]) / 2, (sL[1] + sR[1]) / 2]
  const hipsOK = vis(23, 24), hL = hipsOK ? P(pose[23]) : [sL[0], sL[1] - 1.4 * sw], hR = hipsOK ? P(pose[24]) : [sR[0], sR[1] - 1.4 * sw]
  const hMid = [(hL[0] + hR[0]) / 2, (hL[1] + hR[1]) / 2], torso = Math.max(.8 * sw, Math.hypot(sMid[0] - hMid[0], sMid[1] - hMid[1]))
  // measure how wide the person really is at a point, perpendicular to a direction (uses the person mask)
  const inside = (x, y) => { if (!mask) return 0; const u = Math.floor(x / aspect * mask.w), v = Math.floor((1 - y) * mask.h); return u < 0 || v < 0 || u >= mask.w || v >= mask.h ? 0 : mask.d[v * mask.w + u] }
  const halfWidth = (p, n, max, fallback) => {
    if (!mask || inside(p[0], p[1]) < .5) return fallback
    const step = max / 40; let a = 0, b = 0
    while (a < max && inside(p[0] + n[0] * a, p[1] + n[1] * a) > .5) a += step
    while (b < max && inside(p[0] - n[0] * b, p[1] - n[1] * b) > .5) b += step
    const w = (a + b) / 2
    return w > fallback * .4 && w < max * .98 ? w : fallback
  }
  const m = B.muscle, arms = []
  // ---- arms: thickness along the whole arm (shoulder -> elbow -> wrist), measured width ----
  const armK = .42 * B.arms + .32 * m - .3 * B.slim, lenK = .14 * B.armLen
  for (const [s, e, w] of [[11, 13, 15], [12, 14, 16]]) {
    if (!vis(s, e)) continue
    const A = P(pose[s]), E = P(pose[e]), W = vis(w) ? P(pose[w]) : [E[0] + (E[0] - A[0]) * .9, E[1] + (E[1] - A[1]) * .9]
    const l1 = Math.hypot(E[0] - A[0], E[1] - A[1]), l2 = Math.hypot(W[0] - E[0], W[1] - E[1]), Lt = l1 + l2
    if (!(l1 > 1e-4 && l2 > 1e-4)) continue
    arms.push([A, E, W])
    const n1 = [-(E[1] - A[1]) / l1, (E[0] - A[0]) / l1], n2 = [-(W[1] - E[1]) / l2, (W[0] - E[0]) / l2]
    const wU = halfWidth([A[0] + (E[0] - A[0]) * .5, A[1] + (E[1] - A[1]) * .5], n1, .3 * sw, .13 * sw)
    const wF = halfWidth([E[0] + (W[0] - E[0]) * .45, E[1] + (W[1] - E[1]) * .45], n2, .25 * sw, .1 * sw)
    const R = Math.max(wU, wF) * 3
    arms[arms.length - 1].push(wU, wF)
    if (armK || lenK) each(Math.min(A[0], E[0], W[0]) - R, Math.min(A[1], E[1], W[1]) - R - lenK * Lt * 1.5, Math.max(A[0], E[0], W[0]) + R, Math.max(A[1], E[1], W[1]) + R, (px, py, i) => {
      // nearest point on the arm polyline, and how far along the arm it is (0 shoulder .. 1 wrist)
      let best = null
      for (const [a, b, u0, ul] of [[A, E, 0, l1], [E, W, l1, l2]]) {
        const abx = b[0] - a[0], aby = b[1] - a[1], L2 = abx * abx + aby * aby, tr = ((px - a[0]) * abx + (py - a[1]) * aby) / L2, t = Math.min(1, Math.max(0, tr))
        const qx = a[0] + abx * t, qy = a[1] + aby * t, d = Math.hypot(px - qx, py - qy)
        if (!best || d < best.d) best = { d, qx, qy, u: (u0 + ul * tr) / Lt, tx: abx / Math.sqrt(L2), ty: aby / Math.sqrt(L2) }
      }
      const { d, qx, qy, u, tx, ty } = best
      const hw = u < l1 / Lt ? wU : wF
      // thickness: scale away from the bone, flat inside the arm, smooth fade outside, gentle start/end along the arm
      if (armK) {
        const along = ramp(-.02, .14, u) * (1 - ramp(.95, 1.12, u)) * (u < l1 / Lt ? 1 : .85)
        const r1 = hw * (1 + Math.max(0, armK)), r2 = hw * 2.8
        let mag = d <= r1 ? d * armK / (1 + armK) : (r1 * armK / (1 + armK)) * g3((d - r1) / (r2 - r1))
        if (d > 1e-6 && along) { const f = mag * along / d; ox[i] += (px - qx) * f; oy[i] += (py - qy) * f }
      }
      // length: everything along the arm slides outward (hand moves rigidly), fades sideways
      if (lenK) {
        const along = Math.min(1, Math.max(0, u)) * (1 - ramp(1.35, 1.8, u)) * ramp(-.1, .05, u)
        const side = g3(Math.max(0, d - hw) / (hw * 1.8))
        const sh = lenK * Lt * along * side
        ox[i] += tx * sh; oy[i] += ty * sh
      }
    })
  }
  // 0..1: how close a point is to an arm (1 on the arm) - lets the waist / hips tools skip arms and hands resting at the side
  const armNear = (px, py) => {
    let v = 0
    for (const [A, E, W, wU, wF] of arms) for (const [a, b, hw] of [[A, E, wU], [E, W, wF]]) {
      const abx = b[0] - a[0], aby = b[1] - a[1], L2 = abx * abx + aby * aby || 1e-9, t = Math.min(1.15, Math.max(0, ((px - a[0]) * abx + (py - a[1]) * aby) / L2))
      const d = Math.hypot(px - a[0] - abx * t, py - a[1] - aby * t); v = Math.max(v, g3(Math.max(0, d - hw * .9) / (hw * 1.1)))
    }
    return v
  }
  // ---- shoulders: push each shoulder outward along the shoulder line (V-taper adds to it) ----
  const shK = .55 * B.shoulders + .18 * m + .32 * B.taper
  if (shK) for (const [s, o] of [[sL, sR], [sR, sL]]) {
    const dx = (s[0] - o[0]) / sw, dy = (s[1] - o[1]) / sw, R = .62 * sw
    each(s[0] - R, s[1] - R, s[0] + R, s[1] + R, (px, py, i) => { const w = g3(Math.hypot(px - s[0], py - s[1]) / R); ox[i] += dx * shK * .25 * sw * w; oy[i] += dy * shK * .25 * sw * w })
  }
  // ---- chest: grow around two points ----
  const chK = .28 * B.chest + .14 * m
  if (chK) for (const [s, h] of [[sL, hL], [sR, hR]]) {
    const c0 = [s[0] + (h[0] - s[0]) * .27, s[1] + (h[1] - s[1]) * .27], c = [c0[0] + (sMid[0] - c0[0]) * .25, c0[1] + (sMid[1] - c0[1]) * .25]
    scaleAround(c, .14 * sw, .45 * sw, chK, each, ox, oy)
  }
  // ---- waist & hips: pull toward the body's centre line, sized by the real width at that height ----
  const band = (cy, k, hh, fallbackW) => {
    if (!k || !hipsOK) return
    const t = (cy - sMid[1]) / (hMid[1] - sMid[1]), cx = sMid[0] + (hMid[0] - sMid[0]) * t
    const W = halfWidth([cx, cy], [1, 0], .9 * sw, fallbackW)
    each(cx - W * 2.6, cy - hh * 1.2, cx + W * 2.6, cy + hh * 1.2, (px, py, i) => {
      const wy = g3(Math.abs(py - cy) / hh), dxp = px - cx, ax = Math.abs(dxp)
      const wx = ax <= W ? 1 : g3((ax - W) / (W * 1.6))
      ox[i] -= dxp * k * wy * wx * (ax <= W ? 1 : W / ax) * (1 - armNear(px, py)) // + = toward the centre (slimmer); arms beside the waist stay put
    })
  }
  band(sMid[1] + (hMid[1] - sMid[1]) * .78, .2 * B.waist + .07 * m + .12 * B.slim + .16 * B.taper, .24 * torso, .38 * sw)
  band(hMid[1] - .06 * torso, .16 * B.hips + .1 * B.slim, .22 * torso, .5 * sw)
  // ---- thighs (Slim) ----
  if (B.slim) for (const [h, k] of [[23, 25], [24, 26]]) if (vis(h, k)) {
    const a = P(pose[h]), b = P(pose[k]), l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l], hw = halfWidth([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], n, .45 * sw, .2 * sw), kk = -.22 * B.slim
    each(Math.min(a[0], b[0]) - 3 * hw, Math.min(a[1], b[1]) - hw, Math.max(a[0], b[0]) + 3 * hw, Math.max(a[1], b[1]) + hw, (px, py, i) => {
      const abx = b[0] - a[0], aby = b[1] - a[1], t = Math.min(1, Math.max(0, ((px - a[0]) * abx + (py - a[1]) * aby) / (l * l))), qx = a[0] + abx * t, qy = a[1] + aby * t, d = Math.hypot(px - qx, py - qy)
      const r1 = hw, mag = d <= r1 ? d * kk / (1 + kk) : (r1 * kk / (1 + kk)) * g3((d - r1) / (hw * 1.8)), along = ramp(0, .2, t) * (1 - ramp(.85, 1, t))
      if (d > 1e-6) { ox[i] += (px - qx) * mag * along / d; oy[i] += (py - qy) * mag * along / d }
    })
  }
  // ---- legs: stretch everything below the hips ----
  if (B.legs && hipsOK) {
    const y0 = hMid[1] - .05 * torso, k = .14 * B.legs, Wl = 1.1 * sw, rampH = .3 * torso
    each(hMid[0] - Wl * 2.6, 0, hMid[0] + Wl * 2.6, y0, (px, py, i) => {
      const d = y0 - py, s = ramp(0, rampH, d), wx = g3(Math.max(0, Math.abs(px - hMid[0]) - Wl) / (Wl * 1.5))
      oy[i] -= (d - d / (1 + k * s)) * wx
    })
  }
  // ---- height & torso length: stretch a vertical span, content above it slides up rigidly (head and feet keep their size) ----
  const vstretch = (yLo, yHi, k, soft) => {
    if (!k || !(yHi > yLo)) return
    const Wb = 1.15 * sw, cx = (sMid[0] + hMid[0]) / 2, top = yHi + soft
    // offset(y) = k * integral of a smooth density that is 1 inside [yLo, yHi] and fades over `soft`
    const dens = y => ramp(yLo - soft, yLo, y) * (1 - ramp(yHi, top, y)), N = 160, span = top - (yLo - soft), cum = new Float32Array(N + 1)
    for (let j = 1; j <= N; j++) { const y = yLo - soft + span * (j - .5) / N; cum[j] = cum[j - 1] + dens(y) * span / N }
    const off = y => { if (y <= yLo - soft) return 0; if (y >= top) return k * cum[N]; const f = (y - yLo + soft) / span * N, j = Math.floor(f); return k * (cum[j] + (cum[Math.min(N, j + 1)] - cum[j]) * (f - j)) }
    each(cx - Wb * 3, yLo - soft, cx + Wb * 3, 1.2, (px, py, i) => { const wx = g3(Math.max(0, Math.abs(px - cx) - Wb) / (Wb * 1.6)); oy[i] += off(py) * wx })
  }
  if (B.height) {
    const ank = [27, 28].filter(i => vis(i)).map(i => P(pose[i])[1]), feet = ank.length ? Math.min(...ank) : Math.max(0, hMid[1] - 1.9 * torso)
    vstretch(feet + .05 * torso, sMid[1] + .12 * sw, .07 * B.height, .25 * torso)
  }
  if (B.torso && hipsOK) vstretch(hMid[1], sMid[1] - .05 * torso, .12 * B.torso, .22 * torso)
  // ---- head size ----
  if (B.head && vis(0)) {
    const nose = P(pose[0]), c = [nose[0], nose[1] + .05 * sw]
    const hr = halfWidth(c, [1, 0], .6 * sw, .32 * sw) * 1.1                    // the real head size from the person mask
    scaleAround(c, hr, hr * 2.2, .2 * B.head, each, ox, oy)
  }
}
