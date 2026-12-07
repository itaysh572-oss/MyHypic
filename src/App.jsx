import { useEffect, useRef, useState } from 'react'
import { createRenderer, zeroField, cropSnap, pasteSnap, dispPx } from './gl'
import { loadLandmarker, loadSegmenter, hairMask, buildMask, buildOps, NO_OPS } from './face'
import { COLOR_DEFAULT, PORTRAIT_DEFAULT, SHAPE_DEFAULT } from './presets'
import { LOOKS, COLOR_KEYS, applyLooks, compilePrompt } from './studio'

const MODES = ['Push', 'Bloat', 'Pucker', 'Twirl', 'Restore'], MODE_ID = { Push: 0, Bloat: 1, Pucker: 2, Twirl: 3, Restore: 4 }
const clampN = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const RATIOS = { Original: 0, '1:1': 1, '4:5': 0.8, '9:16': 9 / 16 }
const TABS = [['Reshape', '🙂'], ['Skin', '✨'], ['Hair', '💇'], ['Color', '🎨'], ['Motion', '🎬'], ['Crop', '✂️']]
const MOTIONS = [['None', 0], ['Zoom in', 1], ['Zoom out', 2], ['Pan', 3], ['Shake', 4], ['Pulse', 5], ['Glitch', 6]]
const HAIR = ['#1a1a1a', '#4b2e1e', '#8b5a2b', '#d4a76a', '#f2e1b3', '#b3261e', '#e8559a', '#7b4dff', '#2e7bff', '#25c9a5']
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

const Slider = ({ l, v, on, min = -1, max = 1, def = 0, step = .01 }) => (
  <label className="block text-xs mb-4" onDoubleClick={() => on(def)}>
    <div className="flex justify-between mb-1"><span className="text-neutral-300">{l}</span><span className={v !== def ? 'text-lime-300' : 'text-neutral-600'}>{(+v).toFixed(2)}</span></div>
    <input type="range" className="w-full h-6 accent-lime-300" min={min} max={max} step={step} value={v} onChange={e => on(+e.target.value)} />
  </label>
)
const Btn = ({ on, children, active, cls = '', ...r }) => (
  <button onClick={on} {...r} className={`px-3 py-2 rounded-xl text-xs ${active ? 'bg-lime-300 text-black font-medium' : 'bg-white/5 hover:bg-white/10'} ${cls}`}>{children}</button>
)
const H = ({ children }) => <div className="text-[11px] uppercase tracking-wider text-neutral-500 mb-3 mt-1">{children}</div>

export default function App() {
  const cv = useRef(), rend = useRef(), base = useRef(), lm = useRef(), drag = useRef(false)
  const vid = useRef(null), vlmk = useRef(null), lmkP = useRef(), segP = useRef(), dirty = useRef(true), exp = useRef(null), t0 = useRef(0), n = useRef(0), trk = useRef(null), fr = useRef(0), mainEl = useRef(), last = useRef(), st = useRef({})
  const ringEl = useRef(), hist = useRef([]), redo = useRef([]), cur = useRef(null), tick = useRef(0), ptrs = useRef(new Map()), gest = useRef(null), viewRef = useRef({ z: 1, x: 0, y: 0 }), maskC = useRef(null), hairC = useRef(null), field = useRef(null), ringT = useRef(0)
  const [tab, setTab] = useState('Color'), [mode, setMode] = useState('photo')
  const [adj, setAdj] = useState({ ...COLOR_DEFAULT, ...PORTRAIT_DEFAULT }), [shape, setShape] = useState(SHAPE_DEFAULT)
  const [ratio, setRatio] = useState('Original'), [rot, setRot] = useState(0), [compare, setCompare] = useState(false)
  const [healOn, setHealOn] = useState(false), [brush, setBrush] = useState(20), [stack, setStack] = useState([]), [lookAmt, setLookAmt] = useState(1), [lock, setLock] = useState(.7), [note, setNote] = useState('')
  const [liqOn, setLiqOn] = useState(true), [liqMode, setLiqMode] = useState('Push'), [lsize, setLsize] = useState(60), [lstr, setLstr] = useState(.8), [view, setView] = useState({ z: 1, x: 0, y: 0 }), [canUndo, setCanUndo] = useState([false, false])
  const [hairHex, setHairHex] = useState('#7b4dff'), [hairAmt, setHairAmt] = useState(0), [hairOK, setHairOK] = useState(false)
  const [mot, setMot] = useState(0), [motAmt, setMotAmt] = useState(1), [animate, setAnimate] = useState(false), [dur, setDur] = useState(3)
  const [trim, setTrim] = useState([0, 1]), [speed, setSpeed] = useState(1), [muted, setMuted] = useState(false), [vt, setVt] = useState(0), [vd, setVd] = useState(0), [playing, setPlaying] = useState(false)
  const [status, setStatus] = useState(''), [ver, setVer] = useState(0), [has, setHas] = useState(false), [busy, setBusy] = useState(false)

  const colors = Object.fromEntries(COLOR_KEYS.map(k => [k, adj[k]]))
  const eff = { ...adj, ...applyLooks(colors, stack.map(id => ({ id, weight: 1 })), lookAmt) }
  const compiled = compilePrompt({ looks: stack.map(id => ({ id, weight: 1 })), strength: lookAmt, identityLock: lock, note, aspect: ratio === 'Original' ? 'original' : ratio })
  st.current = { adj: eff, shape, ratio, rot, compare, hair: { col: rgb(hairHex), amt: hairOK || mode === 'video' ? hairAmt : 0 }, mot, motAmt, animate, trim, mode, has, dur }
  useEffect(() => { dirty.current = true }, [adj, stack, lookAmt, shape, ratio, rot, compare, ver, has, hairHex, hairAmt, mot, motAmt, mode])
  useEffect(() => { if (vid.current) { vid.current.playbackRate = speed; vid.current.muted = muted } }, [speed, muted])

  useEffect(() => {
    vid.current = document.createElement('video'); vid.current.playsInline = true
    try { rend.current = createRenderer(cv.current) } catch (e) { setStatus('This device could not start the graphics engine: ' + e.message); return }
    const c = cv.current
    const onLost = e => e.preventDefault() // lets the browser give the GPU context back
    const onRestored = () => { // phones can drop the GPU context under memory pressure: rebuild everything instead of crashing
      rend.current = createRenderer(c)
      if (st.current.has) {
        rend.current.setImage(st.current.mode === 'video' ? vid.current : base.current); rend.current.liqInit()
        if (field.current) rend.current.liqRestore(field.current)
        rend.current.setMask(maskC.current); rend.current.setHair(hairC.current)
      }
      dirty.current = true
    }
    c.addEventListener('webglcontextlost', onLost); c.addEventListener('webglcontextrestored', onRestored)
    const onWheel = e => { // trackpad pinch / ctrl+wheel / wheel zoom on desktop
      if (!st.current.has) return
      e.preventDefault(); const v = viewRef.current, z = clampN(v.z * Math.exp(-e.deltaY * .0015), 1, 10)
      zoomAbout(e.clientX, e.clientY, v, z)
    }
    mainEl.current.addEventListener('wheel', onWheel, { passive: false })
    lmkP.current = loadLandmarker().catch(e => { setStatus('Face model failed: ' + e.message); return null })
    const typing = e => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)
    // Space = hold to compare. preventDefault on BOTH keydown and keyup, or a focused button (e.g. "Reset liquify") would also get clicked
    const kd = e => { if (e.code === 'Space' && !typing(e)) { e.preventDefault(); if (!e.repeat) setCompare(true) } }
    const ku = e => { if (e.code === 'Space') { if (!typing(e)) e.preventDefault(); setCompare(false) } }
    addEventListener('keydown', kd); addEventListener('keyup', ku)
    let raf
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const S = st.current; if (!S.has) return
      const v = vid.current; let t = 0
      if (S.mode === 'video') {
        if (v.readyState >= 2) rend.current.update(v)
        if (v.currentTime >= S.trim[1] && !v.paused && !exp.current) { v.currentTime = S.trim[0] }
        t = (v.currentTime - S.trim[0]) / Math.max(.01, S.trim[1] - S.trim[0])
        if (n.current++ % 4 === 0) faceVideo(v, S)
        if (n.current % 6 === 0) setVt(v.currentTime)
      } else if (S.animate || exp.current === 'photo') t = ((performance.now() - t0.current) / (S.dur * 1000)) % 1
      else if (!dirty.current) return
      dirty.current = false
      const w = S.mode === 'video' ? v.videoWidth / v.videoHeight : base.current.width / base.current.height
      const ops = lm.current ? buildOps(lm.current, w, S.shape) : NO_OPS
      rend.current.draw({ adj: S.adj, ops, aspect: RATIOS[S.ratio], rot: S.rot, compare: S.compare, hair: S.hair, mot: { id: S.mot, amt: S.motAmt, t } })
      if (exp.current) { fr.current++; trk.current?.requestFrame?.() } // push exactly the frames we draw to the recorder
    }
    loop()
    return () => { cancelAnimationFrame(raf); removeEventListener('keydown', kd); removeEventListener('keyup', ku); c.removeEventListener('webglcontextlost', onLost); c.removeEventListener('webglcontextrestored', onRestored) }
  }, [])

  function faceVideo(v, S) {
    const need = Object.values(S.shape).some(x => x) || S.adj.smooth || S.adj.teeth || S.adj.eyesBright
    if (!need || !vlmk.current) { lm.current = null; return }
    try {
      const f = vlmk.current.detectForVideo(v, performance.now()).faceLandmarks[0]
      if (f) { lm.current = f; setMaskC(buildMask(f, v.videoWidth, v.videoHeight)) }
    } catch { /* skip frame */ }
  }

  async function load(f) {
    if (!f) return
    if (f.type.startsWith('video/')) return loadVideo(f)
    if (!f.type.startsWith('image/')) return
    vid.current.pause(); setPlaying(false)
    const im = new Image(); im.src = URL.createObjectURL(f); await im.decode()
    const k = Math.min(1, 4096 / Math.max(im.width, im.height))
    const b = document.createElement('canvas'); b.width = Math.round(im.width * k); b.height = Math.round(im.height * k)
    b.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, b.width, b.height)
    base.current = b; lm.current = null; setHairOK(false)
    rend.current.setImage(b); freshEdit(); setMaskC(null); setHairC(null); setMode('photo'); setHas(true); setVer(v => v + 1)
    setStatus('Detecting face…')
    const L = await lmkP.current, face = L?.detect(b).faceLandmarks[0]
    if (face) { lm.current = face; setMaskC(buildMask(face, b.width, b.height)); setStatus('Face detected'); setVer(v => v + 1) }
    else if (L) setStatus('No face found: face tools off')
    segP.current ??= loadSegmenter().catch(() => null)
    const sg = await segP.current
    if (sg) try { setHairC(hairMask(sg, b)); setHairOK(true); setVer(v => v + 1) } catch { /* no hair mask */ }
  }
  async function loadVideo(f) {
    const v = vid.current; v.pause(); v.src = URL.createObjectURL(f); v.muted = muted
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('bad video')) })
    if (!isFinite(v.duration)) { v.currentTime = 1e101; await new Promise(r => (v.ontimeupdate = r)); v.ontimeupdate = null }
    v.currentTime = 0; lm.current = null; setHairOK(false)
    rend.current.setImage(v); freshEdit(); setMaskC(null); setHairC(null)
    setVd(v.duration); setTrim([0, v.duration]); setVt(0); setMode('video'); setHas(true); setPlaying(false)
    setStatus('Video loaded'); vlmk.current ??= await loadLandmarker('VIDEO').catch(() => null)
  }
  const togglePlay = () => { const v = vid.current; if (v.paused) { if (v.currentTime >= trim[1]) v.currentTime = trim[0]; v.play(); setPlaying(true) } else { v.pause(); setPlaying(false) } }

  const setMaskC = c => { maskC.current = c; rend.current.setMask(c) }
  const setHairC = c => { hairC.current = c; rend.current.setHair(c) }
  const applyView = v => { viewRef.current = v; setView(v) }
  function freshEdit() { // new photo/video: empty liquify field, empty history, reset zoom
    rend.current.liqInit(); const [w, h] = rend.current.liqSize(); field.current = zeroField(w, h)
    hist.current = []; redo.current = []; setCanUndo([false, false]); applyView({ z: 1, x: 0, y: 0 })
  }
  // ---- zoom & pan (two fingers, wheel, or one finger when no brush is active) ----
  function baseCenter(v) { const r = cv.current.getBoundingClientRect(); return [r.left + r.width / 2 - v.x, r.top + r.height / 2 - v.y, r.width / v.z, r.height / v.z] }
  function clampView(z, x, y, W, H) { if (z < 1.02) return { z: 1, x: 0, y: 0 }; const mx = z * W / 2, my = z * H / 2; return { z, x: clampN(x, -mx, mx), y: clampN(y, -my, my) } }
  function zoomAbout(px, py, v, z) {
    const [cx, cy, W, H] = baseCenter(v), ux = (px - cx - v.x) / v.z, uy = (py - cy - v.y) / v.z
    applyView(clampView(z, px - cx - z * ux, py - cy - z * uy, W, H))
  }
  function startGesture() {
    const P = [...ptrs.current.values()], v = viewRef.current, [cx, cy, W, H] = baseCenter(v)
    if (P.length >= 2) gest.current = { pinch: true, m0: [(P[0].x + P[1].x) / 2, (P[0].y + P[1].y) / 2], d0: Math.max(10, Math.hypot(P[0].x - P[1].x, P[0].y - P[1].y)), v, cx, cy, W, H }
    else gest.current = { pinch: false, p0: [P[0].x, P[0].y], v, W, H }
    hideRing()
  }
  function updateGesture() {
    const g = gest.current, P = [...ptrs.current.values()]
    if (g.pinch && P.length >= 2) {
      const m = [(P[0].x + P[1].x) / 2, (P[0].y + P[1].y) / 2], z = clampN(g.v.z * Math.hypot(P[0].x - P[1].x, P[0].y - P[1].y) / g.d0, 1, 10)
      const ux = (g.m0[0] - g.cx - g.v.x) / g.v.z, uy = (g.m0[1] - g.cy - g.v.y) / g.v.z
      applyView(clampView(z, m[0] - g.cx - z * ux, m[1] - g.cy - z * uy, g.W, g.H))
    } else if (!g.pinch && P.length === 1) applyView(clampView(g.v.z, g.v.x + P[0].x - g.p0[0], g.v.y + P[0].y - g.p0[1], g.W, g.H))
  }
  // ---- brushes ----
  const pt = e => { const r = cv.current.getBoundingClientRect(); return rend.current.mapPoint((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) }
  const srcW = () => (st.current.mode === 'video' ? vid.current.videoWidth : base.current.width)
  const srcH = () => (st.current.mode === 'video' ? vid.current.videoHeight : base.current.height)
  const tool = has ? (mode === 'photo' && tab === 'Skin' && healOn ? 'heal' : tab === 'Reshape' && liqOn ? 'liq' : null) : null
  // brush size is relative to the on-screen photo, so zooming in gives finer control (like Hypic)
  const rad = (t = tool) => Math.max(2, (t === 'liq' ? lsize : brush) * srcW() / 1000 / viewRef.current.z)
  function hideRing() { if (ringEl.current) ringEl.current.style.display = 'none' }
  function showRing(x, y, t = tool) { // x, y in screen pixels
    const el = ringEl.current; if (!el || !t) return hideRing()
    const m = mainEl.current.getBoundingClientRect(), c = cv.current.getBoundingClientRect(), rr = rad(t) * c.width / cv.current.width
    Object.assign(el.style, { display: 'block', left: x - m.left - rr + 'px', top: y - m.top - rr + 'px', width: rr * 2 + 'px', height: rr * 2 + 'px' })
  }
  useEffect(() => { // preview the brush size in the middle of the photo while the slider moves
    if (!has || !tool || drag.current) return
    const c = cv.current.getBoundingClientRect(); showRing(c.left + c.width / 2, c.top + c.height / 2)
    clearTimeout(ringT.current); ringT.current = setTimeout(() => !drag.current && hideRing(), 700)
  }, [lsize, brush]) // eslint-disable-line react-hooks/exhaustive-deps
  function heal([x, y]) {
    const [dx, dy] = dispPx(field.current, x, y, srcW(), srcH()); x -= dx; y -= dy // aim at the pixel actually shown under the finger
    const b = base.current, ctx = b.getContext('2d', { willReadFrequently: true }), r = rad('heal'), sx = x + 2.5 * r < b.width ? x + 2.5 * r : x - 2.5 * r
    const x0 = Math.max(0, Math.floor(x - r)), y0 = Math.max(0, Math.floor(y - r)), w = Math.min(b.width, Math.ceil(x + r)) - x0, h = Math.min(b.height, Math.ceil(y + r)) - y0
    if (w < 2 || h < 2) return
    cur.current.before.push({ x: x0, y: y0, img: ctx.getImageData(x0, y0, w, h) }) // small undo patch, never a full-photo copy
    const t = document.createElement('canvas'); t.width = t.height = Math.ceil(2 * r)
    const g = t.getContext('2d'); g.drawImage(b, sx - r, y - r, 2 * r, 2 * r, 0, 0, t.width, t.height)
    const gr = g.createRadialGradient(r, r, r * .4, r, r, r); gr.addColorStop(0, '#000'); gr.addColorStop(1, 'rgba(0,0,0,0)')
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = gr; g.fillRect(0, 0, t.width, t.height)
    ctx.drawImage(t, x - r, y - r); rend.current.patchImage(ctx.getImageData(x0, y0, w, h), x0, y0); dirty.current = true
  }
  function restoreStroke(a, b) { // Restore paints the original back; dabs every 12% of the radius so swipes stay smooth
    const r = rad('liq'), n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (r * .12)))
    for (let i = 1; i <= n; i++) rend.current.liqDab(4, a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, r, lstr * .25)
    dirty.current = true
  }
  function holdTick(now) { // Bloat / Pucker / Twirl act continuously while held, at the same speed on every phone
    if (!drag.current || cur.current?.t !== 'liq') return
    const dt = Math.min(50, now - cur.current.tt); cur.current.tt = now
    const id = MODE_ID[liqMode], k = lstr * (id === 3 ? .07 : .035) * dt / 16.7
    if (k > 0) { rend.current.liqDab(id, last.current[0], last.current[1], rad('liq'), k); dirty.current = true }
    tick.current = requestAnimationFrame(holdTick)
  }
  function beginStroke(e) {
    rend.current.liqBox() // clear any stale region
    cur.current = tool === 'heal' ? { t: 'heal', before: [] } : { t: 'liq', tt: performance.now() }
    drag.current = true; last.current = pt(e); showRing(e.clientX, e.clientY)
    if (tool === 'heal') return heal(last.current)
    const id = MODE_ID[liqMode]
    if (id === 0) rend.current.pushBegin(...last.current)
    else if (id === 4) restoreStroke(last.current, last.current)
    else tick.current = requestAnimationFrame(holdTick)
  }
  function pushHist(entry) { hist.current.push(entry); if (hist.current.length > 30) hist.current.shift(); redo.current = []; setCanUndo([true, false]) }
  function endStroke() {
    if (!drag.current) return
    drag.current = false; cancelAnimationFrame(tick.current); rend.current.pushEnd()
    const c = cur.current; cur.current = null
    if (c.t === 'liq') {
      const box = rend.current.liqBox(); if (!box) return
      const before = cropSnap(field.current, box), after = rend.current.liqSnapshot(box)
      pasteSnap(field.current, after); pushHist({ t: 'liq', before, after })
    } else if (c.before.length) {
      const ctx = base.current.getContext('2d', { willReadFrequently: true })
      pushHist({ t: 'heal', before: c.before, after: c.before.map(q => ({ x: q.x, y: q.y, img: ctx.getImageData(q.x, q.y, q.img.width, q.img.height) })) })
    }
  }
  function cancelStroke() { // second finger landed: this is a pinch, not a stroke, so undo what the first finger did
    if (!drag.current) return
    drag.current = false; cancelAnimationFrame(tick.current); rend.current.pushEnd()
    const c = cur.current; cur.current = null
    if (c.t === 'liq') { const box = rend.current.liqBox(); if (box) rend.current.liqRestore(cropSnap(field.current, box)) }
    else applyPatches([...c.before].reverse())
    dirty.current = true
  }
  function applyPatches(list) {
    const ctx = base.current.getContext('2d', { willReadFrequently: true })
    for (const q of list) { ctx.putImageData(q.img, q.x, q.y); rend.current.patchImage(q.img, q.x, q.y) }
  }
  function undoAct() {
    if (drag.current) return
    const e = hist.current.pop(); if (!e) return
    if (e.t === 'liq') { rend.current.liqRestore(e.before); pasteSnap(field.current, e.before) } else applyPatches([...e.before].reverse())
    redo.current.push(e); setCanUndo([hist.current.length > 0, true]); dirty.current = true
  }
  function redoAct() {
    if (drag.current) return
    const e = redo.current.pop(); if (!e) return
    if (e.t === 'liq') { rend.current.liqRestore(e.after); pasteSnap(field.current, e.after) } else applyPatches(e.after)
    hist.current.push(e); setCanUndo([true, redo.current.length > 0]); dirty.current = true
  }
  function resetLiq() {
    if (drag.current) return
    const [w, h] = rend.current.liqSize(), before = { r: [0, 0, w, h], b: field.current.b.slice() }, after = zeroField(w, h)
    rend.current.liqRestore(after); field.current = zeroField(w, h); pushHist({ t: 'liq', before, after }); dirty.current = true
  }
  // ---- pointer routing: 1 finger = brush (or pan when no brush), 2 fingers = pinch zoom ----
  function onDown(e) {
    if (!has) return
    try { cv.current.setPointerCapture(e.pointerId) } catch { /* synthetic or stale pointer */ }
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ptrs.current.size >= 2) { cancelStroke(); startGesture(); return }
    if (tool) beginStroke(e); else if (viewRef.current.z > 1) startGesture()
  }
  function onMove(e) {
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (gest.current) return updateGesture()
    if (tool && (drag.current || e.pointerType === 'mouse')) showRing(e.clientX, e.clientY)
    if (!drag.current) return
    const co = e.nativeEvent.getCoalescedEvents?.(), list = co && co.length ? co : [e.nativeEvent], id = MODE_ID[liqMode]
    for (const ev of list) {
      const p = pt(ev)
      if (cur.current?.t === 'heal') heal(p)
      else if (id === 0) { rend.current.pushTo(p[0], p[1], rad('liq'), lstr); dirty.current = true }
      else if (id === 4) restoreStroke(last.current, p)
      last.current = p
    }
  }
  function onUp(e) {
    ptrs.current.delete(e.pointerId)
    if (gest.current) { if (ptrs.current.size === 0) gest.current = null; return }
    endStroke()
    if (e.pointerType !== 'mouse') hideRing()
  }
  async function deliver(blob, name) {
    const file = new File([blob], name, { type: blob.type })
    if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return } catch (e) { if (e.name === 'AbortError') return }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click()
  }
  async function save(type) {
    const blob = await new Promise(r => cv.current.toBlob(r, type, 0.95))
    deliver(blob, 'edit.' + (type === 'image/png' ? 'png' : 'jpg'))
  }
  async function exportClip() {
    if (exp.current) return
    const v = vid.current, isPhoto = mode === 'photo', stream = cv.current.captureStream(window.CanvasCaptureMediaStreamTrack?.prototype.requestFrame ? 0 : 30)
    trk.current = stream.getVideoTracks()[0]
    if (!isPhoto) {
      if (!muted) (v.captureStream?.() || new MediaStream()).getAudioTracks().forEach(t => stream.addTrack(t))
      v.currentTime = trim[0]; v.playbackRate = speed; await v.play()
    } else t0.current = performance.now()
    const mt = ['video/mp4;codecs=avc1.42E01E', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(m => MediaRecorder.isTypeSupported(m))
    const rec = new MediaRecorder(stream, { mimeType: mt, videoBitsPerSecond: 5e6 }), chunks = []
    rec.ondataavailable = e => e.data.size && chunks.push(e.data)
    const stopped = new Promise(r => (rec.onstop = r))
    exp.current = isPhoto ? 'photo' : 'video'; dirty.current = true; setBusy(true); rec.start(200)
    fr.current = 0; const started = performance.now()
    if (isPhoto) { // wait for the clip length AND a minimum number of rendered frames (slow devices render fewer)
      while ((performance.now() - started < dur * 1000 || fr.current < 8) && performance.now() - started < dur * 4000) await new Promise(r => setTimeout(r, 50))
    }
    else await new Promise(r => { const iv = setInterval(() => { if (v.currentTime >= trim[1] || v.ended) { clearInterval(iv); r() } }, 40) })
    if (!isPhoto) { // make sure very slow devices still deliver enough frames for the encoder
      v.pause(); const w0 = performance.now()
      while (fr.current < 8 && performance.now() - w0 < 3000) await new Promise(r => setTimeout(r, 50))
    }
    rec.requestData?.(); rec.stop(); await stopped
    if (!isPhoto) { v.pause(); v.playbackRate = speed; v.currentTime = trim[0]; setPlaying(false) }
    exp.current = null; trk.current = null; setBusy(false); dirty.current = true
    deliver(new Blob(chunks, { type: mt }), 'clip.' + (mt.includes('mp4') ? 'mp4' : 'webm'))
  }
  const resetAll = () => { setAdj({ ...COLOR_DEFAULT, ...PORTRAIT_DEFAULT }); setShape(SHAPE_DEFAULT); setRatio('Original'); setRot(0); setStack([]); setNote(''); setHairAmt(0); setMot(0) }
  const autoRetouch = () => setAdj(a => ({ ...a, smooth: .35, teeth: .3, eyesBright: .25, sharpen: Math.max(a.sharpen, .2) }))
  const A = k => v => setAdj(a => ({ ...a, [k]: v })), S = k => v => setShape(s => ({ ...s, [k]: v }))
  const cap = k => k[0].toUpperCase() + k.slice(1), pickHair = h => { setHairHex(h); if (!hairAmt) setHairAmt(.8) }

  return (
    <div className="h-full flex flex-col md:flex-row bg-neutral-950 text-neutral-200 select-none" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); load(e.dataTransfer.files[0]) }}>
      <div className="flex-1 min-h-0 flex flex-col">
        <header className="flex items-center gap-2 px-3 py-2 border-b border-white/5">
          <span className="font-semibold text-sm mr-auto bg-gradient-to-r from-lime-200 to-emerald-300 bg-clip-text text-transparent">Portrait Studio</span>
          {busy && <span className="rec text-xs text-red-400">● Recording</span>}
          {status && !busy && <span className="hidden sm:inline text-[11px] text-neutral-500">{status}</span>}
          <label className="px-3 py-2 rounded-xl text-xs bg-white/5 hover:bg-white/10 cursor-pointer">Open photo / video<input type="file" accept="image/*,video/*" hidden onChange={e => { load(e.target.files[0]); e.target.value = '' }} /></label>
          {has && mode === 'photo' && <><Btn on={() => save('image/png')}>PNG</Btn><Btn on={() => save('image/jpeg')} cls="!bg-lime-300 !text-black">Save</Btn></>}
          {has && mode === 'video' && <Btn on={exportClip} cls="!bg-lime-300 !text-black">Export video</Btn>}
        </header>
        <main ref={mainEl} className="flex-1 min-h-0 relative overflow-hidden bg-[radial-gradient(ellipse_at_center,#1c1c22,#0a0a0a)]">
          {!has && <label className="absolute inset-6 grid place-items-center rounded-3xl border-2 border-dashed border-white/10 text-center text-neutral-500 cursor-pointer text-sm anim-in">
            <div><div className="text-4xl mb-2">📷</div>Tap to open a photo or video<br /><span className="text-xs">or drop one here</span>
              <input type="file" accept="image/*,video/*" hidden onChange={e => { load(e.target.files[0]); e.target.value = '' }} /></div></label>}
          <canvas ref={cv} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={e => e.pointerType === 'mouse' && !drag.current && hideRing()}
            className="absolute inset-3 m-auto max-w-[calc(100%-1.5rem)] max-h-[calc(100%-1.5rem)] rounded-lg shadow-2xl"
            style={{ touchAction: 'none', cursor: tool ? 'none' : view.z > 1 ? 'grab' : 'default', visibility: has ? 'visible' : 'hidden', transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, willChange: 'transform' }} />
          <div ref={ringEl} data-testid="brush-ring" className="pointer-events-none absolute rounded-full border-2 border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,.5)]" style={{ display: 'none' }} />
          {has && tool === 'liq' && <div className="absolute bottom-4 left-4 flex gap-2 anim-in">
            <button aria-label="Undo edit" disabled={!canUndo[0]} onClick={undoAct} className="w-11 h-11 rounded-full bg-black/60 backdrop-blur border border-white/10 disabled:opacity-30">↶</button>
            <button aria-label="Redo edit" disabled={!canUndo[1]} onClick={redoAct} className="w-11 h-11 rounded-full bg-black/60 backdrop-blur border border-white/10 disabled:opacity-30">↷</button>
          </div>}
          {has && view.z > 1 && <button onClick={() => applyView({ z: 1, x: 0, y: 0 })} className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full text-[11px] bg-black/60 backdrop-blur border border-white/10 anim-in">{view.z.toFixed(1)}× · Fit</button>}
          {has && <button aria-label="Hold to compare" onContextMenu={e => e.preventDefault()}
            onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerLeave={() => setCompare(false)} onPointerCancel={() => setCompare(false)}
            className={`absolute bottom-4 right-4 w-12 h-12 rounded-full backdrop-blur text-lg border border-white/10 ${compare ? 'bg-lime-300 text-black ring' : 'bg-black/60'}`} style={{ touchAction: 'none' }}>◐</button>}
        </main>
        {has && mode === 'video' && <div className="flex items-center gap-3 px-4 py-2 border-t border-white/5 anim-in">
          <Btn on={togglePlay} aria-label="Play/Pause" cls="w-10">{playing ? '❚❚' : '▶'}</Btn>
          <input aria-label="Seek" type="range" className="flex-1 accent-lime-300" min={trim[0]} max={trim[1]} step=".01" value={Math.min(Math.max(vt, trim[0]), trim[1])}
            onChange={e => { vid.current.currentTime = +e.target.value; setVt(+e.target.value) }} />
          <span className="text-[11px] text-neutral-500 tabular-nums">{fmt(vt)} / {fmt(vd)}</span>
        </div>}
      </div>
      <aside className="h-[46dvh] md:h-full md:w-80 flex flex-col bg-neutral-900 border-t md:border-t-0 md:border-l border-white/5">
        <div key={tab} className="flex-1 overflow-y-auto p-4 anim-in">
          {tab === 'Reshape' && <>
            <H>Liquify</H>
            <div className="grid grid-cols-5 gap-1.5 mb-4">{MODES.map(m => (
              <button key={m} aria-label={m} onClick={() => { setLiqMode(m); setLiqOn(true) }}
                className={`py-2 rounded-xl flex flex-col items-center gap-0.5 text-[10px] ${liqMode === m && liqOn ? 'bg-lime-300 text-black font-medium' : 'bg-white/5 hover:bg-white/10 text-neutral-300'}`}>
                <span className="text-base leading-none">{{ Push: '✋', Bloat: '⊕', Pucker: '⊖', Twirl: '↻', Restore: '⟲' }[m]}</span>{m}</button>))}
            </div>
            <Slider l="Brush size" v={lsize} min={10} max={200} step={1} def={60} on={setLsize} />
            <Slider l="Strength" v={lstr} min={.1} max={1} def={.8} on={setLstr} />
            <div className="flex gap-2 mb-2 flex-wrap">
              <Btn active={liqOn} on={() => setLiqOn(o => !o)}>{liqOn ? 'Brush on' : 'Brush off'}</Btn>
              <Btn on={undoAct}>Undo stroke</Btn><Btn on={redoAct}>Redo stroke</Btn><Btn on={resetLiq}>Reset liquify</Btn>
            </div>
            <p className="text-[11px] text-neutral-500 mb-5">Drag to push. Hold for Bloat, Pucker and Twirl. Paint with Restore to undo part of an edit. Pinch with two fingers to zoom in for detail, and the brush stays the same size on screen.</p>
            <div className="border-t border-white/5 pt-4">
              <H>Face</H>
              <Slider l="Slim face / jaw" v={shape.slim} on={S('slim')} />
              <Slider l="Eye enlarge" v={shape.eyes} on={S('eyes')} />
              <Slider l="Nose slim" v={shape.nose} on={S('nose')} />
              <Slider l="Lip plump" v={shape.lips} on={S('lips')} />
              <Slider l="Smile lift" v={shape.smile} on={S('smile')} />
              <Btn on={() => setShape(SHAPE_DEFAULT)}>Reset reshape</Btn>
            </div>
          </>}
          {tab === 'Skin' && <>
            <Btn on={autoRetouch} cls="w-full mb-4 !text-black !bg-gradient-to-r from-lime-300 via-emerald-200 to-lime-300 shimmer">✨ Auto retouch</Btn>
            <Slider l="Skin smoothing" v={adj.smooth} min={0} on={A('smooth')} />
            <Slider l="Teeth whitening" v={adj.teeth} min={0} on={A('teeth')} />
            <Slider l="Eye brightening" v={adj.eyesBright} min={0} on={A('eyesBright')} />
            {mode === 'photo' && <div className="border-t border-white/5 pt-4 mt-1">
              <div className="flex gap-2 mb-4"><Btn active={healOn} on={() => setHealOn(h => !h)}>Spot heal brush</Btn><Btn on={undoAct}>Undo</Btn><Btn on={redoAct}>Redo</Btn></div>
              <Slider l="Brush size" v={brush} min={5} max={60} def={20} on={setBrush} />
              <p className="text-[11px] text-neutral-500">Paint over a blemish. Pinch to zoom for small spots. Double-tap any slider to reset it.</p>
            </div>}
          </>}
          {tab === 'Hair' && <>
            <H>Hair color</H>
            <div className="flex flex-wrap gap-2 mb-4">
              {HAIR.map(h => <button key={h} aria-label={'Hair ' + h} onClick={() => pickHair(h)} className={`w-9 h-9 rounded-full border-2 ${hairHex === h && hairAmt ? 'border-lime-300 scale-110' : 'border-white/10'}`} style={{ background: h }} />)}
              <input aria-label="Custom hair color" type="color" value={hairHex} onChange={e => pickHair(e.target.value)} className="w-9 h-9 rounded-full bg-transparent" />
            </div>
            <Slider l="Intensity" v={hairAmt} min={0} on={setHairAmt} />
            <p className="text-[11px] text-neutral-500 mb-3">{mode === 'video' ? 'Hair color works on photos only for now.' : hairOK ? 'Hair detected. Highlights and shadows are kept.' : 'Hair detection runs after you open a photo (needs the model download once).'}</p>
            <Btn on={() => setHairAmt(0)}>Remove color</Btn>
          </>}
          {tab === 'Color' && <>
            <H>Looks</H>
            <div className="flex gap-2 overflow-x-auto pb-2 mb-2 -mx-1 px-1">
              {LOOKS.map(l => <Btn key={l.id} active={stack.includes(l.id)} cls="whitespace-nowrap" on={() => setStack(x => x.includes(l.id) ? x.filter(i => i !== l.id) : [...x, l.id])}>{l.name}</Btn>)}
            </div>
            <p className="text-[11px] text-neutral-500 mb-3">Tap several looks to stack them.</p>
            {stack.length > 0 && <Slider l="Look strength" v={lookAmt} min={0} max={1.5} def={1} on={setLookAmt} />}
            <details className="mb-4 text-xs"><summary className="cursor-pointer text-neutral-400 mb-3">AI prompt preview</summary>
              <Slider l="Subject lock" v={lock} min={0} max={1} def={.7} on={setLock} />
              <textarea aria-label="Direction note" value={note} onChange={e => setNote(e.target.value)} placeholder="Add a direction, e.g. rain-soaked street at night" className="w-full bg-white/5 rounded-lg p-2 mb-2 text-xs" rows={2} />
              <pre className="whitespace-pre-wrap text-[11px] text-neutral-400">{compiled.prompt}{'\n'}strength {compiled.params.strength} · guidance {compiled.params.guidance} · seed {compiled.params.seed}</pre>
            </details>
            <H>Light</H>
            {['exposure', 'contrast', 'highlights', 'shadows'].map(k => <Slider key={k} l={cap(k)} v={adj[k]} on={A(k)} />)}
            <H>Color</H>
            {['warmth', 'tint', 'vibrance', 'saturation'].map(k => <Slider key={k} l={cap(k)} v={adj[k]} on={A(k)} />)}
            <H>Effects</H>
            {['fade', 'sharpen', 'vignette', 'grain'].map(k => <Slider key={k} l={cap(k)} v={adj[k]} min={0} on={A(k)} />)}
            <Btn on={() => { setStack([]); setAdj(a => ({ ...a, ...COLOR_DEFAULT })) }}>Reset color</Btn>
          </>}
          {tab === 'Motion' && <>
            <H>Camera motion</H>
            <div className="flex flex-wrap gap-2 mb-4">{MOTIONS.map(([nm, id]) => <Btn key={nm} active={mot === id} on={() => setMot(id)}>{nm}</Btn>)}</div>
            <Slider l="Motion strength" v={motAmt} min={0} max={2} def={1} on={setMotAmt} />
            {mode === 'photo' ? <>
              <H>Photo to clip</H>
              <Slider l="Clip length (s)" v={dur} min={1} max={8} step={.5} def={3} on={setDur} />
              <div className="flex gap-2"><Btn active={animate} on={() => { t0.current = performance.now(); setAnimate(a => !a) }}>{animate ? 'Stop preview' : 'Preview'}</Btn><Btn on={exportClip} cls="!bg-lime-300 !text-black">Export clip</Btn></div>
            </> : <>
              <H>Video</H>
              <Slider l="Trim start (s)" v={trim[0]} min={0} max={vd} step={.05} on={x => setTrim(([, e]) => [Math.min(x, e - .1), e])} />
              <Slider l="Trim end (s)" v={trim[1]} min={0} max={vd} step={.05} def={vd} on={x => setTrim(([s]) => [s, Math.max(x, s + .1)])} />
              <Slider l="Speed" v={speed} min={.25} max={2} def={1} on={setSpeed} />
              <Btn active={muted} on={() => setMuted(m => !m)}>{muted ? '🔇 Muted' : '🔊 Sound on'}</Btn>
            </>}
          </>}
          {tab === 'Crop' && <>
            <div className="flex gap-2 mb-5 flex-wrap">{Object.keys(RATIOS).map(r => <Btn key={r} active={ratio === r} on={() => setRatio(r)}>{r}</Btn>)}</div>
            <Slider l="Straighten (°)" v={rot} min={-30} max={30} on={setRot} />
            <Btn on={() => { setRot(0); setRatio('Original') }}>Reset crop</Btn>
          </>}
          <div className="mt-6"><Btn on={resetAll} cls="w-full text-neutral-400">Reset everything</Btn></div>
        </div>
        <nav className="grid grid-cols-6 border-t border-white/5" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
          {TABS.map(([t, i]) => (
            <button key={t} onClick={() => setTab(t)} className={`py-2.5 text-[10px] flex flex-col items-center gap-0.5 ${tab === t ? 'text-lime-300' : 'text-neutral-500'}`}>
              <span className="text-lg leading-none">{i}</span>{t}</button>))}
        </nav>
      </aside>
    </div>
  )
}
