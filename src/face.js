import { FaceLandmarker, FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision'
// Fetched once from CDN; download both into /public to run fully offline.
const WASM = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task'

const HAIR_MODEL = 'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite'
let fsP
const fileset = () => (fsP ??= FilesetResolver.forVisionTasks(WASM))
export async function loadLandmarker(mode = 'IMAGE') {
  return FaceLandmarker.createFromOptions(await fileset(), { baseOptions: { modelAssetPath: MODEL }, runningMode: mode, numFaces: 1 })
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
export function segMasks(seg, src) {
  const r = seg.segment(small(src, 512)), m = r.categoryMask, w = m.width, h = m.height, d = m.getAsUint8Array()
  const hair = new Float32Array(w * h), person = new Float32Array(w * h)
  for (let i = 0; i < d.length; i++) { hair[i] = d[i] === 1 ? 1 : 0; person[i] = d[i] === 0 ? 0 : 1 }
  r.close?.()
  const hb = blur(hair, w, h, 1), pb = blur(person, w, h, 2)
  const c = document.createElement('canvas'); c.width = w; c.height = h
  const g = c.getContext('2d'), im = g.createImageData(w, h)
  for (let i = 0; i < d.length; i++) { im.data[i * 4] = hb[i] * 255; im.data[i * 4 + 1] = Math.min(1, pb[i] * 1.6) * 255; im.data[i * 4 + 3] = 255 }
  g.putImageData(im, 0, 0); return c
}

const OVAL = [10,338,297,332,284,251,389,356,454,323,361,288,397,365,379,378,400,377,152,148,176,149,150,136,172,58,132,93,234,127,162,21,54,103,67,109]
const LE = [33,7,163,144,145,153,154,155,133,173,157,158,159,160,161,246]
const RE = [362,382,381,380,374,373,390,249,263,466,388,387,386,385,384,398]
const LB = [70,63,105,66,107,55,65,52,53,46]
const RB = [300,293,334,296,336,285,295,282,283,276]
const LIPO = [61,146,91,181,84,17,314,405,321,375,291,409,270,269,267,0,37,39,40,185]
const LIPI = [78,95,88,178,87,14,317,402,318,324,308,415,310,311,312,13,82,81,80,191]

// RGB mask: R = skin (face minus eyes/brows/lips), G = mouth interior (teeth), B = eyes
export function buildMask(lm, W, H, c = document.createElement('canvas')) { // pass a canvas to reuse it (video calls this many times a second)
  const k = Math.min(1, 1024 / W), mw = Math.round(W * k), mh = Math.round(H * k)
  if (c.width !== mw || c.height !== mh) { c.width = mw; c.height = mh }
  const g = c.getContext('2d')
  g.fillStyle = '#000'; g.fillRect(0, 0, mw, mh)
  const path = ids => { g.beginPath(); ids.forEach((i, n) => { const x = lm[i].x * mw, y = lm[i].y * mh; n ? g.lineTo(x, y) : g.moveTo(x, y) }); g.closePath() }
  g.filter = `blur(${Math.max(1, mw / 200)}px)` // ignored on Safari: mask just gets hard edges
  g.globalCompositeOperation = 'source-over'; g.fillStyle = '#f00'; path(OVAL); g.fill()
  g.globalCompositeOperation = 'multiply'; g.fillStyle = '#0ff'
  for (const ids of [LE, RE, LB, RB, LIPO]) { path(ids); g.fill() }
  g.globalCompositeOperation = 'lighter'
  g.fillStyle = '#0f0'; path(LIPI); g.fill()
  g.fillStyle = '#00f'; path(LE); g.fill(); path(RE); g.fill()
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
