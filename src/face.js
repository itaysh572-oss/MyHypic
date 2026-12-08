import { FaceLandmarker, FilesetResolver, ImageSegmenter, PoseLandmarker } from '@mediapipe/tasks-vision'
// Fetched once from CDN; download both into /public to run fully offline.
const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

const POSE_MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task'
const HAIR_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite'
let fsP
const fileset = () => (fsP ??= FilesetResolver.forVisionTasks(WASM))
export async function loadLandmarker(mode = 'IMAGE') {
  return FaceLandmarker.createFromOptions(await fileset(), { baseOptions: { modelAssetPath: MODEL }, runningMode: mode, numFaces: mode === 'IMAGE' ? 6 : 1 })
}
export async function loadPose() {
  return PoseLandmarker.createFromOptions(await fileset(), { baseOptions: { modelAssetPath: POSE_MODEL }, runningMode: 'IMAGE', numPoses: 3 })
}
// the biggest person in the photo (by shoulder-to-hip size); landmarks are normalised 0..1, y down
export function mainPose(res) {
  const all = res?.landmarks || []
  let best = null, bs = 0
  for (const p of all) { const s = Math.hypot(p[11].x - p[12].x, p[11].y - p[12].y) + Math.hypot((p[11].y + p[12].y) / 2 - (p[23].y + p[24].y) / 2, 0); if (s > bs) { bs = s; best = p } }
  return best
}
export async function loadSegmenter() {
  return ImageSegmenter.createFromOptions(await fileset(), { baseOptions: { modelAssetPath: HAIR_MODEL }, runningMode: 'IMAGE', outputCategoryMask: true, outputConfidenceMasks: false })
}
// Detectors never see the full photo: a <=1024px copy is plenty (landmarks are normalised) and saves a lot of phone memory.
let smallC = null
export function small(src, max = 1024) {
  const w = src.videoWidth || src.width, h = src.videoHeight || src.height, k = Math.min(1, max / Math.max(w, h))
  smallC ??= document.createElement('canvas')
  const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k))
  if (smallC.width !== W || smallC.height !== H) { smallC.width = W; smallC.height = H }
  smallC.getContext('2d').drawImage(src, 0, 0, W, H); return smallC
}
// box blur on a single-channel mask (Safari ignores canvas filters, so we feather by hand)
function blur(a, w, h, r) {
  const t = new Float32Array(a.length), o = new Float32Array(a.length)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += a[y * w + xx]; n++ } } t[y * w + x] = s / n }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let s = 0, n = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += t[yy * w + x]; n++ } } o[y * w + x] = s / n }
  return o
}
// Multiclass selfie model: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 other.
// Returns a small canvas: R = hair mask, G = person mask (everything except background), both feathered.
// guided filter (He et al.): snaps a blurry mask to the real edges of the photo
function boxMean(a, w, h, r) {
  const o = new Float32Array(a.length), t = new Float32Array(a.length)
  for (let y = 0; y < h; y++) { let acc = 0; const row = y * w; for (let x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))]
    for (let x = 0; x < w; x++) { t[row + x] = acc / (2 * r + 1); acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)] } }
  for (let x = 0; x < w; x++) { let acc = 0; for (let y = -r; y <= r; y++) acc += t[Math.min(h - 1, Math.max(0, y)) * w + x]
    for (let y = 0; y < h; y++) { o[y * w + x] = acc / (2 * r + 1); acc += t[Math.min(h - 1, y + r + 1) * w + x] - t[Math.max(0, y - r) * w + x] } }
  return o
}
export function guided(I, P, w, h, r = 4, eps = 1e-3) {
  const n = I.length, IP = new Float32Array(n), II = new Float32Array(n)
  for (let i = 0; i < n; i++) { IP[i] = I[i] * P[i]; II[i] = I[i] * I[i] }
  const mI = boxMean(I, w, h, r), mP = boxMean(P, w, h, r), mIP = boxMean(IP, w, h, r), mII = boxMean(II, w, h, r)
  const A = new Float32Array(n), B = new Float32Array(n)
  for (let i = 0; i < n; i++) { const v = mII[i] - mI[i] * mI[i], c = mIP[i] - mI[i] * mP[i]; A[i] = c / (v + eps); B[i] = mP[i] - A[i] * mI[i] }
  const mA = boxMean(A, w, h, r), mB = boxMean(B, w, h, r), q = new Float32Array(n)
  for (let i = 0; i < n; i++) q[i] = Math.min(1, Math.max(0, mA[i] * I[i] + mB[i]))
  return q
}
// Multiclass selfie model: 0 background, 1 hair, 2 body skin, 3 face skin, 4 clothes, 5 other.
// Returns a small canvas: R = hair, G = person (every person, edges snapped to the photo), B = body skin (arms, chest, legs).
export function segMasks(seg, src) {
  const im = small(src, 512), r = seg.segment(im), m = r.categoryMask, w = m.width, h = m.height, d = m.getAsUint8Array()
  const hair = new Float32Array(w * h), person = new Float32Array(w * h), body = new Float32Array(w * h)
  for (let i = 0; i < d.length; i++) { hair[i] = d[i] === 1 ? 1 : 0; person[i] = d[i] === 0 ? 0 : 1; body[i] = d[i] === 2 ? 1 : 0 }
  r.close?.()
  // luminance guide from the same small photo (resized to the mask size if needed)
  const gc = document.createElement('canvas'); gc.width = w; gc.height = h; const gg = gc.getContext('2d', { willReadFrequently: true }); gg.drawImage(im, 0, 0, w, h)
  const px = gg.getImageData(0, 0, w, h).data, I = new Float32Array(w * h)
  for (let i = 0; i < I.length; i++) I[i] = (px[i * 4] * .299 + px[i * 4 + 1] * .587 + px[i * 4 + 2] * .114) / 255
  const pr = Math.max(2, Math.round(Math.max(w, h) / 160))
  const pg = guided(I, person, w, h, pr, 2e-3), hb = guided(I, hair, w, h, pr, 2e-3), bb = guided(I, body, w, h, pr, 2e-3)
  const out = gg.createImageData(w, h)
  for (let i = 0; i < I.length; i++) { out.data[i * 4] = hb[i] * 255; out.data[i * 4 + 1] = Math.min(1, pg[i] * 1.25) * 255; out.data[i * 4 + 2] = bb[i] * 255; out.data[i * 4 + 3] = 255 }
  gg.putImageData(out, 0, 0); gc.person = { w, h, d: pg }; return gc
}

const OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
const LE = [33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246]
const RE = [362,382,381,380,374,373,390,249,263,466,388,387,386,385,384,398]
const LB = [70,63,105,66,107,55,65,52,53,46]
const RB = [300,293,334,296,336,285,295,282,283,276]
const LIPO = [61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185]
const LIPI = [78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191]

// RGB mask: R = skin (face minus eyes/brows/lips), G = mouth interior (teeth), B = eyes
export function buildMask(faces, W, H, c = document.createElement('canvas')) {
  if (faces && !Array.isArray(faces[0])) faces = [faces] // one face or a list of faces; pass a canvas to reuse it
  const k = Math.min(1, 1024 / W), mw = Math.round(W * k), mh = Math.round(H * k)
  if (c.width !== mw || c.height !== mh) { c.width = mw; c.height = mh }
  const g = c.getContext('2d')
  g.fillStyle = '#000'; g.fillRect(0, 0, mw, mh)
  let lm
  const path = ids => { g.beginPath(); ids.forEach((i, n) => { const x = lm[i].x * mw, y = lm[i].y * mh; n ? g.lineTo(x, y) : g.moveTo(x, y) }); g.closePath() }
  const list = faces || []
  g.globalCompositeOperation = 'source-over'; g.fillStyle = '#f00'; for (lm of list) { path(OVAL); g.fill() }
  g.globalCompositeOperation = 'multiply'; g.fillStyle = '#0ff'
  for (lm of list) for (const ids of [LE, RE, LB, RB, LIPO]) { path(ids); g.fill() }
  g.globalCompositeOperation = 'lighter'
  for (lm of list) { g.fillStyle = '#0f0'; path(LIPI); g.fill(); g.fillStyle = '#00f'; path(LE); g.fill(); path(RE); g.fill() }
  g.globalCompositeOperation = 'source-over'
  // feather every channel by hand (Safari ignores canvas filters): soft edges = no visible smoothing borders
  if (list.length) {
    const im = g.getImageData(0, 0, mw, mh), d = im.data, n = mw * mh, r = Math.max(2, Math.round(mw / 220))
    for (let ch = 0; ch < 3; ch++) {
      let a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = d[i * 4 + ch] / 255
      a = boxMean(boxMean(a, mw, mh, r), mw, mh, r)
      for (let i = 0; i < n; i++) d[i * 4 + ch] = a[i] * 255
    }
    g.putImageData(im, 0, 0)
  }
  return c
}

// Warp ops in source UV space (v up). op = [cx, cy, radius(in image-height units), scale] + [dx, dy]
export function buildOps(lm, aspect, p) {
  const A = new Float32Array(96), D = new Float32Array(48); let n = 0
  const P = i => [lm[i].x, 1 - lm[i].y]
  const add = (c, r, s = 0, d = [0, 0]) => { if (n >= 24) return; A.set([c[0], c[1], r, s], n * 4); D.set(d, n * 2); n++ }
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
  const fw = Math.abs(lm[454].x - lm[234].x) * aspect
  const ax = lm[168].x
  if (p.slim) for (const i of [234,93,132,58,172,136,454,323,361,288,397,365]) { const c = P(i); add(c, fw * .4, 0, [(ax - c[0]) * .2 * p.slim, 0]) }
  if (p.eyes) for (const [a, b] of [[33,133],[362,263]]) {
    const pa = P(a), pb = P(b)
    add(mid(pa, pb), Math.hypot((pa[0] - pb[0]) * aspect, pa[1] - pb[1]) * 1.7, p.eyes * .4)
  }
  if (p.nose) for (const i of [129, 358]) { const c = P(i); add(c, fw * .2, 0, [(ax - c[0]) * .4 * p.nose, 0]) }
  const mw = Math.abs(lm[291].x - lm[61].x) * aspect
  if (p.lips) add(mid(P(13), P(14)), mw * .8, p.lips * .35)
  if (p.smile) for (const i of [61, 291]) add(P(i), mw * .45, 0, [0, fw * .07 * p.smile])
  return { n, A, D }
}
export const NO_OPS = { n: 0, A: new Float32Array(96), D: new Float32Array(48) }

// biggest face first (reshape sliders act on it; masks use every face)
export const byFaceSize = faces => [...(faces || [])].sort((a, b) => Math.abs(b[454].x - b[234].x) - Math.abs(a[454].x - a[234].x))
// under-eye mask (red channel): a soft crescent just below each eye, for the under-eye brightener
export function buildAux(faces, W, H, c = document.createElement('canvas')) {
  const k = Math.min(1, 512 / W), mw = Math.round(W * k), mh = Math.round(H * k)
  if (c.width !== mw || c.height !== mh) { c.width = mw; c.height = mh }
  const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, mw, mh)
  for (const lm of faces || []) for (const [a, b] of [[33, 133], [362, 263]]) {
    const A = [lm[a].x * mw, lm[a].y * mh], B = [lm[b].x * mw, lm[b].y * mh], ew = Math.hypot(B[0] - A[0], B[1] - A[1])
    if (!(ew > 1)) continue
    const ang = Math.atan2(B[1] - A[1], B[0] - A[0]), cx = (A[0] + B[0]) / 2 - Math.sin(ang) * ew * .5, cy = (A[1] + B[1]) / 2 + Math.cos(ang) * ew * .5
    g.save(); g.translate(cx, cy); g.rotate(ang); g.scale(1, .42)
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, ew * .62); gr.addColorStop(0, 'rgba(255,0,0,.95)'); gr.addColorStop(.55, 'rgba(255,0,0,.6)'); gr.addColorStop(1, 'rgba(255,0,0,0)')
    g.fillStyle = gr; g.beginPath(); g.arc(0, 0, ew * .62, 0, 7); g.fill(); g.restore()
  }
  return c
}
