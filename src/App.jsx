import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRenderer, zeroField, cropSnap, pasteSnap, dispPx } from './gl'
import { loadLandmarker, loadSegmenter, loadPose, mainPose, segMasks, buildMask, byFaceSize, small } from './face'
import { buildField, FACE_DEFAULT, BODY_DEFAULT } from './warp'
import { interpret } from './ai'
import { COLOR_DEFAULT, PORTRAIT_DEFAULT } from './presets'
import { LOOKS, COLOR_KEYS, applyLooks } from './studio'
import { Icon } from './icons'

// ---------- constants ----------
const PHONE = typeof matchMedia !== 'undefined' && matchMedia('(pointer:coarse)').matches
const MAX_SIDE = PHONE ? 2048 : 4096          // phones: keep the working photo small enough that Safari never runs out of memory
const VIDEO_SIDE = PHONE ? 1280 : 1920
const HIST_CAP = 80
const MODE_ID = { push: 0, bloat: 1, pucker: 2, twirl: 3, restore: 4 }
const clampN = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const RATIOS = { original: 0, '1:1': 1, '4:5': 0.8, '3:4': 0.75, '9:16': 9 / 16, '16:9': 16 / 9 }
const HAIR = [['Black', '#1a1a1a'], ['Brown', '#4b2e1e'], ['Chestnut', '#8b5a2b'], ['Honey', '#d4a76a'], ['Platinum', '#f2e1b3'], ['Red', '#b3261e'], ['Pink', '#e8559a'], ['Violet', '#7b4dff'], ['Blue', '#2e7bff'], ['Mint', '#25c9a5']]
const MOTIONS = [['none', 'None', 0], ['zoomin', 'Zoom in', 1], ['zoomout', 'Zoom out', 2], ['pan', 'Pan', 3], ['shake', 'Shake', 4], ['pulse', 'Pulse', 5], ['glitch', 'Glitch', 6]]
const ADJUST = [['exposure', 'Brightness', 'sun'], ['contrast', 'Contrast', 'contrast'], ['saturation', 'Saturation', 'drop'], ['vibrance', 'Vibrance', 'vibrance'], ['warmth', 'Warmth', 'temp'], ['tint', 'Tint', 'tint'], ['highlights', 'Highlights', 'highlights'], ['shadows', 'Shadows', 'shadows'], ['fade', 'Fade', 'fade'], ['sharpen', 'Sharpen', 'sharpen'], ['vignette', 'Vignette', 'vignette'], ['grain', 'Grain', 'grain']]
const UNIPOLAR = new Set(['fade', 'sharpen', 'vignette', 'grain', 'smooth', 'smoothBody', 'teeth', 'eyesBright', 'hairRemove', 'bgBlur', 'bgBW', 'bgDim'])
const RETOUCH = [['auto', 'Auto', 'auto'], ['smooth', 'Smooth face', 'smooth'], ['smoothBody', 'Smooth body', 'body'], ['hairRemove', 'Hair remover', 'razor'], ['heal', 'Blemish', 'heal'], ['teeth', 'Teeth', 'teeth'], ['eyesBright', 'Bright eyes', 'eyes']]
const LIQUIFY = [['push', 'Push', 'push'], ['bloat', 'Grow', 'bloat'], ['pucker', 'Shrink', 'pucker'], ['twirl', 'Twirl', 'twirl'], ['restore', 'Restore', 'restore']]
const FREEZE = [['protect', 'Protect', 'freeze'], ['unprotect', 'Unprotect', 'unfreeze']]
const BODY = [['muscle', 'Muscle', 'muscle'], ['arms', 'Arms', 'muscle'], ['armLen', 'Long arms', 'armlen'], ['shoulders', 'Shoulders', 'shoulders'], ['chest', 'Chest', 'chest'], ['waist', 'Waist', 'waist'], ['hips', 'Hips', 'hips'], ['legs', 'Long legs', 'legs'], ['slim', 'Slim', 'slim'], ['head', 'Head', 'head']]
const BODY_HINT = { muscle: 'Bigger arms, shoulders and chest together', arms: 'Thicker arms along the bone', armLen: 'Stretch both arms', shoulders: 'Wider shoulders', chest: 'Bigger chest', waist: 'Right = slimmer waist', hips: 'Right = slimmer hips', legs: 'Longer legs', slim: 'Slimmer arms, waist, hips and thighs', head: 'Bigger or smaller head' }
const BG = [['bgBlur', 'Blur', 'bg'], ['bgBW', 'B&W', 'contrast'], ['bgDim', 'Darken', 'shadows']]
const AI_SUGGEST = ['Make my arms bigger', 'Wider shoulders and slimmer waist', 'Remove body hair', 'Smooth my skin', 'Blur the background', 'Golden hour vibe', 'Make me taller', 'Stretch out my arms']
const FACE = [['slim', 'Slim face', 'slim'], ['jaw', 'V-line', 'slim'], ['chin', 'Chin', 'smile'], ['forehead', 'Forehead', 'head'], ['eyes', 'Eyes', 'eyes'], ['eyeDist', 'Eye distance', 'eyes'], ['nose', 'Nose', 'nose'], ['noseLen', 'Nose length', 'nose'], ['lips', 'Lips', 'lips'], ['mouth', 'Mouth', 'lips'], ['smile', 'Smile', 'smile']]
const FACE_HINT = { slim: 'Right = slimmer cheeks and jaw', jaw: 'Right = narrower lower jaw (V-line)', chin: 'Right = longer chin', forehead: 'Right = taller forehead', eyes: 'Right = bigger eyes', eyeDist: 'Right = eyes further apart', nose: 'Right = slimmer nose', noseLen: 'Right = longer nose', lips: 'Right = fuller lips', mouth: 'Right = wider mouth', smile: 'Right = lift the corners of the mouth' }
const CATS = [['ai', 'AI', 'ai'], ['body', 'Body', 'body'], ['reshape', 'Reshape', 'reshape'], ['face', 'Face', 'slim'], ['retouch', 'Retouch', 'retouch'], ['filters', 'Filters', 'filters'], ['adjust', 'Adjust', 'adjust'], ['background', 'Background', 'bg'], ['hair', 'Hair', 'hair'], ['crop', 'Crop', 'crop'], ['motion', 'Motion', 'motion'], ['video', 'Video', 'video']]
const DEFAULT_ITEM = { ai: null, body: 'muscle', face: 'slim', filters: null, adjust: 'exposure', retouch: 'smooth', reshape: 'push', background: 'bgBlur', hair: null, crop: 'original', motion: 'none', video: 'trimStart' }
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const ZERO = Object.fromEntries(COLOR_KEYS.map(k => [k, 0]))
const PARAMS0 = { adj: { ...COLOR_DEFAULT, ...PORTRAIT_DEFAULT }, shape: FACE_DEFAULT, body: BODY_DEFAULT, ratio: 'original', rot: 0, hairHex: '#7b4dff', hairAmt: 0, look: null, lookAmt: 1, mot: 0, motAmt: 1, protect: true }

// ---------- small UI pieces ----------
function HSlider({ label, value, min, max, step = .01, onChange, onCommit, show = v => Math.round(v * 100), bipolar, caption }) {
  const [active, setActive] = useState(false)
  const t = (value - min) / (max - min), z = bipolar ? (0 - min) / (max - min) : 0
  const a = Math.min(t, z) * 100 + '%', b = Math.max(t, z) * 100 + '%'
  const end = () => { setActive(false); onCommit?.() }
  return (
    <div className="relative flex items-center gap-3 h-11">
      {caption && <span className="w-14 text-[12px] text-[#8e8e93]">{caption}</span>}
      <div className="relative flex-1">
        {active && <div className="absolute -top-7 px-2 py-0.5 rounded-md bg-white text-black text-[11px] font-semibold tabular-nums -translate-x-1/2 pointer-events-none fade-in" style={{ left: `calc(${t * 100}% + ${10 - t * 20}px)` }}>{show(value)}</div>}
        {bipolar && <div className="absolute left-1/2 top-1/2 w-px h-2 -translate-y-1/2 bg-[#636366] pointer-events-none" />}
        <input aria-label={label} type="range" className="hs" min={min} max={max} step={step} value={value} style={{ '--a': a, '--b': b }}
          onChange={e => onChange(+e.target.value)} onPointerDown={() => setActive(true)} onPointerUp={end} onPointerCancel={end} onKeyUp={() => onCommit?.()} onBlur={() => setActive(false)} />
      </div>
      <span className="w-9 text-right text-[12px] tabular-nums text-[#8e8e93]">{show(value)}</span>
    </div>
  )
}
const Tile = ({ id, label, icon, active, dot, onClick, children, disabled }) => (
  <button aria-label={label} aria-pressed={!!active} disabled={disabled} onClick={onClick} data-item={id}
    className={`press shrink-0 w-[64px] flex flex-col items-center gap-1.5 ${disabled ? 'opacity-30' : ''}`}>
    <span className={`relative w-12 h-12 rounded-full grid place-items-center ${active ? 'bg-white text-black' : 'bg-[#1c1c1e] text-white'}`}>
      {children || <Icon name={icon} />}
      {dot && !active && <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-white" />}
    </span>
    <span className={`text-[11px] leading-tight text-center ${active ? 'text-white' : 'text-[#8e8e93]'}`}>{label}</span>
  </button>
)
const IconBtn = ({ icon, label, onClick, disabled, cls = '' }) => (
  <button aria-label={label} title={label} disabled={disabled} onClick={onClick} className={`press w-10 h-10 grid place-items-center rounded-full disabled:opacity-25 ${cls}`}><Icon name={icon} /></button>
)

export default function App() {
  // ---------- refs ----------
  const cv = useRef(), rend = useRef(), base = useRef(), lm = useRef(), drag = useRef(false), fileIn = useRef()
  const vid = useRef(null), vsrc = useRef(null), vlmk = useRef(null), lmkP = useRef(), segP = useRef(), dirty = useRef(true), exp = useRef(null), t0 = useRef(0), n = useRef(0), trk = useRef(null), fr = useRef(0), mainEl = useRef(), last = useRef(), st = useRef({})
  const ringEl = useRef(), hist = useRef([]), redo = useRef([]), cur = useRef(null), tick = useRef(0), ptrs = useRef(new Map()), gest = useRef(null), viewRef = useRef({ z: 1, x: 0, y: 0 }), maskC = useRef(null), segC = useRef(null), field = useRef(null), ringT = useRef(0)
  const poseRef = useRef(null), poseL = useRef(null), poseFor = useRef(-1), frzC = useRef(null), imgVer = useRef(0), preKey = useRef(''), fieldKey = useRef(''), noiseLv = useRef(0), facesRef = useRef([]), faceVer = useRef(0), stats = useRef(null), boxSize = useRef([0, 0]), aiLast = useRef([]), aiIn = useRef()
  const vmaskC = useRef(null), healC = useRef(null), seq = useRef(0), session = useRef(null), committed = useRef(PARAMS0), pRef = useRef(PARAMS0), pendingCommit = useRef(false), loadId = useRef(0)
  // ---------- state ----------
  const [p, setP] = useState(PARAMS0)
  const [cat, setCat] = useState(null), [item, setItem] = useState(null), [mode, setMode] = useState('photo')
  const [compare, setCompare] = useState(false), [view, setView] = useState({ z: 1, x: 0, y: 0 }), [canUndo, setCanUndo] = useState([false, false])
  const [brush, setBrush] = useState(20), [lsize, setLsize] = useState(60), [lstr, setLstr] = useState(.8)
  const [segOK, setSegOK] = useState(false), [faceOK, setFaceOK] = useState(false), [thumbs, setThumbs] = useState({}), [poseOK, setPoseOK] = useState(null), [aiLog, setAiLog] = useState([]), [aiText, setAiText] = useState(''), [aiBusy, setAiBusy] = useState(false), [aiN, setAiN] = useState(0), [aiAsk, setAiAsk] = useState(null), [aiFollow, setAiFollow] = useState(null)
  const [animate, setAnimate] = useState(false), [dur, setDur] = useState(3)
  const [trim, setTrim] = useState([0, 1]), [speed, setSpeed] = useState(1), [muted, setMuted] = useState(false), [vt, setVt] = useState(0), [vd, setVd] = useState(0), [playing, setPlaying] = useState(false)
  const [toast, setToast] = useState(''), [has, setHas] = useState(false), [busy, setBusy] = useState(false), [sheet, setSheet] = useState(false), [restoring, setRestoring] = useState(false)
  pRef.current = p

  const eff = { ...p.adj, ...applyLooks(Object.fromEntries(COLOR_KEYS.map(k => [k, p.adj[k]])), p.look ? [{ id: p.look, weight: 1 }] : [], p.lookAmt) }
  const protectOn = p.protect && segOK && mode === 'photo'
  st.current = { cat, adj: eff, body: p.body, showFreeze: cat === 'reshape' && (item === 'protect' || item === 'unprotect'), shape: p.shape, ratio: p.ratio, rot: p.rot, compare, hair: { col: rgb(p.hairHex), amt: segOK ? p.hairAmt : 0 }, mot: p.mot, motAmt: p.motAmt, animate, trim, mode, has, dur, protect: protectOn }
  useEffect(() => { dirty.current = true }, [p, compare, has, mode, segOK, faceOK, poseOK, cat, item, view])
  useEffect(() => { if (vid.current) { vid.current.playbackRate = speed; vid.current.muted = muted } }, [speed, muted])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2600); return () => clearTimeout(t) }, [toast])
  // param edits are committed to history after the render that applied them
  useLayoutEffect(() => { if (pendingCommit.current) { pendingCommit.current = false; commit() } })

  // ---------- setup: renderer, render loop, keyboard, context loss ----------
  useEffect(() => {
    vid.current = document.createElement('video'); vid.current.playsInline = true; vid.current.setAttribute('playsinline', '')
    try { rend.current = createRenderer(cv.current) } catch (e) { setToast('This device could not start the graphics engine: ' + e.message); return }
    const c = cv.current
    const onLost = e => { e.preventDefault(); setRestoring(true) } // lets the browser give the GPU back
    const onRestored = () => { // phones can drop the GPU under memory pressure: rebuild everything instead of crashing
      rend.current = createRenderer(c)
      if (st.current.has) {
        rend.current.setImage(st.current.mode === 'video' ? (vsrc.current || vid.current) : base.current); if (st.current.mode !== 'video') rend.current.setOriginal(base.current); rend.current.liqInit()
        if (field.current) rend.current.liqRestore(field.current)
        rend.current.setMask(maskC.current); rend.current.setHair(segC.current); rend.current.setNoise(noiseLv.current); if (frzC.current) rend.current.setFreeze(frzC.current)
      }
      preKey.current = ''; fieldKey.current = ''; setRestoring(false); dirty.current = true // rebuild skin layers and the reshape field too
    }
    c.addEventListener('webglcontextlost', onLost); c.addEventListener('webglcontextrestored', onRestored)
    const onWheel = e => {
      if (!st.current.has) return
      e.preventDefault(); const v = viewRef.current, z = clampN(v.z * Math.exp(-e.deltaY * .0015), 1, 10)
      zoomAbout(e.clientX, e.clientY, v, z)
    }
    mainEl.current.addEventListener('wheel', onWheel, { passive: false })
    const ro = new ResizeObserver(([e]) => { boxSize.current = [e.contentRect.width, e.contentRect.height]; dirty.current = true })
    ro.observe(mainEl.current); { const r = mainEl.current.getBoundingClientRect(); boxSize.current = [r.width, r.height] }
    lmkP.current = loadLandmarker().catch(() => null)
    const typing = e => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range'
    // Space = hold to compare (preventDefault on both keys, or a focused button would also get clicked); Ctrl/Cmd+Z = undo
    const kd = e => {
      if (e.code === 'Space' && !typing(e)) { e.preventDefault(); if (!e.repeat) setCompare(true) }
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ' && !typing(e)) { e.preventDefault(); e.shiftKey ? redoAct() : undoAct() }
    }
    const ku = e => { if (e.code === 'Space') { if (!typing(e)) e.preventDefault(); setCompare(false) } }
    addEventListener('keydown', kd); addEventListener('keyup', ku)
    let raf
    const loop = () => {
      raf = requestAnimationFrame(loop)
      const S = st.current; if (!S.has || !rend.current || rend.current.lost()) return
      const v = vid.current; let t = 0
      if (S.mode === 'video') {
        if (v.readyState >= 2) {
          if (vsrc.current) { vsrc.current.getContext('2d').drawImage(v, 0, 0, vsrc.current.width, vsrc.current.height); rend.current.update(vsrc.current) }
          else rend.current.update(v)
        }
        if (v.currentTime >= S.trim[1] && !v.paused && !exp.current) { v.currentTime = S.trim[0] }
        t = (v.currentTime - S.trim[0]) / Math.max(.01, S.trim[1] - S.trim[0])
        if (n.current++ % 4 === 0) faceVideo(v, S)
        if (n.current % 6 === 0) setVt(v.currentTime)
      } else if (S.animate || exp.current === 'photo') t = ((performance.now() - t0.current) / (S.dur * 1000)) % 1
      else if (!dirty.current) return
      dirty.current = false
      drawFrame(exp.current ? 1 : null, t)
      if (exp.current) { fr.current++; trk.current?.requestFrame?.() }
    }
    loop()
    return () => { cancelAnimationFrame(raf); removeEventListener('keydown', kd); removeEventListener('keyup', ku); ro.disconnect(); c.removeEventListener('webglcontextlost', onLost); c.removeEventListener('webglcontextrestored', onRestored) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function faceVideo(v, S) {
    const need = Object.values(S.shape).some(x => x) || S.adj.smooth || S.adj.teeth || S.adj.eyesBright
    if (!need || !vlmk.current) { lm.current = null; return }
    try {
      const f = vlmk.current.detectForVideo(small(v, 512), performance.now()).faceLandmarks[0]
      if (f) { lm.current = f; facesRef.current = [f]; faceVer.current++; vmaskC.current = buildMask(f, v.videoWidth, v.videoHeight, vmaskC.current || undefined); setMaskC(vmaskC.current) }
    } catch { /* skip this frame */ }
  }
  // one frame: refresh the skin / hair-removal layers if needed, build the warps, draw at screen resolution (or full size for export)
  function drawFrame(scale, t = 0) {
    const S = st.current, R = rend.current, [w, h] = srcWH()
    const needPre = S.adj.smooth > 0 || S.adj.smoothBody > 0 || S.adj.hairRemove > 0
    if (needPre) {
      const key = `${imgVer.current}|${S.adj.hairRemove > 0}|${S.mode === 'video' ? n.current : 0}`
      if (key !== preKey.current) {
        const fw = lm.current ? Math.abs(lm.current[454].x - lm.current[234].x) * w : w * .2
        R.prepass({ hair: S.adj.hairRemove > 0, hairPx: Math.max(2, w * .0017), smoothPx: Math.max(4, fw * .055) })
        preKey.current = key
      }
    }
    // face + body reshape: one smooth field, rebuilt only when a slider / detection changes
    const fk = `${JSON.stringify(S.shape)}|${JSON.stringify(S.body)}|${imgVer.current}|${faceVer.current}|${poseFor.current}|${!!segC.current}|${w}x${h}`
    if (fk !== fieldKey.current) {
      fieldKey.current = fk
      R.setShape(buildField({ aspect: w / h, faces: facesRef.current, shape: S.shape, pose: poseRef.current, body: S.body, mask: segC.current?.person }))
    }
    const aspect = RATIOS[S.ratio], [cw, ch] = R.cropOf(aspect, S.rot)
    // size the canvas on screen ourselves, and draw only as many pixels as the screen shows (x zoom), never more than the photo has
    const [bw, bh] = boxSize.current, fit = Math.min((bw - 24) / cw, (bh - 24) / ch, 1e9)
    const dispW = Math.max(1, cw * fit), dispH = Math.max(1, ch * fit), z = viewRef.current.z
    const zq = z <= 1.01 ? 1 : Math.min(4, 2 ** Math.ceil(Math.log2(z))), dpr = Math.min(2, window.devicePixelRatio || 1)
    const sc = scale ?? Math.min(1, dispW * dpr * zq / cw)
    const c = cv.current
    if (c.style.width !== dispW + 'px') { c.style.width = dispW + 'px'; c.style.height = dispH + 'px' }
    R.draw({ adj: S.adj, aspect, rot: S.rot, compare: S.compare, hair: S.hair, protect: S.protect, showFreeze: S.showFreeze, scale: sc, mot: { id: S.mot, amt: S.motAmt, t } })
  }
  const srcWH = () => st.current.mode === 'video'
    ? (vsrc.current ? [vsrc.current.width, vsrc.current.height] : [vid.current.videoWidth, vid.current.videoHeight])
    : [base.current.width, base.current.height]

  // ---------- loading ----------
  async function load(f) {
    if (!f) return
    try {
      if (f.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(f.name)) return await loadVideo(f)
      await loadPhoto(f)
    } catch (e) { setToast('Could not open this file: ' + (e.message || e)) }
  }
  async function loadPhoto(f) {
    const id = ++loadId.current
    vid.current.pause(); setPlaying(false); setAnimate(false)
    const url = URL.createObjectURL(f), im = new Image(); im.src = url
    try { await im.decode() } finally { URL.revokeObjectURL(url) }
    const k = Math.min(1, Math.min(MAX_SIDE, rend.current.maxTex || 4096) / Math.max(im.naturalWidth, im.naturalHeight))
    const b = document.createElement('canvas'); b.width = Math.round(im.naturalWidth * k); b.height = Math.round(im.naturalHeight * k)
    b.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, b.width, b.height); im.src = ''
    if (base.current && base.current !== b) { base.current.width = base.current.height = 0 } // free the previous photo right away (iOS counts canvas memory)
    base.current = b; lm.current = null; facesRef.current = []; vsrc.current = null; poseRef.current = null; poseFor.current = -1; setPoseOK(null); frzC.current = null; rend.current.setFreeze(null); imgVer.current++; setSegOK(false); setFaceOK(false); setThumbs({}); setAiLog([]); setAiAsk(null); setAiFollow(null); aiLast.current = []
    stats.current = photoStats(b); noiseLv.current = estimateNoise(b); rend.current.setNoise(noiseLv.current)
    rend.current.setImage(b); rend.current.setOriginal(b); freshEdit(); setMaskC(null); setSegC(null); setMode('photo'); setHas(true); setCat(null)
    setToast('Detecting face…')
    await new Promise(r => setTimeout(r, 30)) // let the photo appear first
    const L = await lmkP.current
    if (id !== loadId.current) return
    let faces = []
    try { faces = byFaceSize(L?.detect(small(b)).faceLandmarks) } catch { /* detector failed: face tools stay off */ }
    facesRef.current = faces; faceVer.current++
    if (faces.length) { lm.current = faces[0]; maskC.current = buildMask(faces, b.width, b.height, maskC.current || undefined); rend.current.setMask(maskC.current); setFaceOK(true); setToast(faces.length > 1 ? `${faces.length} faces found` : '') }
    else setToast(L ? 'No face found — face tools are off' : '')
    makeThumbs(b)
    segP.current ??= loadSegmenter().catch(() => null)
    const sg = await segP.current
    if (sg && id === loadId.current) try { setSegC(segMasks(sg, b)); setSegOK(true) } catch { /* no hair / person mask */ }
    if (id === loadId.current && (st.current.cat === 'body')) ensurePose()
    dirty.current = true
  }
  async function loadVideo(f) {
    ++loadId.current
    const v = vid.current; v.pause(); v.src = URL.createObjectURL(f); v.muted = muted
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('this video format is not supported')) })
    if (!isFinite(v.duration)) { v.currentTime = 1e101; await new Promise(r => (v.ontimeupdate = r)); v.ontimeupdate = null }
    v.currentTime = 0; lm.current = null; facesRef.current = []; poseRef.current = null; setPoseOK(null); frzC.current = null; rend.current.setFreeze(null); imgVer.current++; setSegOK(false); setFaceOK(false); setAiLog([])
    const k = Math.min(1, VIDEO_SIDE / Math.max(v.videoWidth, v.videoHeight))
    if (k < 1) { const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); vsrc.current = c } else vsrc.current = null
    if (base.current) { base.current.width = base.current.height = 0 }
    rend.current.setImage(vsrc.current || v); rend.current.setOriginal(null); noiseLv.current = .008; rend.current.setNoise(.008); st.current.mode = 'video'; freshEdit(); setMaskC(null); setSegC(null)
    setVd(v.duration); setTrim([0, v.duration]); setVt(0); setMode('video'); setHas(true); setPlaying(false); setCat(null)
    setToast('Video loaded'); makeThumbs(vsrc.current || v)
    vlmk.current ??= await loadLandmarker('VIDEO').catch(() => null)
  }
  // body pose: the model loads the first time a body tool is used, then each photo is scanned once
  async function ensurePose() {
    if (st.current.mode !== 'photo' || !base.current) return null
    if (poseFor.current === imgVer.current) return poseRef.current
    const id = imgVer.current; setPoseOK('busy')
    try {
      poseL.current ??= loadPose()
      const P = await poseL.current
      if (id !== imgVer.current) return null
      const pose = mainPose(P.detect(small(base.current)))
      poseRef.current = pose; poseFor.current = id; setPoseOK(!!pose); dirty.current = true
      if (!pose) setToast('No body found — Body tools need a person with shoulders in view')
      return pose
    } catch { poseL.current = null; setPoseOK(false); setToast('Could not load the body model — check your connection'); return null }
  }
  // how grainy the photo naturally is (noise level), so edited areas can get the same grain back
  function estimateNoise(src) {
    const W = Math.min(320, src.width), H = Math.min(320, src.height), x0 = (src.width - W) >> 1, y0 = (src.height - H) >> 1
    const d = src.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, W, H).data, L = new Float32Array(W * H), v = []
    for (let i = 0; i < W * H; i++) L[i] = (d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114) / 255
    for (let y = 1; y < H - 1; y += 2) for (let x = 1; x < W - 1; x += 2) { const i = y * W + x; v.push(Math.abs(L[i] - (L[i - 1] + L[i + 1] + L[i - W] + L[i + W]) / 4)) }
    v.sort((a, b) => a - b)
    return Math.min(.05, Math.max(.003, v[v.length >> 1] * 1.4826 / 1.118))
  }
  // brightness / contrast stats of the photo, for one-tap Auto
  function photoStats(src) {
    const c = small(src, 160), d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data
    let sum = 0, sq = 0, dark = 0, n = d.length / 4
    for (let i = 0; i < d.length; i += 4) { const l = (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) / 255; sum += l; sq += l * l; if (l < .12) dark++ }
    const mean = sum / n; return { mean, std: Math.sqrt(Math.max(0, sq / n - mean * mean)), dark: dark / n }
  }
  const autoVals = () => {
    const s0 = stats.current || { mean: .5, std: .22, dark: 0 }, r = v => Math.round(v * 100) / 100
    return { exposure: r(clampN(Math.log2(.48 / Math.max(.05, s0.mean)) * .55, -.5, .6)), contrast: r(clampN((.24 / Math.max(.05, s0.std) - 1) * .35, -.15, .3)), shadows: r(clampN(s0.dark * 2.2, 0, .45)), vibrance: .18, sharpen: .12 }
  }
  // filter previews rendered from the user's own photo with a tiny throwaway renderer
  function makeThumbs(src) {
    try {
      const w = src.videoWidth || src.width, h = src.videoHeight || src.height, k = 96 / Math.min(w, h)
      const sm = document.createElement('canvas'); sm.width = Math.round(w * k); sm.height = Math.round(h * k); sm.getContext('2d').drawImage(src, 0, 0, sm.width, sm.height)
      const oc = document.createElement('canvas'), r = createRenderer(oc), out = {}
      r.setImage(sm)
      for (const l of [{ id: 'none' }, ...LOOKS]) {
        r.draw({ adj: l.id === 'none' ? ZERO : applyLooks(ZERO, [{ id: l.id, weight: 1 }], 1), aspect: 1, rot: 0 })
        out[l.id] = oc.toDataURL('image/jpeg', .8)
      }
      r.dispose(); oc.width = oc.height = 0; sm.width = sm.height = 0
      setThumbs(out)
    } catch { /* previews are optional */ }
  }
  const togglePlay = () => { const v = vid.current; if (v.paused) { if (v.currentTime >= trim[1]) v.currentTime = trim[0]; v.play(); setPlaying(true) } else { v.pause(); setPlaying(false) } }
  const setMaskC = c => { maskC.current = c; rend.current.setMask(c) }
  const setSegC = c => { segC.current = c; rend.current.setHair(c) }
  const applyView = v => { viewRef.current = v; setView(v) }
  function freshEdit() { // new photo/video: empty liquify field, empty history, default params, reset zoom
    rend.current.liqInit(); const [w, h] = rend.current.liqSize(); field.current = zeroField(w, h)
    hist.current = []; redo.current = []; session.current = null; setCanUndo([false, false]); applyView({ z: 1, x: 0, y: 0 })
    setP(PARAMS0); committed.current = PARAMS0; pRef.current = PARAMS0
  }

  // ---------- history: brush strokes AND every slider / option change ----------
  function pushHist(entry) {
    entry.seq = ++seq.current
    hist.current.push(entry); if (hist.current.length > HIST_CAP) { hist.current.shift(); if (session.current) session.current.trimmed = true }
    redo.current = []; setCanUndo([true, false])
  }
  function commit() {
    const now = pRef.current, before = committed.current
    if (JSON.stringify(now) === JSON.stringify(before)) return
    committed.current = now; pushHist({ t: 'p', before, after: now })
  }
  const edit = fn => { setP(fn); pendingCommit.current = true }           // a discrete change (tap): committed right away
  const live = fn => setP(fn)                                              // a slider drag: committed when the finger lifts
  const setParams = v => { pRef.current = v; committed.current = v; setP(v) }
  function applyEntry(e, dir) {
    if (e.t === 'liq') { const s = dir < 0 ? e.before : e.after; rend.current.liqRestore(s); pasteSnap(field.current, s) }
    else if (e.t === 'heal') applyPatches(dir < 0 ? [...e.before].reverse() : e.after)
    else if (e.t === 'frz') frzPatches(dir < 0 ? [...e.before].reverse() : e.after)
    else setParams(dir < 0 ? e.before : e.after)
    dirty.current = true
  }
  function undoAct() {
    if (drag.current) return
    commit()
    const e = hist.current.pop(); if (!e) return
    applyEntry(e, -1); redo.current.push(e); setCanUndo([hist.current.length > 0, true])
  }
  function redoAct() {
    if (drag.current) return
    const e = redo.current.pop(); if (!e) return
    applyEntry(e, 1); hist.current.push(e); setCanUndo([true, redo.current.length > 0])
  }
  // ---------- tool sessions: ✕ cancels everything done since the tool opened, ✓ keeps it ----------
  function openCat(c) {
    commit()
    session.current = { seq: seq.current, params: pRef.current, field: field.current?.b.slice(), trimmed: false }
    setCat(c); setItem(DEFAULT_ITEM[c] ?? (c === 'filters' ? p.look : null))
    if (c === 'body') ensurePose()
    if (c === 'ai') setTimeout(() => aiIn.current?.focus(), 250)
  }
  function closeCat(keep) {
    if (drag.current) return
    commit()
    const s = session.current
    if (!keep && s) {
      while (hist.current.length && hist.current[hist.current.length - 1].seq > s.seq) applyEntry(hist.current.pop(), -1)
      if (s.trimmed) { setParams(s.params); const [w, h] = rend.current.liqSize(); const fs = { r: [0, 0, w, h], b: s.field }; rend.current.liqRestore(fs); field.current = { r: [0, 0, w, h], b: s.field.slice() } }
      redo.current = []; setCanUndo([hist.current.length > 0, false])
    }
    session.current = null; setCat(null); setItem(null); hideRing(); dirty.current = true
  }

  // ---------- zoom & pan (two fingers, wheel, or one finger when no brush is active) ----------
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

  // ---------- brushes ----------
  const pt = e => { const r = cv.current.getBoundingClientRect(); return rend.current.mapPoint((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) }
  const liqMode = cat === 'reshape' && item in MODE_ID ? item : null
  const frzMode = cat === 'reshape' && (item === 'protect' || item === 'unprotect')
  const tool = has ? (mode === 'photo' && cat === 'retouch' && item === 'heal' ? 'heal' : liqMode ? 'liq' : frzMode ? 'frz' : null) : null
  // brush size is relative to the on-screen photo, so zooming in gives finer control
  const rad = (t = tool) => Math.max(2, (t === 'heal' ? brush : lsize) * srcWH()[0] / 1000 / viewRef.current.z)
  function hideRing() { if (ringEl.current) ringEl.current.style.display = 'none' }
  function showRing(x, y, t = tool) {
    const el = ringEl.current; if (!el || !t) return hideRing()
    const m = mainEl.current.getBoundingClientRect(), c = cv.current.getBoundingClientRect(), rr = rad(t) * c.width / rend.current.lastCrop()[0]
    Object.assign(el.style, { display: 'block', left: x - m.left - rr + 'px', top: y - m.top - rr + 'px', width: rr * 2 + 'px', height: rr * 2 + 'px' })
  }
  useEffect(() => { // preview the brush size in the middle of the photo while the size slider moves
    if (!has || !tool || drag.current) return
    const c = cv.current.getBoundingClientRect(); showRing(c.left + c.width / 2, c.top + c.height / 2)
    clearTimeout(ringT.current); ringT.current = setTimeout(() => !drag.current && hideRing(), 700)
  }, [lsize, brush]) // eslint-disable-line react-hooks/exhaustive-deps
  function personAt(x, y) { // 0..1 person mask value at a photo pixel (used when Protect background is on)
    const s = segC.current; if (!s) return 1
    const d = s.getContext('2d', { willReadFrequently: true }).getImageData(Math.min(s.width - 1, x / base.current.width * s.width | 0), Math.min(s.height - 1, y / base.current.height * s.height | 0), 1, 1).data
    return d[1] / 255
  }
  function heal([x, y]) {
    let [dx, dy] = dispPx(field.current, x, y, base.current.width, base.current.height)
    if (st.current.protect) { const k = personAt(x, y); dx *= k; dy *= k }
    x -= dx; y -= dy // aim at the pixel actually shown under the finger
    const b = base.current, ctx = b.getContext('2d', { willReadFrequently: true }), r = rad('heal'), sx = x + 2.5 * r < b.width ? x + 2.5 * r : x - 2.5 * r
    const x0 = Math.max(0, Math.floor(x - r)), y0 = Math.max(0, Math.floor(y - r)), w = Math.min(b.width, Math.ceil(x + r)) - x0, h = Math.min(b.height, Math.ceil(y + r)) - y0
    if (w < 2 || h < 2) return
    cur.current.before.push({ x: x0, y: y0, img: ctx.getImageData(x0, y0, w, h) }) // small undo patch, never a full-photo copy
    const t = (healC.current ??= document.createElement('canvas')), size = Math.ceil(2 * r) // one reused scratch canvas
    if (t.width !== size) { t.width = t.height = size } else t.getContext('2d').clearRect(0, 0, size, size)
    const g = t.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.drawImage(b, sx - r, y - r, 2 * r, 2 * r, 0, 0, size, size)
    const gr = g.createRadialGradient(r, r, r * .4, r, r, r); gr.addColorStop(0, '#000'); gr.addColorStop(1, 'rgba(0,0,0,0)')
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = gr; g.fillRect(0, 0, size, size)
    ctx.drawImage(t, x - r, y - r); rend.current.patchImage(ctx.getImageData(x0, y0, w, h), x0, y0); dirty.current = true
  }
  // Protect brush: paints a mask (shown in red) that liquify can never move
  function freezeDab([x, y], erase) {
    const R = rend.current, [fw, fh] = R.liqSize(), [w, h] = srcWH(), k = fw / w
    if (!frzC.current) { const c = document.createElement('canvas'); c.width = fw; c.height = fh; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, fw, fh); frzC.current = c; R.setFreeze(c) }
    const c = frzC.current, g = c.getContext('2d', { willReadFrequently: true }), r = rad('liq') * k, cx = x * k, cy = y * k
    const x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r)), bw = Math.min(fw, Math.ceil(cx + r)) - x0, bh = Math.min(fh, Math.ceil(cy + r)) - y0
    if (bw < 1 || bh < 1) return
    cur.current.before.push({ x: x0, y: y0, img: g.getImageData(x0, y0, bw, bh) })
    const gr = g.createRadialGradient(cx, cy, r * .55, cx, cy, r)
    gr.addColorStop(0, erase ? 'rgba(0,0,0,1)' : 'rgba(255,255,255,1)'); gr.addColorStop(1, erase ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,0)')
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill()
    R.patchFreeze(g.getImageData(x0, y0, bw, bh), x0, y0); dirty.current = true
  }
  function freezeLine(a, b, erase) { const r = rad('liq'), n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (r * .3))); for (let i = 1; i <= n; i++) freezeDab([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n], erase) }
  function restoreStroke(a, b) {
    const r = rad('liq'), n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (r * .12)))
    for (let i = 1; i <= n; i++) rend.current.liqDab(4, a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, r, lstr * .25)
    dirty.current = true
  }
  function holdTick(now) { // Bloat / Pucker / Twirl act continuously while held, at the same speed on every phone
    if (!drag.current || cur.current?.t !== 'liq') return
    const dt = Math.min(50, now - cur.current.tt); cur.current.tt = now
    const id = MODE_ID[cur.current.mode], k = lstr * (id === 3 ? .07 : .035) * dt / 16.7
    if (k > 0) { rend.current.liqDab(id, last.current[0], last.current[1], rad('liq'), k); dirty.current = true }
    tick.current = requestAnimationFrame(holdTick)
  }
  function beginStroke(e) {
    rend.current.liqBox()
    cur.current = tool === 'heal' ? { t: 'heal', before: [] } : tool === 'frz' ? { t: 'frz', before: [], erase: item === 'unprotect' } : { t: 'liq', tt: performance.now(), mode: liqMode }
    drag.current = true; last.current = pt(e); showRing(e.clientX, e.clientY)
    if (tool === 'heal') return heal(last.current)
    if (tool === 'frz') return freezeDab(last.current, cur.current.erase)
    const id = MODE_ID[liqMode]
    if (id === 0) rend.current.pushBegin(...last.current)
    else if (id === 4) restoreStroke(last.current, last.current)
    else tick.current = requestAnimationFrame(holdTick)
  }
  function endStroke() {
    if (!drag.current) return
    drag.current = false; cancelAnimationFrame(tick.current); rend.current.pushEnd()
    const c = cur.current; cur.current = null
    if (c.t === 'liq') {
      let box = rend.current.liqBox(); if (!box) return
      if (c.mode !== 'restore') { rend.current.liqRelax(box, rad('liq'), 2, .55); const b2 = rend.current.liqBox(); if (b2) box = [Math.min(box[0], b2[0]), Math.min(box[1], b2[1]), Math.max(box[2], b2[2]), Math.max(box[3], b2[3])] }
      const before = cropSnap(field.current, box), after = rend.current.liqSnapshot(box)
      pasteSnap(field.current, after); pushHist({ t: 'liq', before, after })
    } else if (c.before.length) {
      const ctx = (c.t === 'frz' ? frzC.current : base.current).getContext('2d', { willReadFrequently: true })
      pushHist({ t: c.t, before: c.before, after: c.before.map(q => ({ x: q.x, y: q.y, img: ctx.getImageData(q.x, q.y, q.img.width, q.img.height) })) })
      if (c.t === 'heal') imgVer.current++
    }
  }
  function cancelStroke() { // a second finger landed: it's a pinch, so undo what the first finger did
    if (!drag.current) return
    drag.current = false; cancelAnimationFrame(tick.current); rend.current.pushEnd()
    const c = cur.current; cur.current = null
    if (c.t === 'liq') { const box = rend.current.liqBox(); if (box) rend.current.liqRestore(cropSnap(field.current, box)) }
    else if (c.t === 'frz') frzPatches([...c.before].reverse())
    else applyPatches([...c.before].reverse())
    dirty.current = true
  }
  function applyPatches(list) {
    const ctx = base.current.getContext('2d', { willReadFrequently: true })
    for (const q of list) { ctx.putImageData(q.img, q.x, q.y); rend.current.patchImage(q.img, q.x, q.y) }
    imgVer.current++
  }
  function frzPatches(list) {
    if (!frzC.current) return
    const ctx = frzC.current.getContext('2d', { willReadFrequently: true })
    for (const q of list) { ctx.putImageData(q.img, q.x, q.y); rend.current.patchFreeze(q.img, q.x, q.y) }
  }
  function resetLiq() {
    if (drag.current) return
    const [w, h] = rend.current.liqSize(), before = { r: [0, 0, w, h], b: field.current.b.slice() }, after = zeroField(w, h)
    rend.current.liqRestore(after); field.current = zeroField(w, h); pushHist({ t: 'liq', before, after }); dirty.current = true
  }
  // ---------- pointer routing: 1 finger = brush (or pan when zoomed), 2 fingers = pinch zoom ----------
  function onDown(e) {
    if (!has || restoring) return
    try { cv.current.setPointerCapture(e.pointerId) } catch { /* synthetic pointer */ }
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ptrs.current.size >= 2) { cancelStroke(); startGesture(); return }
    if (tool) beginStroke(e); else if (viewRef.current.z > 1) startGesture()
  }
  function onMove(e) {
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (gest.current) return updateGesture()
    if (tool && (drag.current || e.pointerType === 'mouse')) showRing(e.clientX, e.clientY)
    if (!drag.current) return
    const co = e.nativeEvent.getCoalescedEvents?.(), list = co && co.length ? co : [e.nativeEvent], id = MODE_ID[cur.current?.mode]
    for (const ev of list) {
      const q = pt(ev)
      if (cur.current?.t === 'heal') heal(q)
      else if (cur.current?.t === 'frz') freezeLine(last.current, q, cur.current.erase)
      else if (id === 0) { rend.current.pushTo(q[0], q[1], rad('liq'), lstr); dirty.current = true }
      else if (id === 4) restoreStroke(last.current, q)
      last.current = q
    }
  }
  function onUp(e) {
    ptrs.current.delete(e.pointerId)
    if (gest.current) { if (ptrs.current.size === 0) gest.current = null; return }
    endStroke()
    if (e.pointerType !== 'mouse') hideRing()
  }

  // ---------- export ----------
  async function deliver(blob, name) {
    const file = new File([blob], name, { type: blob.type })
    if (PHONE && navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return } catch (e) { if (e.name === 'AbortError') return }
    }
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000)
  }
  async function save(type) {
    setSheet(false); commit()
    drawFrame(1) // full resolution for the file, then the preview goes back to screen size
    const blob = await new Promise(r => cv.current.toBlob(r, type, 0.95))
    dirty.current = true
    if (!blob) return setToast('Could not save — try again')
    deliver(blob, 'edit.' + (type === 'image/png' ? 'png' : 'jpg'))
  }
  async function exportClip() {
    setSheet(false)
    if (exp.current || typeof MediaRecorder === 'undefined') return setToast('Video export is not supported in this browser')
    const v = vid.current, isPhoto = mode === 'photo'
    exp.current = isPhoto ? 'photo' : 'video'; drawFrame(1, 0) // full size BEFORE recording starts: the video size must never change mid-file
    const stream = cv.current.captureStream(window.CanvasCaptureMediaStreamTrack?.prototype.requestFrame ? 0 : 30)
    trk.current = stream.getVideoTracks()[0]
    if (!isPhoto) {
      if (!muted) (v.captureStream?.() || new MediaStream()).getAudioTracks().forEach(t => stream.addTrack(t))
      v.currentTime = trim[0]; v.playbackRate = speed; await v.play()
    } else t0.current = performance.now()
    const mt = ['video/mp4;codecs=avc1.42E01E', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m))
    const rec = new MediaRecorder(stream, { mimeType: mt, videoBitsPerSecond: 5e6 }), chunks = []
    rec.ondataavailable = e => e.data.size && chunks.push(e.data)
    const stopped = new Promise(r => (rec.onstop = r))
    dirty.current = true; setBusy(true); rec.start(200)
    fr.current = 0; const started = performance.now()
    if (isPhoto) { while ((performance.now() - started < dur * 1000 || fr.current < 8) && performance.now() - started < dur * 4000) await new Promise(r => setTimeout(r, 50)) }
    else await new Promise(r => { const iv = setInterval(() => { if (v.currentTime >= trim[1] || v.ended) { clearInterval(iv); r() } }, 40) })
    if (!isPhoto) { v.pause(); const w0 = performance.now(); while (fr.current < 8 && performance.now() - w0 < 3000) await new Promise(r => setTimeout(r, 50)) }
    rec.requestData?.(); rec.stop(); await stopped
    if (!isPhoto) { v.pause(); v.playbackRate = speed; v.currentTime = trim[0]; setPlaying(false) }
    exp.current = null; trk.current = null; setBusy(false); dirty.current = true
    deliver(new Blob(chunks, { type: mt }), 'clip.' + (mt.includes('mp4') ? 'mp4' : 'webm'))
  }

  // ---------- AI mode ----------
  // The assistant reads the request, says what it is doing while it works, then applies everything as one undoable step.
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  const STEP = { body: 'Reshaping your body', shape: 'Adjusting your face', adj: 'Retouching and colour', look: 'Applying the filter', hairAmt: 'Colouring your hair', ratio: 'Cropping', rot: 'Straightening', mot: 'Adding motion' }
  async function submitAI(text, opt) {
    let q = String(text || '').trim(); if ((!q && !opt) || aiBusy) return
    // a short typed answer to a question fills the question's template ("arms" -> "make my arms bigger")
    if (!opt && aiAsk?.template && q.split(/\s+/).length <= 3 && !/\b(bigger|smaller|slim|more|less|remove)\b/i.test(q)) q = aiAsk.template.replace('{x}', q)
    setAiBusy(true); setAiText(''); setAiAsk(null); setAiFollow(null)
    const shown = opt?.label || q
    const think = t => setAiLog(l => [...l.filter(x => !x.pending), { q: shown, a: t, pending: true }])
    try {
      think('Thinking')
      await sleep(450)
      if (opt?.action === 'natural') { // dial strong edits back to a natural level
        const cur = pRef.current; let np = cur
        for (const path of opt.paths) { const [a, b] = path.split('.'); const v = cur[a][b]; np = { ...np, [a]: { ...np[a], [b]: Math.sign(v) * Math.min(Math.abs(v), .55) } } }
        think('Keeping it natural'); await sleep(500); edit(() => np)
        setAiLog(l => [...l.filter(x => !x.pending).slice(-5), { q: shown, a: 'Done — brought it back to a natural-looking level.' }]); setAiN(x => x + 1); setAiFollow([['A bit more', 'a bit more'], ['Undo that', 'undo']])
        return
      }
      let r = interpret(q, pRef.current, { hasFace: faceOK, hasSeg: segOK, auto: autoVals, last: aiLast.current })
      let reply = r.reply
      if (r.action === 'undo') { think('Undoing'); await sleep(350); undoAct() }
      else if (r.action === 'reset') { think('Going back to the original'); await sleep(500); commit(); if (field.current?.b.some((v, i) => (i % 4 === 0 || i % 4 === 2) ? v !== 128 : v !== 0)) resetLiq(); edit(() => ({ ...PARAMS0, protect: pRef.current.protect })) }
      else {
        if (r.needsPose) {
          if (mode !== 'photo') { r = interpret(q, pRef.current, { hasFace: faceOK, hasSeg: segOK, auto: autoVals, last: aiLast.current, hasBody: false }); reply = r.reply.replace('no body found in this photo', 'body tools work on photos') }
          else {
            think('Finding your body')
            const pose = await ensurePose()
            if (!pose) { r = interpret(q, pRef.current, { hasFace: faceOK, hasSeg: segOK, auto: autoVals, last: aiLast.current, hasBody: false }); reply = r.reply }
          }
        }
        // say what is being changed, one step at a time, then apply it all at once (smooth and undoable)
        const groups = [...new Set(r.changes.map(ch => STEP[(ch.path || '').split('.')[0]] || (/^Filter/.test(ch.label) ? STEP.look : /^Crop/.test(ch.label) ? STEP.ratio : /^Motion/.test(ch.label) ? STEP.mot : /^Hair colour/.test(ch.label) ? STEP.hairAmt : 'Applying')))]
        for (const g of groups) { think(g); await sleep(Math.min(700, 300 + 120 * r.changes.length)) }
        if (r.changes.length) { edit(() => r.params); aiLast.current = r.last }
      }
      setAiLog(l => [...l.filter(x => !x.pending).slice(-5), { q: shown, a: reply }]); setAiN(x => x + 1)
      if (r.ask) setAiAsk({ template: r.ask.template, options: r.ask.options })
      else if (r.followups) setAiFollow([...(r.strong ? [['Keep it natural', null, { action: 'natural', paths: r.strong, label: 'Keep it natural' }]] : []), ['A bit more', 'a bit more'], ['A bit less', 'a bit less'], ['Undo that', 'undo']])
    } finally { setAiBusy(false) }
  }
  // ---------- control panel for the open tool ----------
  const A = k => ({ value: p.adj[k], set: v => live(q => ({ ...q, adj: { ...q.adj, [k]: v } })) })
  const pick = (id, fn) => { setItem(id); fn?.() }
  function controls() {
    const S = (label, value, onChange, o = {}) => <HSlider key={label} label={label} value={value} onChange={onChange} onCommit={commit} {...o} />
    if (cat === 'filters') return p.look ? S('Filter intensity', p.lookAmt, v => live(q => ({ ...q, lookAmt: v })), { min: 0, max: 1 }) : <Hint>Pick a filter</Hint>
    if (cat === 'adjust' && item === 'auto') return <Hint>Light and colour set automatically — fine-tune with the other sliders</Hint>
    if (cat === 'adjust') { const a = A(item); return S(ADJUST.find(x => x[0] === item)[1], a.value, a.set, UNIPOLAR.has(item) ? { min: 0, max: 1 } : { min: -1, max: 1, bipolar: true }) }
    if (cat === 'retouch') {
      if (item === 'heal') return mode === 'photo' ? S('Brush size', brush, setBrush, { min: 5, max: 60, step: 1, show: v => Math.round(v) }) : <Hint>Blemish brush works on photos</Hint>
      if (item === 'auto') { const k = clampN(p.adj.smooth / .45, 0, 1); return S('Auto intensity', k, v => live(q => ({ ...q, adj: { ...q.adj, smooth: .45 * v, teeth: .35 * v, eyesBright: .3 * v, sharpen: .2 * v } })), { min: 0, max: 1 }) }
      if (item === 'hairRemove') { const a = A(item); return <>{S('Hair remover', a.value, a.set, { min: 0, max: 1 })}<div className="text-[11px] text-[#8e8e93] -mt-1 pb-1">Removes body hair and stubble on skin. Full beards get lighter, not erased.</div></> }
      const a = A(item), hint = { smooth: 'Smooths the skin on every face — not the body', smoothBody: 'Smooths arms, chest, back and legs — not the face' }[item]
      return <>{S(RETOUCH.find(x => x[0] === item)[1], a.value, a.set, { min: 0, max: 1 })}{hint && <div className="text-[11px] text-[#8e8e93] -mt-1 pb-1">{hint}</div>}</>
    }
    if (cat === 'body') {
      if (mode !== 'photo') return <Hint>Body tools work on photos</Hint>
      if (poseOK === 'busy' || poseOK === null) return <Hint>Finding your body…</Hint>
      if (!poseOK) return <Hint>No body found — the shoulders need to be in the photo</Hint>
      return <>{S(BODY.find(x => x[0] === item)[1], p.body[item], v => live(q => ({ ...q, body: { ...q.body, [item]: v } })), { min: -1, max: 1, bipolar: true })}<div className="text-[11px] text-[#8e8e93] -mt-1 pb-1">{BODY_HINT[item]}</div></>
    }
    if (cat === 'face') return faceOK ? <>{S(FACE.find(x => x[0] === item)[1], p.shape[item], v => live(q => ({ ...q, shape: { ...q.shape, [item]: v } })), { min: -1, max: 1, bipolar: true })}<div className="text-[11px] text-[#8e8e93] -mt-1 pb-1">{FACE_HINT[item]}{facesRef.current.length > 1 ? ` · all ${facesRef.current.length} faces` : ''}</div></> : <Hint>No face found in this {mode}</Hint>
    if (cat === 'background') return !segOK ? <Hint>{mode === 'photo' ? 'Finding the person…' : 'Background tools work on photos'}</Hint> : S(BG.find(x => x[0] === item)[1], p.adj[item], A(item).set, { min: 0, max: 1 })
    if (cat === 'reshape') {
      if (frzMode) return <>{S('Size', lsize, setLsize, { min: 10, max: 200, step: 1, show: v => Math.round(v / 2), caption: 'Size' })}<div className="text-[11px] text-[#8e8e93] -mt-1 pb-1">{item === 'protect' ? 'Paint over things that must not move (door frames, mirrors, other people)' : 'Paint to remove protection'}</div></>
      if (liqMode) return <>{S('Size', lsize, setLsize, { min: 10, max: 200, step: 1, show: v => Math.round(v / 2), caption: 'Size' })}{S('Strength', lstr, setLstr, { min: .1, max: 1, caption: 'Strength' })}</>
      return null
    }
    if (cat === 'hair') return mode !== 'photo' ? <Hint>Hair color works on photos</Hint> : !segOK ? <Hint>Finding hair…</Hint> : S('Intensity', p.hairAmt, v => live(q => ({ ...q, hairAmt: v })), { min: 0, max: 1 })
    if (cat === 'crop') return S('Straighten', p.rot, v => live(q => ({ ...q, rot: v })), { min: -30, max: 30, step: .5, bipolar: true, show: v => `${v > 0 ? '+' : ''}${v.toFixed(1).replace('.0', '')}°` })
    if (cat === 'motion') return <>
      {S('Motion strength', p.motAmt, v => live(q => ({ ...q, motAmt: v })), { min: 0, max: 2 })}
      {mode === 'photo' && <div className="flex items-center gap-2 pb-1">
        {[2, 3, 5, 8].map(s => <button key={s} onClick={() => setDur(s)} className={`press px-3 h-8 rounded-full text-[12px] ${dur === s ? 'bg-white text-black' : 'bg-[#1c1c1e] text-[#8e8e93]'}`}>{s}s</button>)}
        <span className="flex-1" />
        <button onClick={() => { t0.current = performance.now(); setAnimate(a => !a) }} className="press px-3 h-8 rounded-full text-[12px] bg-[#1c1c1e]">{animate ? 'Stop' : 'Preview'}</button>
      </div>}
    </>
    if (cat === 'video') {
      if (item === 'trimStart') return S('Trim start', trim[0], x => setTrim(([, e]) => [Math.min(x, e - .1), e]), { min: 0, max: vd, step: .05, show: fmtS })
      if (item === 'trimEnd') return S('Trim end', trim[1], x => setTrim(([s]) => [s, Math.max(x, s + .1)]), { min: 0, max: vd, step: .05, show: fmtS })
      if (item === 'speed') return S('Speed', speed, setSpeed, { min: .25, max: 2, step: .05, show: v => v.toFixed(2).replace(/0$/, '') + '×' })
      return <Hint>{muted ? 'Sound is off' : 'Sound is on'}</Hint>
    }
    return null
  }
  const fmtS = v => v.toFixed(1) + 's'
  function items() {
    if (cat === 'filters') return <>
      <Tile id="none" label="Original" active={!p.look} onClick={() => { setItem(null); edit(q => ({ ...q, look: null })) }}>{thumbs.none ? <img src={thumbs.none} alt="" className="w-12 h-12 rounded-full object-cover" /> : null}</Tile>
      {LOOKS.map(l => <Tile key={l.id} id={l.id} label={l.name} active={p.look === l.id} onClick={() => { setItem(l.id); edit(q => ({ ...q, look: l.id, lookAmt: q.look === l.id ? q.lookAmt : 1 })) }}>
        {thumbs[l.id] ? <img src={thumbs[l.id]} alt="" className={`w-12 h-12 rounded-full object-cover ${p.look === l.id ? 'ring-2 ring-white ring-offset-2 ring-offset-black' : ''}`} /> : null}</Tile>)}
    </>
    if (cat === 'body') return BODY.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={mode !== 'photo' || poseOK === false} dot={p.body[k] !== 0} onClick={() => pick(k)} />)
    if (cat === 'face') return FACE.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={!faceOK} dot={p.shape[k] !== 0} onClick={() => pick(k)} />)
    if (cat === 'background') return BG.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={!segOK} dot={p.adj[k] > 0} onClick={() => pick(k)} />)
    if (cat === 'adjust') return [<Tile key="auto" id="auto" label="Auto" icon="wand" active={item === 'auto'} onClick={() => { setItem('auto'); edit(q => ({ ...q, adj: { ...q.adj, ...autoVals() } })) }} />, ...ADJUST.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} dot={p.adj[k] !== 0} onClick={() => pick(k)} />)]
    if (cat === 'retouch') return RETOUCH.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={(k === 'heal' && mode !== 'photo') || (k !== 'heal' && k !== 'hairRemove' && k !== 'smoothBody' && !faceOK) || (k === 'hairRemove' && !faceOK && !segOK) || (k === 'smoothBody' && !segOK)}
      dot={k === 'auto' ? false : k !== 'heal' && p.adj[k] > 0} onClick={() => pick(k, () => { if (k === 'auto' && !p.adj.smooth) edit(q => ({ ...q, adj: { ...q.adj, smooth: .45 * .7, teeth: .35 * .7, eyesBright: .3 * .7, sharpen: .2 * .7 } })) })} />)
    if (cat === 'reshape') return <>
      {LIQUIFY.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} onClick={() => pick(k)} />)}
      <span className="shrink-0 w-px h-10 bg-[#2c2c2e] mx-1 self-start mt-1" />
      {FREEZE.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={mode !== 'photo'} onClick={() => pick(k)} />)}
    </>
    if (cat === 'hair') return <>
      <Tile id="nohair" label="None" icon="none" active={!p.hairAmt} onClick={() => edit(q => ({ ...q, hairAmt: 0 }))} disabled={!segOK} />
      {HAIR.map(([l, hx]) => <Tile key={hx} id={hx} label={l} active={!!p.hairAmt && p.hairHex === hx} disabled={!segOK} onClick={() => edit(q => ({ ...q, hairHex: hx, hairAmt: q.hairAmt || .8 }))}>
        <span className="w-8 h-8 rounded-full border border-white/20" style={{ background: hx }} /></Tile>)}
      <label className={`press shrink-0 w-[64px] flex flex-col items-center gap-1.5 ${segOK ? '' : 'opacity-30 pointer-events-none'}`}>
        <span className="w-12 h-12 rounded-full grid place-items-center bg-[#1c1c1e]"><Icon name="palette" /></span><span className="text-[11px] text-[#8e8e93]">Custom</span>
        <input aria-label="Custom hair color" type="color" value={p.hairHex} className="sr-only" onChange={e => live(q => ({ ...q, hairHex: e.target.value, hairAmt: q.hairAmt || .8 }))} onBlur={commit} />
      </label>
    </>
    if (cat === 'crop') return Object.keys(RATIOS).map(r => <Tile key={r} id={r} label={r === 'original' ? 'Original' : r} active={p.ratio === r} onClick={() => { setItem(r); edit(q => ({ ...q, ratio: r })) }}>
      <span className="border-[1.6px] border-current rounded-[3px]" style={r === 'original' ? { width: 20, height: 16, borderStyle: 'dashed' } : { width: RATIOS[r] >= 1 ? 20 : 20 * RATIOS[r], height: RATIOS[r] >= 1 ? 20 / RATIOS[r] : 20 }} /></Tile>)
    if (cat === 'motion') return MOTIONS.map(([k, l, id]) => <Tile key={k} id={k} label={l} icon={id === 0 ? 'none' : 'motion'} active={p.mot === id} onClick={() => { setItem(k); edit(q => ({ ...q, mot: id })) }} />)
    if (cat === 'video') return <>
      <Tile id="trimStart" label="Trim start" icon="scissors" active={item === 'trimStart'} onClick={() => pick('trimStart')} />
      <Tile id="trimEnd" label="Trim end" icon="scissors" active={item === 'trimEnd'} onClick={() => pick('trimEnd')} />
      <Tile id="speed" label="Speed" icon="speed" active={item === 'speed'} onClick={() => pick('speed')} />
      <Tile id="sound" label={muted ? 'Muted' : 'Sound'} icon={muted ? 'mute' : 'sound'} active={item === 'sound'} onClick={() => pick('sound', () => setMuted(m => !m))} />
    </>
    return null
  }
  const catTitle = CATS.find(c => c[0] === cat)?.[1]
  const cats = CATS.filter(c => c[0] !== 'video' || mode === 'video')

  // test / debug hook (read-only helpers + a synchronous draw for timing)
  if (typeof window !== 'undefined') window.__studio = { src: () => rend.current?.srcSize(), crop: () => rend.current?.lastCrop(), canvas: () => [cv.current.width, cv.current.height], draw: sc => { drawFrame(sc); dirty.current = true }, noise: v => { rend.current.setNoise(v ?? noiseLv.current); dirty.current = true }, params: () => pRef.current, pose: () => poseRef.current }
  // ---------- layout ----------
  return (
    <div className="h-full flex flex-col bg-black text-white" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); load(e.dataTransfer.files[0]) }}>
      <input ref={fileIn} type="file" accept="image/*,video/*" hidden onChange={e => { load(e.target.files[0]); e.target.value = '' }} />
      {/* top bar */}
      <header className="h-12 shrink-0 flex items-center px-2" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <IconBtn icon={has ? 'close' : 'plus'} label={has ? 'New photo' : 'Open photo'} onClick={() => fileIn.current.click()} />
        <div className="flex-1 flex justify-center gap-1">
          {has && <><IconBtn icon="undo" label="Undo" disabled={!canUndo[0]} onClick={undoAct} /><IconBtn icon="redo" label="Redo" disabled={!canUndo[1]} onClick={redoAct} /></>}
        </div>
        {busy ? <span className="rec text-[13px] text-[#ff453a] px-3">● Exporting</span>
          : <button aria-label="Save" disabled={!has} onClick={() => setSheet(true)} className="press h-8 px-4 rounded-full bg-white text-black text-[13px] font-semibold flex items-center gap-1.5 disabled:opacity-30"><Icon name="download" size={16} />Save</button>}
      </header>

      {/* photo */}
      <main ref={mainEl} className="flex-1 min-h-0 relative overflow-hidden">
        {!has && <button onClick={() => fileIn.current.click()} className="press absolute inset-0 m-auto w-56 h-56 rounded-3xl bg-[#111] flex flex-col items-center justify-center gap-3 fade-in">
          <span className="w-14 h-14 rounded-full bg-white text-black grid place-items-center"><Icon name="plus" size={26} /></span>
          <span className="text-[15px] font-medium">Open a photo or video</span>
          <span className="text-[12px] text-[#8e8e93]">Everything stays on your device</span>
        </button>}
        <canvas ref={cv} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={e => e.pointerType === 'mouse' && !drag.current && hideRing()}
          className="absolute inset-0 m-auto"
          style={{ touchAction: 'none', cursor: tool ? 'none' : view.z > 1 ? 'grab' : 'default', visibility: has ? 'visible' : 'hidden', transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, willChange: 'transform' }} />
        <div ref={ringEl} data-testid="brush-ring" className="pointer-events-none absolute rounded-full border-[1.5px] border-white shadow-[0_0_0_1px_rgba(0,0,0,.35)]" style={{ display: 'none' }} />
        {toast && <div role="status" className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-[#1c1c1e]/95 text-[12px] max-w-[90%] text-center fade-in">{toast}</div>}
        {has && view.z > 1 && <button onClick={() => applyView({ z: 1, x: 0, y: 0 })} className="press absolute top-3 right-3 px-3 py-1.5 rounded-full text-[12px] bg-[#1c1c1e]/95 fade-in">{view.z.toFixed(1)}× · Fit</button>}
        {has && <button aria-label="Hold to compare" onContextMenu={e => e.preventDefault()}
          onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerLeave={() => setCompare(false)} onPointerCancel={() => setCompare(false)}
          className={`press absolute bottom-3 right-3 w-10 h-10 rounded-full grid place-items-center ${compare ? 'bg-white text-black' : 'bg-[#1c1c1e]/90'}`} style={{ touchAction: 'none' }}><Icon name="compare" size={20} /></button>}
        {restoring && <div className="absolute inset-0 grid place-items-center bg-black/60 text-[13px] fade-in">Restoring…</div>}
      </main>

      {/* video transport */}
      {has && mode === 'video' && <div className="shrink-0 flex items-center gap-3 px-4 h-11">
        <button aria-label="Play/Pause" onClick={togglePlay} className="press w-8 h-8 grid place-items-center"><Icon name={playing ? 'pause' : 'play'} size={18} /></button>
        <input aria-label="Seek" type="range" className="hs flex-1" min={trim[0]} max={trim[1]} step=".01" value={Math.min(Math.max(vt, trim[0]), trim[1])}
          style={{ '--a': '0%', '--b': `${(Math.min(Math.max(vt, trim[0]), trim[1]) - trim[0]) / Math.max(.01, trim[1] - trim[0]) * 100}%` }}
          onChange={e => { vid.current.currentTime = +e.target.value; setVt(+e.target.value) }} />
        <span className="text-[11px] text-[#8e8e93] tabular-nums">{fmt(vt)} / {fmt(vd)}</span>
      </div>}

      {/* bottom drawer */}
      <footer className="shrink-0 bg-black" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {has && !cat && <nav aria-label="Tools" className="flex overflow-x-auto no-scrollbar px-2 py-3 gap-1 justify-start sm:justify-center fade-in">
          {cats.map(([k, l, ic]) => <button key={k} aria-label={l} onClick={() => openCat(k)} className="press shrink-0 w-[68px] flex flex-col items-center gap-1.5 text-[#d1d1d6]">
            <Icon name={ic} size={24} /><span className="text-[11px]">{l}</span></button>)}
        </nav>}
        {has && cat && <div key={cat} className="sheet-in max-w-2xl mx-auto">
          {(cat === 'reshape' || cat === 'body' || cat === 'face') && <div className="flex justify-end px-4 pt-1">
            <button role="switch" aria-checked={protectOn} aria-label="Protect background" disabled={!segOK || mode !== 'photo'} onClick={() => edit(q => ({ ...q, protect: !q.protect }))}
              className="press flex items-center gap-2 text-[12px] text-[#d1d1d6] disabled:opacity-35">
              <Icon name="shield" size={16} />{mode !== 'photo' ? 'Protect background (photos)' : !segOK ? 'Protect background…' : 'Protect background'}
              <span className={`w-8 h-[18px] rounded-full p-0.5 transition-colors ${protectOn ? 'bg-white' : 'bg-[#3a3a3c]'}`}><span className={`block w-3.5 h-3.5 rounded-full transition-transform ${protectOn ? 'translate-x-3.5 bg-black' : 'bg-white'}`} /></span>
            </button>
          </div>}
          {cat === 'ai' ? <div className="px-4 pt-3">
            <div data-testid="ai-log" data-count={aiN} className="max-h-36 overflow-y-auto no-scrollbar flex flex-col gap-2 mb-2" aria-live="polite">
              {!aiLog.length && <div className="text-[12px] text-[#8e8e93]">Tell me what to change. I use the editor's tools, so I can reshape your body and face, retouch skin, remove hair, and change colour, background and crop.</div>}
              {aiLog.map((m, i) => <div key={i} className="fade-in"><div className="ml-auto w-fit max-w-[85%] px-3 py-1.5 rounded-2xl rounded-br-md bg-white text-black text-[13px]">{m.q}</div>
                {m.pending ? <div data-testid="ai-thinking" className="mt-1 w-fit px-3 py-1.5 rounded-2xl rounded-bl-md bg-[#1c1c1e] text-[13px] text-[#8e8e93] flex items-center gap-2">{m.a}<span className="dots"><i /><i /><i /></span></div>
                  : <div data-testid="ai-reply" className="mt-1 w-fit max-w-[90%] px-3 py-1.5 rounded-2xl rounded-bl-md bg-[#1c1c1e] text-[13px]">{m.a}</div>}</div>)}
            </div>
            <div className="flex gap-2 overflow-x-auto no-scrollbar pb-2">
              {aiAsk ? aiAsk.options.map(([label, say]) => <button key={label} disabled={aiBusy} onClick={() => submitAI(say, { label })} className="press shrink-0 px-3 h-8 rounded-full bg-white text-black text-[12px] font-medium disabled:opacity-40">{label}</button>)
                : aiFollow ? aiFollow.map(([label, say, o]) => <button key={label} disabled={aiBusy} onClick={() => submitAI(say || '', o || { label })} className="press shrink-0 px-3 h-8 rounded-full bg-[#2c2c2e] text-[12px] text-white disabled:opacity-40">{label}</button>)
                : AI_SUGGEST.map(x => <button key={x} disabled={aiBusy} onClick={() => submitAI(x)} className="press shrink-0 px-3 h-8 rounded-full bg-[#1c1c1e] text-[12px] text-[#d1d1d6] disabled:opacity-40">{x}</button>)}
            </div>
            <form className="flex items-center gap-2 pb-2" onSubmit={e => { e.preventDefault(); submitAI(aiText) }}>
              <input ref={aiIn} aria-label="Ask AI" value={aiText} onChange={e => setAiText(e.target.value)} placeholder={aiAsk ? "Or type your answer…" : "e.g. bigger arms and remove my beard"} enterKeyHint="send"
                className="flex-1 h-10 px-4 rounded-full bg-[#1c1c1e] text-[14px] outline-none placeholder:text-[#636366]" style={{ userSelect: 'text', WebkitUserSelect: 'text' }} />
              <button aria-label="Send" disabled={!aiText.trim() || aiBusy} className="press w-10 h-10 rounded-full bg-white text-black grid place-items-center disabled:opacity-30"><Icon name="send" size={18} /></button>
            </form>
          </div> : <>
          <div className="px-5 pt-2 min-h-[52px]">{controls()}</div>
          <div className="flex overflow-x-auto no-scrollbar gap-1 px-3 pt-1 pb-2">{items()}</div></>}
          {cat === 'reshape' && liqMode && <div className="flex justify-center pb-1"><button onClick={resetLiq} className="press text-[12px] text-[#8e8e93] px-3 py-1">Reset liquify</button></div>}
          <div className="flex items-center h-12 px-2 border-t border-[#1c1c1e]">
            <IconBtn icon="close" label="Cancel" onClick={() => closeCat(false)} />
            <span className="flex-1 text-center text-[14px] font-medium">{catTitle}</span>
            <IconBtn icon="check" label="Apply" onClick={() => closeCat(true)} />
          </div>
        </div>}
      </footer>

      {/* save sheet */}
      {sheet && <div className="fixed inset-0 z-20 bg-black/50 fade-in" onClick={() => setSheet(false)}>
        <div className="absolute bottom-0 inset-x-0 bg-[#1c1c1e] rounded-t-2xl p-2 sheet-in max-w-lg mx-auto" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 8px)' }} onClick={e => e.stopPropagation()}>
          <div className="w-9 h-1 rounded-full bg-[#48484a] mx-auto mb-2" />
          {mode === 'photo' && <>
            <SheetBtn onClick={() => save('image/jpeg')} title="Save photo" sub="JPEG · best for sharing" />
            <SheetBtn onClick={() => save('image/png')} title="Save as PNG" sub="Highest quality · bigger file" />
            {p.mot > 0 && <SheetBtn onClick={exportClip} title="Export motion clip" sub={`${dur}s video with the ${MOTIONS.find(m => m[2] === p.mot)[1]} effect`} />}
          </>}
          {mode === 'video' && <SheetBtn onClick={exportClip} title="Export video" sub="Plays through once while recording" />}
          <SheetBtn onClick={() => setSheet(false)} title="Cancel" />
        </div>
      </div>}
    </div>
  )
}
const Hint = ({ children }) => <div className="h-11 flex items-center text-[12px] text-[#8e8e93]">{children}</div>
const SheetBtn = ({ title, sub, onClick }) => (
  <button onClick={onClick} className="press w-full text-left px-4 py-3 rounded-xl hover:bg-white/5">
    <div className="text-[15px]">{title}</div>{sub && <div className="text-[12px] text-[#8e8e93]">{sub}</div>}
  </button>
)
