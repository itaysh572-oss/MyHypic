import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRenderer, zeroField, cropSnap, pasteSnap, dispPx } from './gl'
import { loadLandmarker, loadSegmenter, loadPose, mainPose, segMasks, buildMask, buildAux, byFaceSize, small } from './face'
import { buildField, FACE_DEFAULT, BODY_DEFAULT } from './warp'
import { interpret } from './ai'
import { COLOR_DEFAULT, PORTRAIT_DEFAULT } from './presets'
import { LOOKS, LOOK_CATS, COLOR_KEYS, applyLooks } from './studio'
import { CURVE0, curveLUT, curvesOn, HSL_BANDS, HSL0, hslUniform, SPLIT0, splitUniform, describe, mixParams, analyze, AI_RECIPES, recipe } from './tone'
import { putDraft, getDraft, clearDraft, loadPresets, savePresets } from './store'
import { HSlider, Tile, IconBtn, Hint, Note, Seg, Chip, CurveEditor, AngleWheel } from './ui'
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
const ADJUST = [['exposure', 'Exposure', 'sun'], ['contrast', 'Contrast', 'contrast'], ['highlights', 'Highlights', 'highlights'], ['shadows', 'Shadows', 'shadows'], ['whites', 'Whites', 'highlights'], ['blacks', 'Blacks', 'shadows'],
  ['warmth', 'Temperature', 'temp'], ['tint', 'Tint', 'tint'], ['vibrance', 'Vibrance', 'vibrance'], ['saturation', 'Saturation', 'drop'], ['dehaze', 'Dehaze', 'fade'], ['sharpen', 'Sharpness', 'sharpen'], ['fade', 'Fade', 'fade'], ['vignette', 'Vignette', 'vignette'], ['grain', 'Film grain', 'grain']]
const UNIPOLAR = new Set(['fade', 'sharpen', 'vignette', 'grain', 'smooth', 'smoothBody', 'shine', 'underEye', 'teeth', 'eyesBright', 'hairRemove', 'bgBlur', 'bgBW', 'bgDim', 'vasc', 'veinTone', 'definition', 'texProt', 'relight', 'rim'])
const RETOUCH = [['auto', 'Auto', 'auto'], ['smooth', 'Smooth face', 'smooth'], ['smoothBody', 'Smooth body', 'body'], ['shine', 'Shine', 'shine'], ['underEye', 'Under-eye', 'undereye'], ['hairRemove', 'Hair remover', 'razor'], ['heal', 'Blemish', 'heal'], ['teeth', 'Teeth', 'teeth'], ['eyesBright', 'Bright eyes', 'eyes']]
const RETOUCH_HINT = { smooth: 'Smooths the skin on every face — not the body', smoothBody: 'Smooths arms, chest, back and legs — not the face', shine: 'Tones down oily shine on the face', underEye: 'Lifts dark circles under the eyes', hairRemove: 'Removes body hair and stubble on skin. Full beards get lighter, not erased.' }
const LIQUIFY = [['push', 'Push', 'push'], ['bloat', 'Grow', 'bloat'], ['pucker', 'Shrink', 'pucker'], ['twirl', 'Twirl', 'twirl'], ['restore', 'Restore', 'restore']]
const FREEZE = [['protect', 'Protect', 'freeze'], ['unprotect', 'Unprotect', 'unfreeze']]
const BODY = [['muscle', 'Muscle', 'muscle'], ['arms', 'Arms', 'muscle'], ['armLen', 'Long arms', 'armlen'], ['shoulders', 'Shoulders', 'shoulders'], ['taper', 'V-taper', 'taper'], ['chest', 'Chest', 'chest'], ['waist', 'Waist', 'waist'], ['hips', 'Hips', 'hips'],
  ['height', 'Height', 'height'], ['torso', 'Torso', 'torso'], ['legs', 'Long legs', 'legs'], ['slim', 'Slim', 'slim'], ['head', 'Head', 'head']]
const BODY_HINT = { muscle: 'Bigger arms, shoulders and chest together', arms: 'Thicker arms along the bone', armLen: 'Stretch both arms', shoulders: 'Wider shoulders', taper: 'Wider shoulders + slimmer waist (V-shape)', chest: 'Bigger chest', waist: 'Right = slimmer waist (arms at your side stay put)', hips: 'Right = slimmer hips',
  height: 'Taller: stretches neck-to-ankles, head and feet keep their size', torso: 'Longer torso: stretches between hips and shoulders', legs: 'Longer legs: stretches below the hips', slim: 'Slimmer arms, waist, hips and thighs', head: 'Head-to-body ratio' }
const VASC = [['vasc', 'Vascularity', 'vein'], ['veinTone', 'Vein depth', 'vein'], ['definition', 'Definition', 'muscle'], ['texProt', 'Texture', 'grain'], ['vbrush', 'Paint', 'brush'], ['verase', 'Erase', 'eraser']]
const VASC_HINT = { vasc: 'Deepens veins on arms, shoulders and legs', veinTone: 'Darker, cooler vein shadows — skin keeps its warmth', definition: 'Brings out muscle shape without over-sharpening', texProt: 'Keeps pores, hair and grain from getting gritty' }
const LIGHT = [['relight', 'Key light', 'light'], ['rim', 'Rim light', 'sun'], ['lightAng', 'Direction', 'rotate']]
const COLOR = [['hsl', 'HSL', 'hsl'], ['curves', 'Curves', 'curve'], ['split', 'Split tone', 'color']]
const BG = [['bgBlur', 'Blur', 'bg'], ['bgBW', 'B&W', 'contrast'], ['bgDim', 'Darken', 'shadows']]
const AI_SUGGEST = ['Make my arms bigger', 'More veins and definition', 'Wider shoulders and slimmer waist', 'Remove body hair', 'Smooth my skin', 'Remove dark circles', 'Dramatic gym lighting', 'Make me taller']
const FACE = [['slim', 'Slim face', 'slim'], ['jaw', 'V-line', 'slim'], ['chin', 'Chin', 'smile'], ['forehead', 'Forehead', 'head'], ['eyes', 'Eyes', 'eyes'], ['eyeDist', 'Eye distance', 'eyes'], ['nose', 'Nose', 'nose'], ['noseLen', 'Nose length', 'nose'], ['lips', 'Lips', 'lips'], ['mouth', 'Mouth', 'lips'], ['smile', 'Smile', 'smile']]
const FACE_HINT = { slim: 'Right = slimmer cheeks and jaw', jaw: 'Right = narrower lower jaw (V-line)', chin: 'Right = longer chin', forehead: 'Right = taller forehead', eyes: 'Right = bigger eyes', eyeDist: 'Right = eyes further apart', nose: 'Right = slimmer nose', noseLen: 'Right = longer nose', lips: 'Right = fuller lips', mouth: 'Right = wider mouth', smile: 'Right = lift the corners of the mouth' }
const CATS = [['body', 'Body', 'body'], ['reshape', 'Reshape', 'reshape'], ['face', 'Face', 'slim'], ['retouch', 'Retouch', 'retouch'], ['vasc', 'Vascularity', 'vein'], ['light', 'Relight', 'light'], ['adjust', 'Adjust', 'adjust'], ['color', 'Color', 'color'], ['filters', 'Filters', 'filters'], ['background', 'Background', 'bg'], ['hair', 'Hair', 'hair'], ['crop', 'Crop', 'crop'], ['motion', 'Motion', 'motion'], ['video', 'Video', 'video']]
const DEFAULT_ITEM = { ai: null, body: 'muscle', face: 'slim', filters: null, adjust: 'exposure', retouch: 'smooth', reshape: 'push', background: 'bgBlur', hair: null, crop: 'original', motion: 'none', video: 'trimStart', vasc: 'vasc', light: 'relight', color: 'hsl' }
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
const fmt = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const fmtS = v => v.toFixed(1) + 's'
const ZERO = Object.fromEntries(COLOR_KEYS.map(k => [k, 0]))
const PARAMS0 = { adj: { ...COLOR_DEFAULT, ...PORTRAIT_DEFAULT }, shape: FACE_DEFAULT, body: BODY_DEFAULT, ratio: 'original', rot: 0, rot90: 0, flip: false, hairHex: '#7b4dff', hairAmt: 0, look: null, lookAmt: 1, mot: 0, motAmt: 1, protect: true,
  lightAng: 90, hsl: HSL0, curves: CURVE0, split: SPLIT0, vascMode: 'auto' }
const RESET = {
  body: q => ({ ...q, body: BODY_DEFAULT }), face: q => ({ ...q, shape: FACE_DEFAULT }),
  retouch: q => ({ ...q, adj: { ...q.adj, smooth: 0, smoothBody: 0, shine: 0, underEye: 0, teeth: 0, eyesBright: 0, hairRemove: 0 } }),
  vasc: q => ({ ...q, adj: { ...q.adj, vasc: 0, veinTone: PORTRAIT_DEFAULT.veinTone, definition: 0, texProt: PORTRAIT_DEFAULT.texProt }, vascMode: 'auto' }),
  light: q => ({ ...q, adj: { ...q.adj, relight: 0, rim: 0 }, lightAng: 90 }),
  adjust: q => ({ ...q, adj: { ...q.adj, ...COLOR_DEFAULT } }), color: q => ({ ...q, hsl: HSL0, curves: CURVE0, split: SPLIT0 }),
  filters: q => ({ ...q, look: null, lookAmt: 1 }), background: q => ({ ...q, adj: { ...q.adj, bgBlur: 0, bgBW: 0, bgDim: 0 } }),
  hair: q => ({ ...q, hairAmt: 0 }), crop: q => ({ ...q, ratio: 'original', rot: 0, rot90: 0, flip: false }), motion: q => ({ ...q, mot: 0, motAmt: 1 }),
}
const SHORTCUTS = [['Ctrl/⌘ + Z', 'Undo'], ['Ctrl/⌘ + Shift + Z', 'Redo'], ['\\', 'Show original on / off'], ['0', 'Fit to screen'], ['Space + drag', 'Pan when zoomed'], ['Scroll / pinch', 'Zoom toward the pointer'], ['Double-click photo', 'Fit to screen'], ['Double-click slider', 'Reset that slider'], ['Ctrl/⌘ + V', 'Paste a photo'], ['?', 'This list']]

export default function App() {
  // ---------- refs ----------
  const cv = useRef(), rend = useRef(), base = useRef(), lm = useRef(), drag = useRef(false), fileIn = useRef()
  const vid = useRef(null), vsrc = useRef(null), vlmk = useRef(null), lmkP = useRef(), segP = useRef(), dirty = useRef(true), exp = useRef(null), t0 = useRef(0), n = useRef(0), trk = useRef(null), fr = useRef(0), mainEl = useRef(), last = useRef(), st = useRef({})
  const ringEl = useRef(), hist = useRef([]), redo = useRef([]), cur = useRef(null), tick = useRef(0), ptrs = useRef(new Map()), gest = useRef(null), viewRef = useRef({ z: 1, x: 0, y: 0 }), maskC = useRef(null), segC = useRef(null), field = useRef(null), ringT = useRef(0)
  const poseRef = useRef(null), poseL = useRef(null), poseFor = useRef(-1), frzC = useRef(null), vmC = useRef(null), auxC = useRef(null), imgVer = useRef(0), preKey = useRef(''), bandKey = useRef(''), lutKey = useRef(''), fieldKey = useRef(''), noiseLv = useRef(0), facesRef = useRef([]), faceVer = useRef(0), stats = useRef(null), boxSize = useRef([0, 0]), aiLast = useRef([]), aiIn = useRef()
  const vmaskC = useRef(null), healC = useRef(null), seq = useRef(0), session = useRef(null), committed = useRef(PARAMS0), pRef = useRef(PARAMS0), pendingCommit = useRef(false), pendingLabel = useRef(null), loadId = useRef(0)
  const fit = useRef({ dispW: 1, cw: 1 }), space = useRef(false), aiPass = useRef(null), srcFile = useRef(null), healed = useRef(false), saveT = useRef(0), lastCat = useRef('adjust'), estT = useRef(0)
  // ---------- state ----------
  const [p, setP] = useState(PARAMS0)
  const [cat, setCat] = useState(null), [item, setItem] = useState(null), [mode, setMode] = useState('photo'), [aiMode, setAiMode] = useState(false)
  const [compare, setCompare] = useState(false), [split, setSplit] = useState(false), [splitX, setSplitX] = useState(.5), [view, setView] = useState({ z: 1, x: 0, y: 0 }), [canUndo, setCanUndo] = useState([false, false])
  const [brush, setBrush] = useState(20), [lsize, setLsize] = useState(60), [lstr, setLstr] = useState(.8), [vb, setVb] = useState({ size: 50, feather: .6, str: .7 })
  const [segOK, setSegOK] = useState(false), [faceOK, setFaceOK] = useState(false), [thumbs, setThumbs] = useState({}), [poseOK, setPoseOK] = useState(null), [aiLog, setAiLog] = useState([]), [aiText, setAiText] = useState(''), [aiBusy, setAiBusy] = useState(false), [aiN, setAiN] = useState(0), [aiAsk, setAiAsk] = useState(null), [aiFollow, setAiFollow] = useState(null)
  const [aiRun, setAiRun] = useState(null), [aiAmt, setAiAmt] = useState(1), [aiPeek, setAiPeek] = useState(false), [aiPassOn, setAiPassOn] = useState(null)
  const [animate, setAnimate] = useState(false), [dur, setDur] = useState(3)
  const [trim, setTrim] = useState([0, 1]), [speed, setSpeed] = useState(1), [muted, setMuted] = useState(false), [vt, setVt] = useState(0), [vd, setVd] = useState(0), [playing, setPlaying] = useState(false)
  const [toast, setToast] = useState(''), [has, setHas] = useState(false), [busy, setBusy] = useState(false), [sheet, setSheet] = useState(false), [restoring, setRestoring] = useState(false)
  const [wide, setWide] = useState(() => typeof matchMedia !== 'undefined' && matchMedia('(min-width: 1100px)').matches), [collapsed, setCollapsed] = useState(false)
  const [keysOpen, setKeysOpen] = useState(false), [confirmAll, setConfirmAll] = useState(false), [draft, setDraft] = useState(null), [guide, setGuide] = useState(false)
  const [hslBand, setHslBand] = useState(0), [curveCh, setCurveCh] = useState('m'), [lookCat, setLookCat] = useState('All'), [myPresets, setMyPresets] = useState(loadPresets), [naming, setNaming] = useState(null)
  const [ex, setEx] = useState({ fmt: 'image/jpeg', q: .92, size: 'orig', name: 'MyHypic-edit' }), [est, setEst] = useState(null), [undoLbl, setUndoLbl] = useState(['', ''])
  pRef.current = p

  // ---------- what is shown: params (+ AI peek), preset stack, colour uniforms ----------
  const shown = aiPeek && aiPass.current ? aiPass.current.before : p
  const userLook = shown.look?.startsWith('u:') ? myPresets.find(x => 'u:' + x.id === shown.look) : null
  const colorIn = Object.fromEntries(COLOR_KEYS.map(k => [k, shown.adj[k] ?? 0]))
  const colorOut = userLook ? Object.fromEntries(COLOR_KEYS.map(k => [k, clampN(colorIn[k] + (userLook.adj?.[k] || 0) * shown.lookAmt, UNIPOLAR.has(k) ? 0 : -1, 1)])) : applyLooks(colorIn, shown.look ? [{ id: shown.look, weight: 1 }] : [], shown.lookAmt)
  const eff = { ...shown.adj, ...colorOut }
  const hslEff = userLook?.hsl ? { h: shown.hsl.h.map((v, i) => v + userLook.hsl.h[i] * shown.lookAmt), s: shown.hsl.s.map((v, i) => v + userLook.hsl.s[i] * shown.lookAmt), l: shown.hsl.l.map((v, i) => v + userLook.hsl.l[i] * shown.lookAmt) } : shown.hsl
  const splitEff = userLook?.split && !shown.split.hs && !shown.split.ss ? splitUniform(userLook.split, shown.lookAmt) : splitUniform(shown.split)
  const curvesEff = curvesOn(shown.curves) ? [shown.curves, 1] : userLook?.curves && curvesOn(userLook.curves) ? [userLook.curves, shown.lookAmt] : [null, 0]
  const protectOn = shown.protect && segOK && mode === 'photo'
  const vmTool = cat === 'vasc' && (item === 'vbrush' || item === 'verase')
  st.current = { cat, adj: eff, body: shown.body, showFreeze: cat === 'reshape' && (item === 'protect' || item === 'unprotect'), showVm: vmTool, shape: shown.shape, ratio: shown.ratio, rot: shown.rot + 90 * shown.rot90, rot90: shown.rot90, flip: shown.flip,
    compare, splitX: split && has ? splitX : -1, hair: { col: rgb(shown.hairHex), amt: segOK ? shown.hairAmt : 0 }, mot: shown.mot, motAmt: shown.motAmt, animate, trim, mode, has, dur, protect: protectOn,
    lightAng: shown.lightAng, hsl: hslUniform(hslEff), split: splitEff, curves: curvesEff, vmask: shown.vascMode === 'brush' }
  useEffect(() => { dirty.current = true }, [p, compare, split, splitX, has, mode, segOK, faceOK, poseOK, cat, item, view, aiPeek, myPresets])
  useEffect(() => { if (vid.current) { vid.current.playbackRate = speed; vid.current.muted = muted } }, [speed, muted])
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(''), 2600); return () => clearTimeout(t) }, [toast])
  useLayoutEffect(() => { if (pendingCommit.current) { pendingCommit.current = false; commit(pendingLabel.current); pendingLabel.current = null } })
  useEffect(() => { // desktop / phone layout follows the window width
    const mq = matchMedia('(min-width: 1100px)'), on = () => setWide(mq.matches); mq.addEventListener?.('change', on); return () => mq.removeEventListener?.('change', on)
  }, [])
  useEffect(() => { // on desktop the inspector is always open
    if (!wide || !has) return
    if (!cat) { session.current = null; setCat(aiMode ? 'ai' : lastCat.current); setItem(DEFAULT_ITEM[aiMode ? 'ai' : lastCat.current]) }
  }, [wide, has, cat, aiMode])
  useEffect(() => { getDraft().then(d => d && d.file && setDraft(d)) }, [])

  // ---------- setup: renderer, render loop, keyboard, paste, context loss ----------
  useEffect(() => {
    vid.current = document.createElement('video'); vid.current.playsInline = true; vid.current.setAttribute('playsinline', '')
    try { rend.current = createRenderer(cv.current) } catch (e) { setToast('This device could not start the graphics engine: ' + e.message); return }
    const c = cv.current
    const onLost = e => { e.preventDefault(); setRestoring(true) }
    const onRestored = () => { // phones can drop the GPU under memory pressure: rebuild everything instead of crashing
      rend.current = createRenderer(c)
      if (st.current.has) {
        rend.current.setImage(st.current.mode === 'video' ? (vsrc.current || vid.current) : base.current); if (st.current.mode !== 'video') rend.current.setOriginal(base.current); rend.current.liqInit()
        if (field.current) rend.current.liqRestore(field.current)
        rend.current.setMask(maskC.current); rend.current.setHair(segC.current); rend.current.setNoise(noiseLv.current); if (frzC.current) rend.current.setFreeze(frzC.current)
        if (vmC.current) rend.current.setVmask(vmC.current); if (auxC.current) rend.current.setAux(auxC.current)
      }
      preKey.current = ''; bandKey.current = ''; lutKey.current = ''; fieldKey.current = ''; setRestoring(false); dirty.current = true
    }
    c.addEventListener('webglcontextlost', onLost); c.addEventListener('webglcontextrestored', onRestored)
    const onWheel = e => {
      if (!st.current.has) return
      e.preventDefault(); const v = viewRef.current, z = clampN(v.z * Math.exp(-e.deltaY * .0015), 1, zMax())
      zoomAbout(e.clientX, e.clientY, v, z)
    }
    mainEl.current.addEventListener('wheel', onWheel, { passive: false })
    const ro = new ResizeObserver(([e]) => { boxSize.current = [e.contentRect.width, e.contentRect.height]; dirty.current = true })
    ro.observe(mainEl.current); { const r = mainEl.current.getBoundingClientRect(); boxSize.current = [r.width, r.height] }
    lmkP.current = loadLandmarker().catch(() => null)
    const typing = e => /INPUT|TEXTAREA|SELECT/.test(e.target.tagName) && e.target.type !== 'range'
    const kd = e => {
      if (typing(e)) return
      if (e.code === 'Space') { e.preventDefault(); space.current = true }
      if ((e.metaKey || e.ctrlKey) && e.code === 'KeyZ') { e.preventDefault(); e.shiftKey ? redoAct() : undoAct() }
      else if (e.key === '\\' && !e.repeat) setCompare(c => !c)
      else if (e.key === '0' && !e.metaKey && !e.ctrlKey) applyView({ z: 1, x: 0, y: 0 })
      else if (e.key === '?') setKeysOpen(o => !o)
      else if (e.key === 'Escape') { setKeysOpen(false); setSheet(false); setConfirmAll(false) }
    }
    const ku = e => { if (e.code === 'Space') { if (!typing(e)) e.preventDefault(); space.current = false } }
    const paste = e => { const f = [...(e.clipboardData?.items || [])].find(i => i.type.startsWith('image/'))?.getAsFile(); if (f) { e.preventDefault(); load(f) } }
    addEventListener('keydown', kd); addEventListener('keyup', ku); addEventListener('paste', paste)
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
    return () => { cancelAnimationFrame(raf); removeEventListener('keydown', kd); removeEventListener('keyup', ku); removeEventListener('paste', paste); ro.disconnect(); c.removeEventListener('webglcontextlost', onLost); c.removeEventListener('webglcontextrestored', onRestored) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  function faceVideo(v, S) {
    const need = Object.values(S.shape).some(x => x) || S.adj.smooth || S.adj.teeth || S.adj.eyesBright
    if (!need || !vlmk.current) { lm.current = null; return }
    try {
      const f = vlmk.current.detectForVideo(small(v, 512), performance.now()).faceLandmarks[0]
      if (f) { lm.current = f; facesRef.current = [f]; faceVer.current++; vmaskC.current = buildMask(f, v.videoWidth, v.videoHeight, vmaskC.current || undefined); setMaskC(vmaskC.current) }
    } catch { /* skip this frame */ }
  }
  // one frame: refresh the prepass layers if needed, build the warps, draw at screen resolution (or full size for export)
  function drawFrame(scale, t = 0) {
    const S = st.current, R = rend.current, [w, h] = srcWH()
    if (S.adj.smooth > 0 || S.adj.smoothBody > 0 || S.adj.hairRemove > 0 || S.adj.shine > 0) {
      const key = `${imgVer.current}|${S.adj.hairRemove > 0}|${S.mode === 'video' ? n.current : 0}`
      if (key !== preKey.current) {
        const fw = lm.current ? Math.abs(lm.current[454].x - lm.current[234].x) * w : w * .2
        R.prepass({ hair: S.adj.hairRemove > 0, hairPx: Math.max(2, w * .0017), smoothPx: Math.max(4, fw * .055) })
        preKey.current = key
      }
    }
    if (S.adj.vasc > 0 || S.adj.definition > 0 || S.adj.relight > 0 || S.adj.rim > 0) {
      const key = `${imgVer.current}|${S.mode === 'video' ? n.current >> 1 : 0}`
      if (key !== bandKey.current) { R.bandPass(); bandKey.current = key }
    }
    const lk = S.curves[0] ? JSON.stringify(S.curves) : ''
    if (lk !== lutKey.current) { R.setLut(S.curves[0] ? curveLUT(S.curves[0], S.curves[1]) : null); lutKey.current = lk }
    const fk = `${JSON.stringify(S.shape)}|${JSON.stringify(S.body)}|${imgVer.current}|${faceVer.current}|${poseFor.current}|${!!segC.current}|${w}x${h}`
    if (fk !== fieldKey.current) {
      fieldKey.current = fk
      R.setShape(buildField({ aspect: w / h, faces: facesRef.current, shape: S.shape, pose: poseRef.current, body: S.body, mask: segC.current?.person }))
    }
    const aspect = S.ratio === 'original' ? (S.rot90 % 2 ? h / w : 0) : RATIOS[S.ratio], [cw, ch] = R.cropOf(aspect, S.rot)
    const [bw, bh] = boxSize.current, k = Math.min((bw - 24) / cw, (bh - 24) / ch, 1e9)
    const dispW = Math.max(1, cw * k), dispH = Math.max(1, ch * k), z = viewRef.current.z
    fit.current = { dispW, cw }
    const zq = z <= 1.01 ? 1 : Math.min(4, 2 ** Math.ceil(Math.log2(z))), dpr = Math.min(2, window.devicePixelRatio || 1)
    const sc = scale ?? Math.min(1, dispW * dpr * zq / cw)
    const c = cv.current
    if (c.style.width !== dispW + 'px') { c.style.width = dispW + 'px'; c.style.height = dispH + 'px' }
    R.draw({ adj: S.adj, aspect, rot: S.rot, flip: S.flip, compare: S.compare, splitX: scale ? -1 : S.splitX, hair: S.hair, protect: S.protect, showFreeze: S.showFreeze && !scale, showVm: S.showVm && !scale, scale: sc, mot: { id: S.mot, amt: S.motAmt, t },
      lightAng: S.lightAng, hsl: S.hsl, split: S.split, vmask: S.vmask })
  }
  const srcWH = () => st.current.mode === 'video'
    ? (vsrc.current ? [vsrc.current.width, vsrc.current.height] : [vid.current.videoWidth, vid.current.videoHeight])
    : [base.current.width, base.current.height]
  const zMax = () => Math.max(8, 4 * fit.current.cw / Math.max(1, fit.current.dispW))

  // ---------- loading ----------
  async function load(f, restore) {
    if (!f) return
    try {
      if (f.type?.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(f.name || '')) return await loadVideo(f)
      await loadPhoto(f, restore)
    } catch (e) { setToast('Could not open this file: ' + (e.message || e)) }
  }
  async function loadPhoto(f, restore) {
    const id = ++loadId.current
    vid.current.pause(); setPlaying(false); setAnimate(false); setDraft(null)
    const url = URL.createObjectURL(f), im = new Image(); im.src = url // browsers apply the photo's EXIF rotation when decoding
    try { await im.decode() } finally { URL.revokeObjectURL(url) }
    const k = Math.min(1, Math.min(MAX_SIDE, rend.current.maxTex || 4096) / Math.max(im.naturalWidth, im.naturalHeight))
    const b = document.createElement('canvas'); b.width = Math.round(im.naturalWidth * k); b.height = Math.round(im.naturalHeight * k)
    b.getContext('2d', { willReadFrequently: true }).drawImage(im, 0, 0, b.width, b.height); im.src = ''
    if (base.current && base.current !== b) { base.current.width = base.current.height = 0 }
    base.current = b; srcFile.current = f; healed.current = false; lm.current = null; facesRef.current = []; vsrc.current = null; poseRef.current = null; poseFor.current = -1; setPoseOK(null)
    frzC.current = null; rend.current.setFreeze(null); vmC.current = null; rend.current.setVmask(null); auxC.current = null; rend.current.setAux(null)
    imgVer.current++; setSegOK(false); setFaceOK(false); setThumbs({}); setAiLog([]); setAiAsk(null); setAiFollow(null); aiLast.current = []; aiPass.current = null; setAiPassOn(null)
    { const sm = small(b, 160); stats.current = analyze(sm.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sm.width, sm.height).data) }
    noiseLv.current = estimateNoise(b); rend.current.setNoise(noiseLv.current)
    rend.current.setImage(b); rend.current.setOriginal(b); freshEdit(); setMaskC(null); setSegC(null); setMode('photo'); setHas(true)
    if (!wide) setCat(aiMode ? 'ai' : null)
    if (restore) await applyDraft(restore, b)
    else saveDraftSoon()
    setToast('Detecting face…')
    await new Promise(r => setTimeout(r, 30))
    const L = await lmkP.current
    if (id !== loadId.current) return
    let faces = []
    try { faces = byFaceSize(L?.detect(small(b)).faceLandmarks) } catch { /* detector failed: face tools stay off */ }
    facesRef.current = faces; faceVer.current++
    if (faces.length) {
      lm.current = faces[0]; maskC.current = buildMask(faces, b.width, b.height, maskC.current || undefined); rend.current.setMask(maskC.current)
      auxC.current = buildAux(faces, b.width, b.height); rend.current.setAux(auxC.current)
      setFaceOK(true); setToast(faces.length > 1 ? `${faces.length} faces found` : '')
    } else setToast(L ? 'No face found — face tools are off' : '')
    makeThumbs(b)
    segP.current ??= loadSegmenter().catch(() => null)
    const sg = await segP.current
    if (sg && id === loadId.current) try { setSegC(segMasks(sg, b)); setSegOK(true) } catch { /* no hair / person mask */ }
    if (id === loadId.current && (st.current.cat === 'body' || Object.values(pRef.current.body).some(v => v))) ensurePose()
    dirty.current = true
  }
  async function loadVideo(f) {
    ++loadId.current; setDraft(null)
    const v = vid.current; v.pause(); v.src = URL.createObjectURL(f); v.muted = muted
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('this video format is not supported')) })
    if (!isFinite(v.duration)) { v.currentTime = 1e101; await new Promise(r => (v.ontimeupdate = r)); v.ontimeupdate = null }
    v.currentTime = 0; lm.current = null; facesRef.current = []; poseRef.current = null; setPoseOK(null); frzC.current = null; rend.current.setFreeze(null); vmC.current = null; rend.current.setVmask(null); auxC.current = null; rend.current.setAux(null)
    imgVer.current++; setSegOK(false); setFaceOK(false); setAiLog([]); aiPass.current = null; setAiPassOn(null)
    const k = Math.min(1, VIDEO_SIDE / Math.max(v.videoWidth, v.videoHeight))
    if (k < 1) { const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); vsrc.current = c } else vsrc.current = null
    if (base.current) { base.current.width = base.current.height = 0 }
    try { const sm = small(vsrc.current || v, 160); stats.current = analyze(sm.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, sm.width, sm.height).data) } catch { /* keep */ }
    rend.current.setImage(vsrc.current || v); rend.current.setOriginal(null); noiseLv.current = .008; rend.current.setNoise(.008); st.current.mode = 'video'; freshEdit(); setMaskC(null); setSegC(null)
    setVd(v.duration); setTrim([0, v.duration]); setVt(0); setMode('video'); setHas(true); setPlaying(false); if (!wide) setCat(aiMode ? 'ai' : null)
    setToast('Video loaded'); makeThumbs(vsrc.current || v)
    vlmk.current ??= await loadLandmarker('VIDEO').catch(() => null)
  }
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
  function estimateNoise(src) {
    const W = Math.min(320, src.width), H = Math.min(320, src.height), x0 = (src.width - W) >> 1, y0 = (src.height - H) >> 1
    const d = src.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, W, H).data, L = new Float32Array(W * H), v = []
    for (let i = 0; i < W * H; i++) L[i] = (d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114) / 255
    for (let y = 1; y < H - 1; y += 2) for (let x = 1; x < W - 1; x += 2) { const i = y * W + x; v.push(Math.abs(L[i] - (L[i - 1] + L[i + 1] + L[i - W] + L[i + W]) / 4)) }
    v.sort((a, b) => a - b)
    return Math.min(.05, Math.max(.003, v[v.length >> 1] * 1.4826 / 1.118))
  }
  const autoVals = () => { const s = stats.current; if (!s) return { vibrance: .12 }; const { exposure, contrast, shadows, highlights } = recipe('balance', PARAMS0, { stats: s }).adj; return { exposure, contrast, shadows, highlights, vibrance: .18, sharpen: .12 } }
  function makeThumbs(src) {
    try {
      const w = src.videoWidth || src.width, h = src.videoHeight || src.height, k = 96 / Math.min(w, h)
      const sm = document.createElement('canvas'); sm.width = Math.round(w * k); sm.height = Math.round(h * k); sm.getContext('2d').drawImage(src, 0, 0, sm.width, sm.height)
      const oc = document.createElement('canvas'), r = createRenderer(oc), out = {}
      r.setImage(sm)
      const thumb = (id, adj, extra = {}) => { r.setLut(extra.curves ? curveLUT(extra.curves) : null); r.draw({ adj, aspect: 1, rot: 0, hsl: extra.hsl ? hslUniform(extra.hsl) : null, split: extra.split ? splitUniform(extra.split) : null }); out[id] = oc.toDataURL('image/jpeg', .8) }
      thumb('none', ZERO)
      for (const l of LOOKS) thumb(l.id, applyLooks(ZERO, [{ id: l.id, weight: 1 }], 1))
      for (const u of loadPresets()) thumb('u:' + u.id, { ...ZERO, ...u.adj }, u)
      r.dispose(); oc.width = oc.height = 0; sm.width = sm.height = 0
      setThumbs(out)
    } catch { /* previews are optional */ }
  }
  const togglePlay = () => { const v = vid.current; if (v.paused) { if (v.currentTime >= trim[1]) v.currentTime = trim[0]; v.play(); setPlaying(true) } else { v.pause(); setPlaying(false) } }
  const setMaskC = c => { maskC.current = c; rend.current.setMask(c) }
  const setSegC = c => { segC.current = c; rend.current.setHair(c) }
  const applyView = v => { viewRef.current = v; setView(v) }
  function freshEdit() {
    rend.current.liqInit(); const [w, h] = rend.current.liqSize(); field.current = zeroField(w, h)
    hist.current = []; redo.current = []; session.current = null; setCanUndo([false, false]); setUndoLbl(['', '']); applyView({ z: 1, x: 0, y: 0 })
    setP(PARAMS0); committed.current = PARAMS0; pRef.current = PARAMS0
  }

  // ---------- autosave (IndexedDB): the original file + every edit, so a refresh never loses work ----------
  const canvasBlob = c => new Promise(r => c ? c.toBlob(r, 'image/png') : r(null))
  function saveDraftSoon() {
    clearTimeout(saveT.current)
    saveT.current = setTimeout(async () => {
      if (st.current.mode !== 'photo' || !srcFile.current || !base.current) return
      const liq = field.current && field.current.b.some((v, i) => (i & 1) ? v !== 0 : v !== 128)
      putDraft({ file: srcFile.current, name: srcFile.current.name || 'photo', t: Date.now(), params: pRef.current, w: base.current.width, h: base.current.height,
        field: liq ? { r: field.current.r, b: field.current.b.slice() } : null, base: healed.current ? await canvasBlob(base.current) : null, frz: await canvasBlob(frzC.current), vm: await canvasBlob(vmC.current) })
    }, 1200)
  }
  async function applyDraft(d, b) {
    const img = async blob => { const u = URL.createObjectURL(blob), i = new Image(); i.src = u; try { await i.decode() } finally { URL.revokeObjectURL(u) } return i }
    try {
      if (d.base && d.w === b.width && d.h === b.height) { const i = await img(d.base); b.getContext('2d').drawImage(i, 0, 0); rend.current.setImage(b); healed.current = true; imgVer.current++ }
      const [fw, fh] = rend.current.liqSize()
      const mask = async (blob, set) => { if (!blob) return; const i = await img(blob), c = document.createElement('canvas'); c.width = fw; c.height = fh; c.getContext('2d', { willReadFrequently: true }).drawImage(i, 0, 0, fw, fh); set(c) }
      await mask(d.frz, c => { frzC.current = c; rend.current.setFreeze(c) })
      await mask(d.vm, c => { vmC.current = c; rend.current.setVmask(c) })
      if (d.field && d.field.r[2] === fw && d.field.r[3] === fh) { rend.current.liqRestore(d.field); field.current = { r: d.field.r, b: d.field.b.slice() } }
      const np = { ...PARAMS0, ...d.params, adj: { ...PARAMS0.adj, ...d.params.adj }, body: { ...BODY_DEFAULT, ...d.params.body }, shape: { ...FACE_DEFAULT, ...d.params.shape } }
      setParams(np); setToast('Restored your last edit'); dirty.current = true
    } catch { setToast('Could not restore the last edit') }
  }

  // ---------- history: brush strokes AND every slider / option change, each with a label ----------
  function syncHist() { setCanUndo([hist.current.length > 0, redo.current.length > 0]); setUndoLbl([hist.current[hist.current.length - 1]?.label || '', redo.current[redo.current.length - 1]?.label || '']); saveDraftSoon() }
  function pushHist(entry) {
    entry.seq = ++seq.current
    hist.current.push(entry); if (hist.current.length > HIST_CAP) { hist.current.shift(); if (session.current) session.current.trimmed = true }
    redo.current = []; syncHist()
  }
  function commit(label) {
    const now = pRef.current, before = committed.current
    if (JSON.stringify(now) === JSON.stringify(before)) return
    committed.current = now; pushHist({ t: 'p', before, after: now, label: label || describe(before, now) })
  }
  const edit = (fn, label) => { setP(fn); pendingCommit.current = true; pendingLabel.current = label || null }
  const live = fn => setP(fn)
  const setParams = v => { pRef.current = v; committed.current = v; setP(v) }
  function applyEntry(e, dir) {
    if (e.t === 'liq') { const s = dir < 0 ? e.before : e.after; rend.current.liqRestore(s); pasteSnap(field.current, s) }
    else if (e.t === 'heal') applyPatches(dir < 0 ? [...e.before].reverse() : e.after)
    else if (e.t === 'frz') frzPatches(dir < 0 ? [...e.before].reverse() : e.after)
    else if (e.t === 'vm') vmPatches(dir < 0 ? [...e.before].reverse() : e.after)
    else setParams(dir < 0 ? e.before : e.after)
    dirty.current = true
  }
  function undoAct() {
    if (drag.current) return
    commit()
    const e = hist.current.pop(); if (!e) return
    applyEntry(e, -1); redo.current.push(e); syncHist(); aiPass.current = null; setAiPassOn(null); setToast('Undo · ' + (e.label || 'Edit'))
  }
  function redoAct() {
    if (drag.current) return
    const e = redo.current.pop(); if (!e) return
    applyEntry(e, 1); hist.current.push(e); syncHist(); setToast('Redo · ' + (e.label || 'Edit'))
  }
  // ---------- tool sessions: on phones ✕ cancels everything done since the tool opened, ✓ keeps it ----------
  function openCat(c) {
    commit()
    session.current = wide ? null : { seq: seq.current, params: pRef.current, field: field.current?.b.slice(), trimmed: false }
    if (c !== 'ai') { lastCat.current = c; if (aiPass.current) { aiPass.current = null; setAiPassOn(null) } }
    setCat(c); setItem(DEFAULT_ITEM[c] ?? (c === 'filters' ? p.look : null))
    if (c === 'body' || (c === 'ai' && mode === 'photo')) ensurePose()
    if (c === 'ai' && !wide) setTimeout(() => aiIn.current?.focus({ preventScroll: true }), 250)
  }
  function closeCat(keep) {
    if (drag.current) return
    commit()
    const s = session.current
    if (!keep && s) {
      while (hist.current.length && hist.current[hist.current.length - 1].seq > s.seq) applyEntry(hist.current.pop(), -1)
      if (s.trimmed) { setParams(s.params); const [w, h] = rend.current.liqSize(); const fs = { r: [0, 0, w, h], b: s.field }; rend.current.liqRestore(fs); field.current = { r: [0, 0, w, h], b: s.field.slice() } }
      redo.current = []; syncHist()
    }
    session.current = null; setCat(null); setItem(null); hideRing(); setGuide(false); dirty.current = true
    if (cat === 'ai') setAiMode(false)
  }
  function switchMode(ai) {
    if (ai === aiMode && (wide || cat === (ai ? 'ai' : cat))) return
    setAiMode(ai)
    if (ai) openCat('ai')
    else if (wide) openCat(lastCat.current)
    else { if (cat === 'ai') { commit(); session.current = null; setCat(null); setItem(null) } if (aiPass.current) setToast('AI edits are on the sliders now — fine-tune them here') }
  }
  function resetCat(c) {
    if (c === 'reshape') { resetLiq(); if (frzC.current) clearMask('frz'); return }
    if (c === 'ai') { if (aiPass.current) { edit(() => aiPass.current.before, 'Removed AI edit'); aiPass.current = null; setAiPassOn(null) } return }
    if (c === 'vasc' && vmC.current) clearMask('vm')
    const f = RESET[c]; if (f) edit(f, 'Reset ' + (CATS.find(x => x[0] === c)?.[1] || ''))
  }
  function resetAll() {
    setConfirmAll(false); commit()
    resetLiq(); if (frzC.current) clearMask('frz'); if (vmC.current) clearMask('vm')
    aiPass.current = null; setAiPassOn(null); edit(q => ({ ...PARAMS0, protect: q.protect }), 'Reset all'); setToast('All edits reset — Undo brings them back')
  }

  // ---------- zoom & pan ----------
  function baseCenter(v) { const r = cv.current.getBoundingClientRect(); return [r.left + r.width / 2 - v.x, r.top + r.height / 2 - v.y, r.width / v.z, r.height / v.z] }
  function clampView(z, x, y, W, H) { if (z < 1.02) return { z: 1, x: 0, y: 0 }; const mx = z * W / 2, my = z * H / 2; return { z, x: clampN(x, -mx, mx), y: clampN(y, -my, my) } }
  function zoomAbout(px, py, v, z) {
    const [cx, cy, W, H] = baseCenter(v), ux = (px - cx - v.x) / v.z, uy = (py - cy - v.y) / v.z
    applyView(clampView(z, px - cx - z * ux, py - cy - z * uy, W, H))
  }
  const zoomBy = k => { const r = cv.current.getBoundingClientRect(); zoomAbout(r.left + r.width / 2, r.top + r.height / 2, viewRef.current, clampN(viewRef.current.z * k, 1, zMax())) }
  const zoom100 = () => { const r = cv.current.getBoundingClientRect(); zoomAbout(r.left + r.width / 2, r.top + r.height / 2, viewRef.current, clampN(fit.current.cw / fit.current.dispW, 1, zMax())) }
  const pct = Math.round(view.z * fit.current.dispW / Math.max(1, fit.current.cw) * 100)
  function startGesture() {
    const P = [...ptrs.current.values()], v = viewRef.current, [cx, cy, W, H] = baseCenter(v)
    if (P.length >= 2) gest.current = { pinch: true, m0: [(P[0].x + P[1].x) / 2, (P[0].y + P[1].y) / 2], d0: Math.max(10, Math.hypot(P[0].x - P[1].x, P[0].y - P[1].y)), v, cx, cy, W, H }
    else gest.current = { pinch: false, p0: [P[0].x, P[0].y], v, W, H }
    hideRing()
  }
  function updateGesture() {
    const g = gest.current, P = [...ptrs.current.values()]
    if (g.pinch && P.length >= 2) {
      const m = [(P[0].x + P[1].x) / 2, (P[0].y + P[1].y) / 2], z = clampN(g.v.z * Math.hypot(P[0].x - P[1].x, P[0].y - P[1].y) / g.d0, 1, zMax())
      const ux = (g.m0[0] - g.cx - g.v.x) / g.v.z, uy = (g.m0[1] - g.cy - g.v.y) / g.v.z
      applyView(clampView(z, m[0] - g.cx - z * ux, m[1] - g.cy - z * uy, g.W, g.H))
    } else if (!g.pinch && P.length === 1) applyView(clampView(g.v.z, g.v.x + P[0].x - g.p0[0], g.v.y + P[0].y - g.p0[1], g.W, g.H))
  }

  // ---------- brushes ----------
  const pt = e => { const r = cv.current.getBoundingClientRect(); return rend.current.mapPoint((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height) }
  const liqMode = cat === 'reshape' && item in MODE_ID ? item : null
  const frzMode = cat === 'reshape' && (item === 'protect' || item === 'unprotect')
  const tool = has ? (mode === 'photo' && cat === 'retouch' && item === 'heal' ? 'heal' : liqMode ? 'liq' : frzMode ? 'frz' : vmTool && mode === 'photo' ? 'vm' : null) : null
  const rad = (t = tool) => Math.max(2, (t === 'heal' ? brush : t === 'vm' ? vb.size : lsize) * srcWH()[0] / 1000 / viewRef.current.z)
  function hideRing() { if (ringEl.current) ringEl.current.style.display = 'none' }
  function showRing(x, y, t = tool) {
    const el = ringEl.current; if (!el || !t) return hideRing()
    const m = mainEl.current.getBoundingClientRect(), c = cv.current.getBoundingClientRect(), rr = rad(t) * c.width / rend.current.lastCrop()[0]
    Object.assign(el.style, { display: 'block', left: x - m.left - rr + 'px', top: y - m.top - rr + 'px', width: rr * 2 + 'px', height: rr * 2 + 'px' })
    if (t === 'vm') el.style.boxShadow = `inset 0 0 0 ${Math.max(0, rr * (1 - vb.feather))}px rgba(124,156,255,.18), 0 0 0 1px rgba(0,0,0,.35)`; else el.style.boxShadow = ''
  }
  useEffect(() => {
    if (!has || !tool || drag.current) return
    const c = cv.current.getBoundingClientRect(); showRing(c.left + c.width / 2, c.top + c.height / 2)
    clearTimeout(ringT.current); ringT.current = setTimeout(() => !drag.current && hideRing(), 700)
  }, [lsize, brush, vb.size, vb.feather]) // eslint-disable-line react-hooks/exhaustive-deps
  function personAt(x, y) {
    const s = segC.current; if (!s) return 1
    const d = s.getContext('2d', { willReadFrequently: true }).getImageData(Math.min(s.width - 1, x / base.current.width * s.width | 0), Math.min(s.height - 1, y / base.current.height * s.height | 0), 1, 1).data
    return d[1] / 255
  }
  function heal([x, y]) {
    let [dx, dy] = dispPx(field.current, x, y, base.current.width, base.current.height)
    if (st.current.protect) { const k = personAt(x, y); dx *= k; dy *= k }
    x -= dx; y -= dy
    const b = base.current, ctx = b.getContext('2d', { willReadFrequently: true }), r = rad('heal'), sx = x + 2.5 * r < b.width ? x + 2.5 * r : x - 2.5 * r
    const x0 = Math.max(0, Math.floor(x - r)), y0 = Math.max(0, Math.floor(y - r)), w = Math.min(b.width, Math.ceil(x + r)) - x0, h = Math.min(b.height, Math.ceil(y + r)) - y0
    if (w < 2 || h < 2) return
    cur.current.before.push({ x: x0, y: y0, img: ctx.getImageData(x0, y0, w, h) })
    const t = (healC.current ??= document.createElement('canvas')), size = Math.ceil(2 * r)
    if (t.width !== size) { t.width = t.height = size } else t.getContext('2d').clearRect(0, 0, size, size)
    const g = t.getContext('2d'); g.globalCompositeOperation = 'source-over'; g.drawImage(b, sx - r, y - r, 2 * r, 2 * r, 0, 0, size, size)
    const gr = g.createRadialGradient(r, r, r * .4, r, r, r); gr.addColorStop(0, '#000'); gr.addColorStop(1, 'rgba(0,0,0,0)')
    g.globalCompositeOperation = 'destination-in'; g.fillStyle = gr; g.fillRect(0, 0, size, size)
    ctx.drawImage(t, x - r, y - r); rend.current.patchImage(ctx.getImageData(x0, y0, w, h), x0, y0); dirty.current = true
  }
  // painted masks at liquify-field size: Protect (red overlay) and Vascularity (blue overlay)
  function maskCanvas(kind) {
    const R = rend.current, [fw, fh] = R.liqSize(), ref = kind === 'frz' ? frzC : vmC
    if (!ref.current) { const c = document.createElement('canvas'); c.width = fw; c.height = fh; const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#000'; g.fillRect(0, 0, fw, fh); ref.current = c; kind === 'frz' ? R.setFreeze(c) : R.setVmask(c) }
    return ref.current
  }
  function maskDab(kind, [x, y], erase) {
    const R = rend.current, [fw, fh] = R.liqSize(), [w] = srcWH(), k = fw / w, c = maskCanvas(kind), g = c.getContext('2d', { willReadFrequently: true })
    const r = rad(kind === 'frz' ? 'liq' : 'vm') * k, cx = x * k, cy = y * k
    const x0 = Math.max(0, Math.floor(cx - r)), y0 = Math.max(0, Math.floor(cy - r)), bw = Math.min(fw, Math.ceil(cx + r)) - x0, bh = Math.min(fh, Math.ceil(cy + r)) - y0
    if (bw < 1 || bh < 1) return
    cur.current.before.push({ x: x0, y: y0, img: g.getImageData(x0, y0, bw, bh) })
    const inner = kind === 'frz' ? .55 : Math.max(erase ? .55 : 0, 1 - vb.feather), a = kind === 'frz' ? 1 : erase ? .95 : vb.str * .35, col = erase ? '0,0,0' : '255,255,255'
    const gr = g.createRadialGradient(cx, cy, r * inner, cx, cy, r); gr.addColorStop(0, `rgba(${col},${a})`); gr.addColorStop(1, `rgba(${col},0)`)
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill()
    const im = g.getImageData(x0, y0, bw, bh); kind === 'frz' ? R.patchFreeze(im, x0, y0) : R.patchVmask(im, x0, y0); dirty.current = true
  }
  function maskLine(kind, a, b, erase) { const r = rad(kind === 'frz' ? 'liq' : 'vm'), n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (r * .3))); for (let i = 1; i <= n; i++) maskDab(kind, [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n], erase) }
  function clearMask(kind) {
    const c = kind === 'frz' ? frzC.current : vmC.current; if (!c) return
    const g = c.getContext('2d', { willReadFrequently: true }), before = [{ x: 0, y: 0, img: g.getImageData(0, 0, c.width, c.height) }]
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height); const after = [{ x: 0, y: 0, img: g.getImageData(0, 0, c.width, c.height) }]
    kind === 'frz' ? rend.current.setFreeze(c) : rend.current.setVmask(c)
    pushHist({ t: kind, before, after, label: kind === 'frz' ? 'Cleared protection' : 'Cleared vascularity paint' }); dirty.current = true
  }
  function restoreStroke(a, b) {
    const r = rad('liq'), n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (r * .12)))
    for (let i = 1; i <= n; i++) rend.current.liqDab(4, a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, r, lstr * .25)
    dirty.current = true
  }
  function holdTick(now) {
    if (!drag.current || cur.current?.t !== 'liq') return
    const dt = Math.min(50, now - cur.current.tt); cur.current.tt = now
    const id = MODE_ID[cur.current.mode], k = lstr * (id === 3 ? .07 : .035) * dt / 16.7
    if (k > 0) { rend.current.liqDab(id, last.current[0], last.current[1], rad('liq'), k); dirty.current = true }
    tick.current = requestAnimationFrame(holdTick)
  }
  function beginStroke(e) {
    rend.current.liqBox()
    cur.current = tool === 'heal' ? { t: 'heal', before: [] } : tool === 'frz' ? { t: 'frz', before: [], erase: item === 'unprotect' } : tool === 'vm' ? { t: 'vm', before: [], erase: item === 'verase' } : { t: 'liq', tt: performance.now(), mode: liqMode }
    drag.current = true; last.current = pt(e); showRing(e.clientX, e.clientY)
    if (tool === 'heal') return heal(last.current)
    if (tool === 'frz' || tool === 'vm') {
      if (tool === 'vm' && pRef.current.vascMode !== 'brush') { const mb = committed.current; setParams({ ...pRef.current, vascMode: 'brush', adj: { ...pRef.current.adj, vasc: pRef.current.adj.vasc || .5, definition: pRef.current.adj.definition || .3 } }); cur.current.modeBefore = mb }
      return maskDab(tool, last.current, cur.current.erase)
    }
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
      pasteSnap(field.current, after); pushHist({ t: 'liq', before, after, label: 'Reshape brush' })
    } else if (c.before.length) {
      const ctx = (c.t === 'frz' ? frzC.current : c.t === 'vm' ? vmC.current : base.current).getContext('2d', { willReadFrequently: true })
      if (c.modeBefore) { const now = pRef.current; committed.current = now; pushHist({ t: 'p', before: c.modeBefore, after: now, label: 'Adjusted Vascularity' }) }
      pushHist({ t: c.t, before: c.before, after: c.before.map(q => ({ x: q.x, y: q.y, img: ctx.getImageData(q.x, q.y, q.img.width, q.img.height) })), label: { heal: 'Blemish fix', frz: 'Protect brush', vm: c.erase ? 'Erased vascularity' : 'Painted vascularity' }[c.t] })
      if (c.t === 'heal') { imgVer.current++; healed.current = true }
    }
  }
  function cancelStroke() {
    if (!drag.current) return
    drag.current = false; cancelAnimationFrame(tick.current); rend.current.pushEnd()
    const c = cur.current; cur.current = null
    if (c.t === 'liq') { const box = rend.current.liqBox(); if (box) rend.current.liqRestore(cropSnap(field.current, box)) }
    else if (c.t === 'frz') frzPatches([...c.before].reverse())
    else if (c.t === 'vm') vmPatches([...c.before].reverse())
    else applyPatches([...c.before].reverse())
    dirty.current = true
  }
  function applyPatches(list) {
    const ctx = base.current.getContext('2d', { willReadFrequently: true })
    for (const q of list) { ctx.putImageData(q.img, q.x, q.y); rend.current.patchImage(q.img, q.x, q.y) }
    imgVer.current++
  }
  function frzPatches(list) { if (!frzC.current) return; const ctx = frzC.current.getContext('2d', { willReadFrequently: true }); for (const q of list) { ctx.putImageData(q.img, q.x, q.y); rend.current.patchFreeze(q.img, q.x, q.y) } }
  function vmPatches(list) { if (!vmC.current) return; const ctx = vmC.current.getContext('2d', { willReadFrequently: true }); for (const q of list) { ctx.putImageData(q.img, q.x, q.y); rend.current.patchVmask(q.img, q.x, q.y) } }
  function resetLiq() {
    if (drag.current) return
    const [w, h] = rend.current.liqSize(), before = { r: [0, 0, w, h], b: field.current.b.slice() }, after = zeroField(w, h)
    if (before.b.every((v, i) => v === after.b[i])) return
    rend.current.liqRestore(after); field.current = zeroField(w, h); pushHist({ t: 'liq', before, after, label: 'Reset reshape' }); dirty.current = true
  }
  // ---------- pointer routing: 1 finger = brush (or pan when zoomed / Space held), 2 fingers = pinch zoom ----------
  function onDown(e) {
    if (!has || restoring) return
    try { cv.current.setPointerCapture(e.pointerId) } catch { /* synthetic pointer */ }
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (ptrs.current.size >= 2) { cancelStroke(); startGesture(); return }
    if (space.current && viewRef.current.z > 1) return startGesture()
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
      else if (cur.current?.t === 'frz' || cur.current?.t === 'vm') maskLine(cur.current.t, last.current, q, cur.current.erase)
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
  const exScale = (o = ex) => { if (o.size === 'orig') return 1; const [cw, ch] = rend.current.lastCrop(); return Math.min(1, +o.size / Math.max(cw, ch)) }
  async function encode(type, q, scale) {
    drawFrame(scale)
    const blob = await new Promise(r => cv.current.toBlob(r, type, q))
    dirty.current = true; return blob
  }
  const extOf = t => t === 'image/png' ? 'png' : t === 'image/webp' ? 'webp' : 'jpg'
  async function save() {
    commit()
    const blob = await encode(ex.fmt, ex.q, exScale())
    if (!blob) return setToast('Could not save — try again')
    setSheet(false)
    if (blob.type !== ex.fmt) setToast(`This browser can't make ${extOf(ex.fmt).toUpperCase()} — saved as ${extOf(blob.type).toUpperCase()}`)
    deliver(blob, (ex.name.trim().replace(/[^\w\- .]/g, '') || 'MyHypic-edit') + '.' + extOf(blob.type))
  }
  async function copyImage() {
    commit()
    try {
      if (!navigator.clipboard?.write || typeof ClipboardItem === 'undefined') throw new Error('no clipboard')
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': encode('image/png', 1, exScale()) })])
      setToast('Copied to clipboard'); setSheet(false)
    } catch { setToast('This browser does not allow copying images — use Save instead') }
  }
  useEffect(() => { // live file-size estimate in the export window
    if (!sheet || mode !== 'photo' || !has) return
    clearTimeout(estT.current); setEst(null)
    estT.current = setTimeout(async () => { const b = await encode(ex.fmt, ex.q, exScale()); if (b) setEst({ size: b.size, type: b.type, w: cv.current.width, h: cv.current.height }) }, 350)
    return () => clearTimeout(estT.current)
  }, [sheet, ex.fmt, ex.q, ex.size]) // eslint-disable-line react-hooks/exhaustive-deps
  async function exportClip() {
    setSheet(false)
    if (exp.current || typeof MediaRecorder === 'undefined') return setToast('Video export is not supported in this browser')
    const v = vid.current, isPhoto = mode === 'photo'
    exp.current = isPhoto ? 'photo' : 'video'; drawFrame(1, 0)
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
  const sleep = ms => new Promise(r => setTimeout(r, ms))
  // which side of the person is brighter (for placing the light): -1 left .. +1 right
  function personSide() {
    const m = segC.current?.person; if (!m || !base.current) return 0
    const c = small(base.current, Math.max(m.w, m.h)), d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data
    let sx = 0, sw = 0; for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) { const w = m.d[y * m.w + x]; sx += x * w; sw += w }
    if (sw < 10) return 0
    const cx = sx / sw; let L = 0, R = 0, nl = 0, nr = 0
    for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) {
      const w = m.d[y * m.w + x]; if (w < .5) continue
      const i = (Math.min(c.height - 1, Math.floor(y * c.height / m.h)) * c.width + Math.min(c.width - 1, Math.floor(x * c.width / m.w))) * 4, l = (d[i] * .299 + d[i + 1] * .587 + d[i + 2] * .114) / 255
      if (x < cx) { L += l; nl++ } else { R += l; nr++ }
    }
    return nl && nr ? (R / nr - L / nl) / Math.max(.05, (R / nr + L / nl) / 2) : 0
  }
  async function runAI(id) {
    if (aiBusy || !has) return
    const R = AI_RECIPES.find(r => r.id === id); setAiBusy(true)
    try {
      setAiRun({ name: R.name, step: R.steps[0] })
      if (mode === 'photo' && id !== 'balance' && segP.current) await Promise.race([segP.current, sleep(6000)])
      for (const s of R.steps) { setAiRun({ name: R.name, step: s }); await sleep(420) }
      const seg = !!segC.current && mode === 'photo'
      const before = aiPass.current ? aiPass.current.before : pRef.current
      const target = recipe(id, before, { stats: stats.current || { p1: 0, p5: .05, p50: .45, p95: .9, p99: .97, mean: .45, std: .22, cast: null }, face: faceOK, seg, side: seg ? personSide() : 0 })
      aiPass.current = { before, target, id, name: R.name }; setAiPassOn(R.name); setAiAmt(1)
      edit(() => target, 'Applied AI ' + R.name)
      setToast(!seg && id !== 'balance' ? `${R.name}: light & colour only — body/background detection is unavailable here` : `${R.name} applied — AI Strength fine-tunes it`)
    } catch { setToast('The AI step failed — nothing was changed') }
    finally { setAiRun(null); setAiBusy(false) }
  }
  const setStrength = v => { const a = aiPass.current; if (!a) return; setAiAmt(v); live(() => mixParams(a.before, a.target, v)) }
  const STEP = { body: 'Reshaping your body', shape: 'Adjusting your face', adj: 'Retouching and colour', look: 'Applying the filter', hairAmt: 'Colouring your hair', ratio: 'Cropping', rot: 'Straightening', mot: 'Adding motion' }
  async function submitAI(text, opt) {
    let q = String(text || '').trim(); if ((!q && !opt) || aiBusy) return
    if (!opt && aiAsk?.template && q.split(/\s+/).length <= 3 && !/\b(bigger|smaller|slim|more|less|remove)\b/i.test(q)) q = aiAsk.template.replace('{x}', q)
    setAiBusy(true); setAiText(''); setAiAsk(null); setAiFollow(null); aiPass.current = null; setAiPassOn(null)
    const shownQ = opt?.label || q
    const think = t => setAiLog(l => [...l.filter(x => !x.pending), { q: shownQ, a: t, pending: true }])
    try {
      think('Thinking')
      await sleep(450)
      if (opt?.action === 'natural') {
        const cur = pRef.current; let np = cur
        for (const path of opt.paths) { const [a, b] = path.split('.'); const v = cur[a][b]; np = { ...np, [a]: { ...np[a], [b]: Math.sign(v) * Math.min(Math.abs(v), .55) } } }
        think('Keeping it natural'); await sleep(500); edit(() => np, 'AI: keep it natural')
        setAiLog(l => [...l.filter(x => !x.pending).slice(-5), { q: shownQ, a: 'Done — brought it back to a natural-looking level.' }]); setAiN(x => x + 1); setAiFollow([['A bit more', 'a bit more'], ['Undo that', 'undo']])
        return
      }
      let r = interpret(q, pRef.current, { hasFace: faceOK, hasSeg: segOK, auto: autoVals, last: aiLast.current })
      let reply = r.reply
      if (r.action === 'undo') { think('Undoing'); await sleep(350); undoAct() }
      else if (r.action === 'reset') { think('Going back to the original'); await sleep(500); commit(); resetLiq(); edit(() => ({ ...PARAMS0, protect: pRef.current.protect }), 'Reset all') }
      else {
        if (r.needsPose) {
          if (mode !== 'photo') { r = interpret(q, pRef.current, { hasFace: faceOK, hasSeg: segOK, auto: autoVals, last: aiLast.current, hasBody: false }); reply = r.reply.replace('no body found in this photo', 'body tools work on photos') }
          else {
            think('Finding your body')
            const pose = await ensurePose()
            if (!pose) { r = interpret(q, pRef.current, { hasFace: faceOK, hasSeg: segOK, auto: autoVals, last: aiLast.current, hasBody: false }); reply = r.reply }
          }
        }
        const groups = [...new Set(r.changes.map(ch => STEP[(ch.path || '').split('.')[0]] || (/^Filter/.test(ch.label) ? STEP.look : /^Crop/.test(ch.label) ? STEP.ratio : /^Motion/.test(ch.label) ? STEP.mot : /^Hair colour/.test(ch.label) ? STEP.hairAmt : 'Applying')))]
        for (const g of groups) { think(g); await sleep(Math.min(700, 300 + 120 * r.changes.length)) }
        if (r.changes.length) { edit(() => r.params, 'AI: ' + shownQ.slice(0, 40)); aiLast.current = r.last }
      }
      setAiLog(l => [...l.filter(x => !x.pending).slice(-5), { q: shownQ, a: reply }]); setAiN(x => x + 1)
      if (r.ask) setAiAsk({ template: r.ask.template, options: r.ask.options })
      else if (r.followups) setAiFollow([...(r.strong ? [['Keep it natural', null, { action: 'natural', paths: r.strong, label: 'Keep it natural' }]] : []), ['A bit more', 'a bit more'], ['A bit less', 'a bit less'], ['Undo that', 'undo']])
    } finally { setAiBusy(false) }
  }

  // ---------- controls ----------
  const A = k => ({ value: p.adj[k], set: v => live(q => ({ ...q, adj: { ...q.adj, [k]: v } })) })
  const pick = (id, fn) => { setItem(id); fn?.() }
  const S = (label, value, onChange, o = {}) => <HSlider key={label} label={label} value={value} onChange={onChange} onCommit={() => commit()} {...o} />
  const adjSlider = (k, label, o = {}) => S(label, p.adj[k], A(k).set, { ...(UNIPOLAR.has(k) ? { min: 0, max: 1, def: PORTRAIT_DEFAULT[k] ?? 0 } : { min: -1, max: 1, bipolar: true }), ...o })
  const bodyOK = mode === 'photo' && poseOK === true
  const bodySlider = k => S(BODY.find(x => x[0] === k)[1], p.body[k], v => live(q => ({ ...q, body: { ...q.body, [k]: v } })), { min: -1, max: 1, bipolar: true, onActive: setGuide, caption: wide ? BODY.find(x => x[0] === k)[1] : undefined })
  const faceSlider = k => S(FACE.find(x => x[0] === k)[1], p.shape[k], v => live(q => ({ ...q, shape: { ...q.shape, [k]: v } })), { min: -1, max: 1, bipolar: true, caption: wide ? FACE.find(x => x[0] === k)[1] : undefined })
  const bodyStatus = () => mode !== 'photo' ? <Hint>Body tools work on photos</Hint> : (poseOK === 'busy' || poseOK === null) ? <Hint>Finding your body…</Hint> : !poseOK ? <Hint>No body found — the shoulders need to be in the photo</Hint> : null
  const DIRS = [['Left', 160], ['Top-left', 125], ['Top', 90], ['Top-right', 55], ['Right', 20]]
  const lightDir = () => <>
    <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">{DIRS.map(([l, a]) => <Chip key={l} label={l} active={Math.abs(p.lightAng - a) < 8} onClick={() => edit(q => ({ ...q, lightAng: a }), 'Relit the photo')}>{l}</Chip>)}</div>
    {S('Light direction', 180 - p.lightAng, v => live(q => ({ ...q, lightAng: 180 - v })), { min: 0, max: 180, step: 1, def: 90, show: v => `${Math.round(v)}°` })}
  </>
  const vbrushControls = () => <>
    <Seg label="Vascularity area" value={p.vascMode} onChange={m => edit(q => ({ ...q, vascMode: m }))} items={[['auto', 'All skin (auto)'], ['brush', 'Painted areas']]} cls="mb-1" />
    {S('Brush size', vb.size, v => setVb(b => ({ ...b, size: v })), { min: 10, max: 200, step: 1, def: 50, show: v => Math.round(v / 2), caption: 'Size' })}
    {S('Feather', vb.feather, v => setVb(b => ({ ...b, feather: v })), { min: 0, max: 1, def: .6, caption: 'Feather' })}
    {S('Brush strength', vb.str, v => setVb(b => ({ ...b, str: v })), { min: .1, max: 1, def: .7, caption: 'Strength' })}
    <div className="flex justify-between items-center"><Note>Paint over forearms, biceps, shoulders… (blue = painted)</Note>{vmC.current && <button onClick={() => clearMask('vm')} className="press text-[12px] text-[var(--mut)] px-2 py-1">Clear paint</button>}</div>
  </>
  function colorControls() {
    if (item === 'hsl') return <>
      <div className="flex gap-2 overflow-x-auto no-scrollbar py-1">{HSL_BANDS.map(([l, c], i) => <button key={l} aria-label={l} aria-pressed={hslBand === i} onClick={() => setHslBand(i)} className={`press shrink-0 w-8 h-8 rounded-full ${hslBand === i ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--panel)]' : ''}`} style={{ background: c }}>{(p.hsl.h[i] || p.hsl.s[i] || p.hsl.l[i]) ? <span className="block w-1.5 h-1.5 rounded-full bg-white mx-auto" /> : null}</button>)}</div>
      {['h', 's', 'l'].map(k => S(`${HSL_BANDS[hslBand][0]} ${{ h: 'hue', s: 'saturation', l: 'luminance' }[k]}`, p.hsl[k][hslBand], v => live(q => ({ ...q, hsl: { ...q.hsl, [k]: q.hsl[k].map((x, i) => i === hslBand ? v : x) } })), { min: -1, max: 1, bipolar: true, caption: { h: 'Hue', s: 'Saturation', l: 'Luminance' }[k] }))}
    </>
    if (item === 'curves') return <>
      <Seg label="Curve channel" value={curveCh} onChange={setCurveCh} items={[['m', 'RGB'], ['r', 'Red'], ['g', 'Green'], ['b', 'Blue']]} cls="mb-2" />
      <CurveEditor pts={p.curves[curveCh]} color={{ m: '#ffffff', r: '#ff6b6b', g: '#5ee08a', b: '#6aa0ff' }[curveCh]} onChange={pts => live(q => ({ ...q, curves: { ...q.curves, [curveCh]: pts } }))} onCommit={() => commit('Edited Curves')} />
      <div className="flex justify-between items-center"><Note>Drag points · tap the line to add · double-tap a point to remove</Note><button onClick={() => edit(q => ({ ...q, curves: { ...q.curves, [curveCh]: CURVE0[curveCh] } }), 'Edited Curves')} className="press text-[12px] text-[var(--mut)] px-2 py-1">Reset</button></div>
    </>
    const hue = 'linear-gradient(90deg,#f33,#fb3,#bf3,#3f6,#3ff,#36f,#b3f,#f3b,#f33)'
    const sp = (k, v) => live(q => ({ ...q, split: { ...q.split, [k]: v } }))
    return <>
      {S('Highlights hue', p.split.hh, v => sp('hh', v), { min: 0, max: 360, step: 1, def: SPLIT0.hh, show: v => `${Math.round(v)}°`, track: hue, caption: 'Hi hue' })}
      {S('Highlights saturation', p.split.hs, v => sp('hs', v), { min: 0, max: 1, caption: 'Hi sat' })}
      {S('Shadows hue', p.split.sh, v => sp('sh', v), { min: 0, max: 360, step: 1, def: SPLIT0.sh, show: v => `${Math.round(v)}°`, track: hue, caption: 'Sh hue' })}
      {S('Shadows saturation', p.split.ss, v => sp('ss', v), { min: 0, max: 1, caption: 'Sh sat' })}
      {S('Balance', p.split.bal, v => sp('bal', v), { min: -1, max: 1, bipolar: true, caption: 'Balance' })}
    </>
  }
  function controls() {
    if (cat === 'filters') return <>
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar py-1">{['All', ...LOOK_CATS, 'Mine'].map(c => <Chip key={c} active={lookCat === c} onClick={() => setLookCat(c)}>{c}</Chip>)}</div>
      {naming != null ? <form className="flex gap-2 py-1" onSubmit={e => { e.preventDefault(); saveMyPreset() }}>
        <input autoFocus aria-label="Preset name" value={naming} onChange={e => setNaming(e.target.value)} placeholder="Preset name" className="flex-1 h-9 px-3 rounded-full bg-[var(--chip)] text-[13px] outline-none" style={{ userSelect: 'text', WebkitUserSelect: 'text' }} />
        <button className="press px-4 h-9 rounded-full bg-white text-black text-[13px] font-medium">Save</button><button type="button" onClick={() => setNaming(null)} className="press px-3 h-9 text-[13px] text-[var(--mut)]">Cancel</button></form>
        : p.look ? S('Preset intensity', p.lookAmt, v => live(q => ({ ...q, lookAmt: v })), { min: 0, max: 1, def: 1 }) : <Hint>Pick a preset — or save your own look with +</Hint>}
    </>
    if (cat === 'adjust' && item === 'auto') return <Hint>Light and colour set automatically — fine-tune with the other sliders</Hint>
    if (cat === 'adjust') return adjSlider(item, ADJUST.find(x => x[0] === item)[1])
    if (cat === 'retouch') {
      if (item === 'heal') return mode === 'photo' ? S('Brush size', brush, setBrush, { min: 5, max: 60, step: 1, def: 20, show: v => Math.round(v) }) : <Hint>Blemish brush works on photos</Hint>
      if (item === 'auto') { const k = clampN(p.adj.smooth / .45, 0, 1); return S('Auto intensity', k, v => live(q => ({ ...q, adj: { ...q.adj, smooth: .45 * v, teeth: .35 * v, eyesBright: .3 * v, sharpen: .2 * v, underEye: .4 * v, shine: .3 * v } })), { min: 0, max: 1 }) }
      return <>{adjSlider(item, RETOUCH.find(x => x[0] === item)[1])}{RETOUCH_HINT[item] && <Note>{RETOUCH_HINT[item]}</Note>}</>
    }
    if (cat === 'body') return bodyStatus() || <>{bodySlider(item)}<Note>{BODY_HINT[item]}</Note></>
    if (cat === 'face') return faceOK ? <>{faceSlider(item)}<Note>{FACE_HINT[item]}{facesRef.current.length > 1 ? ` · all ${facesRef.current.length} faces` : ''}</Note></> : <Hint>No face found in this {mode}</Hint>
    if (cat === 'vasc') {
      if (!rend.current?.extra) return <Hint>This device's graphics chip is too limited for vascularity</Hint>
      if (item === 'vbrush' || item === 'verase') return mode === 'photo' ? vbrushControls() : <Hint>The brush works on photos</Hint>
      if (!segOK && p.vascMode === 'auto') return <Hint>{mode === 'photo' ? 'Finding skin…' : 'Use Paint on photos — automatic skin detection works on photos'}</Hint>
      return <>{adjSlider(item, VASC.find(x => x[0] === item)[1])}<Note>{VASC_HINT[item]}{p.vascMode === 'brush' ? ' · only on painted areas' : ''}</Note></>
    }
    if (cat === 'light') {
      if (!segOK) return <Hint>{mode === 'photo' ? 'Finding the person…' : 'Relight works on photos'}</Hint>
      if (item === 'lightAng') return lightDir()
      return <>{adjSlider(item, LIGHT.find(x => x[0] === item)[1])}<Note>{item === 'rim' ? 'A soft edge light on the side the light comes from' : 'Shapes the body with light from the chosen direction'}</Note></>
    }
    if (cat === 'color') return colorControls()
    if (cat === 'background') return !segOK ? <Hint>{mode === 'photo' ? 'Finding the person…' : 'Background tools work on photos'}</Hint> : adjSlider(item, BG.find(x => x[0] === item)[1])
    if (cat === 'reshape') {
      if (frzMode) return <>{S('Size', lsize, setLsize, { min: 10, max: 200, step: 1, def: 60, show: v => Math.round(v / 2), caption: 'Size' })}<Note>{item === 'protect' ? 'Paint over things that must not move (door frames, mirrors, other people)' : 'Paint to remove protection'}</Note></>
      if (liqMode) return <>{S('Size', lsize, setLsize, { min: 10, max: 200, step: 1, def: 60, show: v => Math.round(v / 2), caption: 'Size' })}{S('Strength', lstr, setLstr, { min: .1, max: 1, def: .8, caption: 'Strength' })}</>
      return null
    }
    if (cat === 'hair') return mode !== 'photo' ? <Hint>Hair color works on photos</Hint> : !segOK ? <Hint>Finding hair…</Hint> : S('Intensity', p.hairAmt, v => live(q => ({ ...q, hairAmt: v })), { min: 0, max: 1 })
    if (cat === 'crop') return <AngleWheel value={p.rot} onChange={v => live(q => ({ ...q, rot: v }))} onCommit={() => commit('Straightened')} />
    if (cat === 'motion') return <>
      {S('Motion strength', p.motAmt, v => live(q => ({ ...q, motAmt: v })), { min: 0, max: 2, def: 1 })}
      {mode === 'photo' && <div className="flex items-center gap-2 pb-1">
        {[2, 3, 5, 8].map(s => <Chip key={s} active={dur === s} onClick={() => setDur(s)}>{s}s</Chip>)}
        <span className="flex-1" />
        <Chip onClick={() => { t0.current = performance.now(); setAnimate(a => !a) }}>{animate ? 'Stop' : 'Preview'}</Chip>
      </div>}
    </>
    if (cat === 'video') {
      if (item === 'trimStart') return S('Trim start', trim[0], x => setTrim(([, e]) => [Math.min(x, e - .1), e]), { min: 0, max: vd, step: .05, show: fmtS })
      if (item === 'trimEnd') return S('Trim end', trim[1], x => setTrim(([s]) => [s, Math.max(x, s + .1)]), { min: 0, max: vd, step: .05, show: fmtS })
      if (item === 'speed') return S('Speed', speed, setSpeed, { min: .25, max: 2, step: .05, def: 1, show: v => v.toFixed(2).replace(/0$/, '') + '×' })
      return <Hint>{muted ? 'Sound is off' : 'Sound is on'}</Hint>
    }
    return null
  }
  function saveMyPreset() {
    const name = (naming || '').trim() || `My preset ${myPresets.length + 1}`, cur = pRef.current
    const u = { id: Date.now().toString(36), name, adj: Object.fromEntries(COLOR_KEYS.map(k => [k, cur.adj[k]])), hsl: cur.hsl, split: cur.split, curves: cur.curves }
    const list = [...myPresets, u]; setMyPresets(list); savePresets(list); setNaming(null); setLookCat('Mine'); setToast(`Saved “${name}”`)
    if (base.current || vsrc.current) makeThumbs(mode === 'video' ? (vsrc.current || vid.current) : base.current)
  }
  function deleteMyPreset(id) { const list = myPresets.filter(x => x.id !== id); setMyPresets(list); savePresets(list); if (p.look === 'u:' + id) edit(q => ({ ...q, look: null })) }
  function items() {
    if (cat === 'filters') {
      const looks = lookCat === 'All' ? LOOKS : lookCat === 'Mine' ? [] : LOOKS.filter(l => l.cat === lookCat)
      const mine = lookCat === 'All' || lookCat === 'Mine' ? myPresets : []
      const thumbTile = (id, label, extra) => <Tile key={id} id={id} label={label} active={p.look === id} onClick={() => { setItem(id); edit(q => ({ ...q, look: id, lookAmt: q.look === id ? q.lookAmt : 1 })) }}>
        {thumbs[id] ? <img src={thumbs[id]} alt="" className={`w-12 h-12 rounded-full object-cover ${p.look === id ? 'ring-2 ring-white ring-offset-2 ring-offset-[var(--panel)]' : ''}`} /> : extra}</Tile>
      return <>
        <Tile id="none" label="Original" active={!p.look} onClick={() => { setItem(null); edit(q => ({ ...q, look: null })) }}>{thumbs.none ? <img src={thumbs.none} alt="" className="w-12 h-12 rounded-full object-cover" /> : null}</Tile>
        <Tile id="savepreset" label="Save look" icon="plus" onClick={() => setNaming('')} />
        {mine.map(u => <div key={u.id} className="relative">{thumbTile('u:' + u.id, u.name, <Icon name="palette" />)}
          {p.look === 'u:' + u.id && <button aria-label={`Delete ${u.name}`} onClick={() => deleteMyPreset(u.id)} className="absolute -top-1 right-1 w-5 h-5 rounded-full bg-[#3a3a44] grid place-items-center"><Icon name="close" size={12} /></button>}</div>)}
        {looks.map(l => thumbTile(l.id, l.name))}
      </>
    }
    if (cat === 'body') return BODY.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={mode !== 'photo' || poseOK === false} dot={p.body[k] !== 0} onClick={() => pick(k)} />)
    if (cat === 'face') return FACE.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={!faceOK} dot={p.shape[k] !== 0} onClick={() => pick(k)} />)
    if (cat === 'background') return BG.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={!segOK} dot={p.adj[k] > 0} onClick={() => pick(k)} />)
    if (cat === 'adjust') return [<Tile key="auto" id="auto" label="Auto" icon="wand" active={item === 'auto'} onClick={() => { setItem('auto'); edit(q => ({ ...q, adj: { ...q.adj, ...autoVals() } }), 'Auto adjust') }} />, ...ADJUST.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} dot={p.adj[k] !== 0} onClick={() => pick(k)} />)]
    if (cat === 'retouch') return RETOUCH.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={(k === 'heal' && mode !== 'photo') || (['auto', 'smooth', 'shine', 'underEye', 'teeth', 'eyesBright'].includes(k) && !faceOK) || (k === 'hairRemove' && !faceOK && !segOK) || (k === 'smoothBody' && !segOK)}
      dot={k !== 'auto' && k !== 'heal' && p.adj[k] > 0} onClick={() => pick(k, () => { if (k === 'auto' && !p.adj.smooth) edit(q => ({ ...q, adj: { ...q.adj, smooth: .45 * .7, teeth: .35 * .7, eyesBright: .3 * .7, sharpen: .2 * .7, underEye: .4 * .7, shine: .3 * .7 } }), 'Auto retouch') })} />)
    if (cat === 'vasc') return VASC.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={(k === 'vbrush' || k === 'verase') && mode !== 'photo'} dot={k in p.adj && p.adj[k] !== (PORTRAIT_DEFAULT[k] ?? 0)} onClick={() => pick(k)} />)
    if (cat === 'light') return LIGHT.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={!segOK} dot={k === 'lightAng' ? p.lightAng !== 90 : p.adj[k] > 0} onClick={() => pick(k)} />)
    if (cat === 'color') return COLOR.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} dot={k === 'hsl' ? ['h', 's', 'l'].some(j => p.hsl[j].some(v => v)) : k === 'curves' ? curvesOn(p.curves) : p.split.hs > 0 || p.split.ss > 0} onClick={() => pick(k)} />)
    if (cat === 'reshape') return <>
      {LIQUIFY.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} onClick={() => pick(k)} />)}
      <span className="shrink-0 w-px h-10 bg-[var(--line)] mx-1 self-start mt-1" />
      {FREEZE.map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={mode !== 'photo'} onClick={() => pick(k)} />)}
    </>
    if (cat === 'hair') return <>
      <Tile id="nohair" label="None" icon="none" active={!p.hairAmt} onClick={() => edit(q => ({ ...q, hairAmt: 0 }))} disabled={!segOK} />
      {HAIR.map(([l, hx]) => <Tile key={hx} id={hx} label={l} active={!!p.hairAmt && p.hairHex === hx} disabled={!segOK} onClick={() => edit(q => ({ ...q, hairHex: hx, hairAmt: q.hairAmt || .8 }))}>
        <span className="w-8 h-8 rounded-full border border-white/20" style={{ background: hx }} /></Tile>)}
      <label className={`press shrink-0 w-[64px] flex flex-col items-center gap-1.5 ${segOK ? '' : 'opacity-30 pointer-events-none'}`}>
        <span className="w-12 h-12 rounded-full grid place-items-center bg-[var(--chip)]"><Icon name="palette" /></span><span className="text-[11px] text-[var(--mut)]">Custom</span>
        <input aria-label="Custom hair color" type="color" value={p.hairHex} className="sr-only" onChange={e => live(q => ({ ...q, hairHex: e.target.value, hairAmt: q.hairAmt || .8 }))} onBlur={() => commit()} />
      </label>
    </>
    if (cat === 'crop') return <>
      {Object.keys(RATIOS).map(r => <Tile key={r} id={r} label={r === 'original' ? 'Original' : r} active={p.ratio === r} onClick={() => { setItem(r); edit(q => ({ ...q, ratio: r })) }}>
        <span className="border-[1.6px] border-current rounded-[3px]" style={r === 'original' ? { width: 20, height: 16, borderStyle: 'dashed' } : { width: RATIOS[r] >= 1 ? 20 : 20 * RATIOS[r], height: RATIOS[r] >= 1 ? 20 / RATIOS[r] : 20 }} /></Tile>)}
      <span className="shrink-0 w-px h-10 bg-[var(--line)] mx-1 self-start mt-1" />
      <Tile id="rot90" label="Rotate 90°" icon="rotate" dot={p.rot90 > 0} onClick={() => edit(q => ({ ...q, rot90: (q.rot90 + 1) % 4 }), 'Rotated')} />
      <Tile id="flip" label="Flip" icon="flip" active={p.flip} onClick={() => edit(q => ({ ...q, flip: !q.flip }), 'Flipped')} />
    </>
    if (cat === 'motion') return MOTIONS.map(([k, l, id]) => <Tile key={k} id={k} label={l} icon={id === 0 ? 'none' : 'motion'} active={p.mot === id} onClick={() => { setItem(k); edit(q => ({ ...q, mot: id })) }} />)
    if (cat === 'video') return <>
      <Tile id="trimStart" label="Trim start" icon="scissors" active={item === 'trimStart'} onClick={() => pick('trimStart')} />
      <Tile id="trimEnd" label="Trim end" icon="scissors" active={item === 'trimEnd'} onClick={() => pick('trimEnd')} />
      <Tile id="speed" label="Speed" icon="speed" active={item === 'speed'} onClick={() => pick('speed')} />
      <Tile id="sound" label={muted ? 'Muted' : 'Sound'} icon={muted ? 'mute' : 'sound'} active={item === 'sound'} onClick={() => pick('sound', () => setMuted(m => !m))} />
    </>
    return null
  }
  // desktop: every slider of a category at once
  function sliderList() {
    if (cat === 'adjust') return <><button onClick={() => edit(q => ({ ...q, adj: { ...q.adj, ...autoVals() } }), 'Auto adjust')} className="press mb-2 h-8 px-3 rounded-full bg-[var(--chip)] text-[12px] flex items-center gap-1.5"><Icon name="wand" size={15} />Auto</button>
      {ADJUST.map(([k, l]) => <div key={k}>{adjSlider(k, l, { caption: l })}</div>)}</>
    if (cat === 'body') return bodyStatus() || <>{BODY.map(([k]) => <div key={k} title={BODY_HINT[k]}>{bodySlider(k)}</div>)}<Note>Guides appear while you drag. Background stays straight with Protect background on.</Note></>
    if (cat === 'face') return faceOK ? FACE.map(([k]) => <div key={k} title={FACE_HINT[k]}>{faceSlider(k)}</div>) : <Hint>No face found</Hint>
    if (cat === 'retouch') return <>{RETOUCH.filter(([k]) => !['auto', 'heal'].includes(k)).map(([k, l]) => <div key={k} title={RETOUCH_HINT[k]}>{adjSlider(k, l, { caption: l })}</div>)}
      <div className="flex gap-2 pt-2">{['auto', 'heal'].map(k => { const [, l, ic] = RETOUCH.find(x => x[0] === k); return <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={k === 'heal' ? mode !== 'photo' : !faceOK} onClick={() => pick(k, () => { if (k === 'auto') edit(q => ({ ...q, adj: { ...q.adj, smooth: .45 * .7, teeth: .35 * .7, eyesBright: .3 * .7, sharpen: .2 * .7, underEye: .4 * .7, shine: .3 * .7 } }), 'Auto retouch') })} /> })}</div>
      {item === 'heal' && controls()}</>
    if (cat === 'vasc') {
      if (!rend.current?.extra) return <Hint>This device's graphics chip is too limited for vascularity</Hint>
      return <>{VASC.slice(0, 4).map(([k, l]) => <div key={k} title={VASC_HINT[k]}>{adjSlider(k, l, { caption: l })}</div>)}
        <div className="flex gap-2 pt-2">{VASC.slice(4).map(([k, l, ic]) => <Tile key={k} id={k} label={l} icon={ic} active={item === k} disabled={mode !== 'photo'} onClick={() => pick(k)} />)}</div>
        {(item === 'vbrush' || item === 'verase') ? vbrushControls() : <Seg label="Vascularity area" value={p.vascMode} onChange={m => edit(q => ({ ...q, vascMode: m }))} items={[['auto', 'All skin (auto)'], ['brush', 'Painted areas']]} cls="mt-2" />}</>
    }
    if (cat === 'light') return !segOK ? <Hint>{mode === 'photo' ? 'Finding the person…' : 'Relight works on photos'}</Hint> : <>{adjSlider('relight', 'Key light', { caption: 'Key light' })}{adjSlider('rim', 'Rim light', { caption: 'Rim light' })}<div className="pt-2">{lightDir()}</div></>
    if (cat === 'background') return !segOK ? <Hint>Finding the person…</Hint> : BG.map(([k, l]) => <div key={k}>{adjSlider(k, l, { caption: l })}</div>)
    return null
  }
  const catTitle = cat === 'ai' ? 'AI Mode' : CATS.find(c => c[0] === cat)?.[1]
  const cats = CATS.filter(c => c[0] !== 'video' || mode === 'video')
  const resettable = cat && cat !== 'video' && cat !== 'ai' || (cat === 'ai' && aiPassOn)

  // ---------- AI panel ----------
  function aiPanel() {
    return <div className="flex flex-col gap-2">
      <div className={`flex gap-2 pb-1 ${wide ? 'flex-wrap' : 'overflow-x-auto no-scrollbar'}`}>
        {AI_RECIPES.map(r => <button key={r.id} aria-label={r.name} disabled={aiBusy || !has} onClick={() => runAI(r.id)}
          className={`press shrink-0 ${wide ? 'w-[calc(50%-4px)]' : 'w-[118px]'} text-left p-2.5 rounded-2xl border transition-colors disabled:opacity-50 ${aiPassOn === r.name ? 'border-[var(--acc)] bg-[#1b1f2e]' : 'border-[var(--line)] bg-[var(--chip)] hover:border-[#3a3a46]'}`}>
          <Icon name={r.icon} size={20} /><div className="text-[13px] font-medium mt-1.5 leading-tight">{r.name}</div><div className="text-[11px] text-[var(--mut)] leading-tight mt-0.5">{r.sub}</div></button>)}
      </div>
      {aiRun && <div data-testid="ai-status" className="flex items-center gap-2 text-[12px] text-[var(--acc)] fade-in">{aiRun.step}…<span className="dots"><i /><i /><i /></span></div>}
      {aiPassOn && !aiRun && <div className="fade-in">
        {S('AI Strength', aiAmt, setStrength, { min: 0, max: 1, def: 1, show: v => Math.round(v * 100) + '%', caption: wide ? 'Strength' : undefined, onCommit: () => commit('AI strength') })}
        <div className="flex items-center gap-2 -mt-1">
          <button aria-label="Hold to see before AI" onContextMenu={e => e.preventDefault()} onPointerDown={() => setAiPeek(true)} onPointerUp={() => setAiPeek(false)} onPointerLeave={() => setAiPeek(false)} onPointerCancel={() => setAiPeek(false)}
            className={`press h-8 px-3 rounded-full text-[12px] flex items-center gap-1.5 ${aiPeek ? 'bg-white text-black' : 'bg-[var(--chip)]'}`} style={{ touchAction: 'none' }}><Icon name="compare" size={15} />Hold: before</button>
          <button onClick={() => switchMode(false)} className="press h-8 px-3 rounded-full text-[12px] bg-[var(--chip)]">Fine-tune on sliders</button>
        </div>
      </div>}
      <div className="h-px bg-[var(--line)] my-1" />
      <div data-testid="ai-log" data-count={aiN} className={`${wide ? 'max-h-[38vh]' : 'max-h-32'} overflow-y-auto no-scrollbar flex flex-col gap-2`} aria-live="polite">
        {!aiLog.length && <div className="text-[12px] text-[var(--mut)]">Or just tell me what to change — I'll ask if I need details. Everything runs on your device.</div>}
        {aiLog.map((m, i) => <div key={i} className="fade-in"><div className="ml-auto w-fit max-w-[85%] px-3 py-1.5 rounded-2xl rounded-br-md bg-white text-black text-[13px]">{m.q}</div>
          {m.pending ? <div data-testid="ai-thinking" className="mt-1 w-fit px-3 py-1.5 rounded-2xl rounded-bl-md bg-[var(--chip)] text-[13px] text-[var(--mut)] flex items-center gap-2">{m.a}<span className="dots"><i /><i /><i /></span></div>
            : <div data-testid="ai-reply" className="mt-1 w-fit max-w-[90%] px-3 py-1.5 rounded-2xl rounded-bl-md bg-[var(--chip)] text-[13px]">{m.a}</div>}</div>)}
      </div>
      <div className={`flex gap-2 ${wide ? 'flex-wrap' : 'overflow-x-auto no-scrollbar'}`}>
        {aiAsk ? aiAsk.options.map(([label, say]) => <button key={label} disabled={aiBusy} onClick={() => submitAI(say, { label })} className="press shrink-0 px-3 h-8 rounded-full bg-white text-black text-[12px] font-medium disabled:opacity-40">{label}</button>)
          : aiFollow ? aiFollow.map(([label, say, o]) => <button key={label} disabled={aiBusy} onClick={() => submitAI(say || '', o || { label })} className="press shrink-0 px-3 h-8 rounded-full bg-[#2a2a33] text-[12px] text-white disabled:opacity-40">{label}</button>)
          : AI_SUGGEST.map(x => <button key={x} disabled={aiBusy} onClick={() => submitAI(x)} className="press shrink-0 px-3 h-8 rounded-full bg-[var(--chip)] text-[12px] text-[#d1d1d6] disabled:opacity-40">{x}</button>)}
      </div>
      <form className="flex items-center gap-2 pb-1" onSubmit={e => { e.preventDefault(); submitAI(aiText) }}>
        <input ref={aiIn} aria-label="Ask AI" value={aiText} onChange={e => setAiText(e.target.value)} placeholder={aiAsk ? 'Or type your answer…' : 'e.g. bigger arms and more veins'} enterKeyHint="send"
          className="flex-1 min-w-0 h-10 px-4 rounded-full bg-[var(--chip)] text-[14px] outline-none placeholder:text-[#5f5f6b]" style={{ userSelect: 'text', WebkitUserSelect: 'text' }} />
        <button aria-label="Send" disabled={!aiText.trim() || aiBusy} className="press w-10 h-10 rounded-full bg-white text-black grid place-items-center disabled:opacity-30"><Icon name="send" size={18} /></button>
      </form>
    </div>
  }

  // ---------- overlays on the photo: body guides, split curtain ----------
  function overlays() {
    if (!has || !cv.current || !mainEl.current) return null
    const c = cv.current.getBoundingClientRect(), m = mainEl.current.getBoundingClientRect(), R = rend.current
    const out = []
    if (guide && cat === 'body' && poseRef.current && mode === 'photo') {
      const P = poseRef.current, [w, h] = srcWH(), to = i => { const [nx, ny] = R.unmapPoint(P[i].x * w, P[i].y * h); return [c.left - m.left + nx * c.width, c.top - m.top + ny * c.height] }
      const vis = i => (P[i]?.visibility ?? 1) > .35, mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      if (vis(11) && vis(12)) {
        const sL = to(11), sR = to(12), sm = mid(sL, sR), sw = Math.hypot(sL[0] - sR[0], sL[1] - sR[1]), hm = vis(23) && vis(24) ? mid(to(23), to(24)) : [sm[0], sm[1] + 1.4 * sw]
        const lines = [['Shoulders', sm], ['Waist', [sm[0] + (hm[0] - sm[0]) * .78, sm[1] + (hm[1] - sm[1]) * .78]], ['Hips', hm]]
        if (vis(25) && vis(26)) lines.push(['Knees', mid(to(25), to(26))]); if (vis(27) && vis(28)) lines.push(['Ankles', mid(to(27), to(28))])
        const top = vis(0) ? to(0)[1] - .4 * sw : sm[1] - .8 * sw, bot = lines[lines.length - 1][1][1]
        out.push(<svg key="g" data-testid="body-guides" className="absolute inset-0 w-full h-full pointer-events-none fade-in" aria-hidden="true">
          <line x1={(sm[0] + hm[0]) / 2} y1={top} x2={(sm[0] + hm[0]) / 2} y2={bot + .2 * sw} stroke="rgba(124,156,255,.55)" strokeDasharray="4 5" />
          {lines.map(([l, [x, y]]) => <g key={l}><line x1={x - 1.2 * sw} y1={y} x2={x + 1.2 * sw} y2={y} stroke="rgba(255,255,255,.45)" strokeDasharray="6 6" /><text x={x + 1.2 * sw + 6} y={y + 4} fill="rgba(255,255,255,.7)" fontSize="11">{l}</text></g>)}
        </svg>)
      }
    }
    if (split) {
      const x = c.left - m.left + splitX * c.width, top = Math.max(0, c.top - m.top), hgt = Math.min(m.height, c.bottom - m.top) - top
      const dragSplit = e => { e.preventDefault(); e.currentTarget.setPointerCapture?.(e.pointerId); const mv = ev => setSplitX(clampN((ev.clientX - cv.current.getBoundingClientRect().left) / cv.current.getBoundingClientRect().width, .02, .98)); const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up) }; addEventListener('pointermove', mv); addEventListener('pointerup', up) }
      out.push(<div key="s" data-testid="split-line" className="absolute w-0.5 bg-white/90 shadow-[0_0_0_1px_rgba(0,0,0,.3)]" style={{ left: x - 1, top, height: hgt }}>
        <button aria-label="Drag to compare" onPointerDown={dragSplit} className="absolute top-1/2 -left-[15px] -translate-y-1/2 w-8 h-8 rounded-full bg-white text-black grid place-items-center shadow-lg" style={{ touchAction: 'none', cursor: 'ew-resize' }}><Icon name="split" size={16} /></button>
        <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/60 text-[11px] whitespace-nowrap">Before</span><span className="absolute top-2 left-2 px-2 py-0.5 rounded bg-black/60 text-[11px] whitespace-nowrap">After</span>
      </div>)
    }
    return out
  }

  // test / debug hook (read-only helpers + a synchronous draw for timing)
  if (typeof window !== 'undefined') window.__studio = { src: () => rend.current?.srcSize(), crop: () => rend.current?.lastCrop(), canvas: () => [cv.current.width, cv.current.height], draw: sc => { drawFrame(sc); dirty.current = true }, noise: v => { rend.current.setNoise(v ?? noiseLv.current); dirty.current = true }, params: () => pRef.current, pose: () => poseRef.current, set: fn => edit(fn), hist: () => hist.current.map(e => e.label), extra: () => rend.current?.extra, vm: () => { const c = vmC.current; if (!c) return null; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let s = 0, m = 0; for (let i = 0; i < d.length; i += 4) { s += d[i]; m = Math.max(m, d[i]) } return { sum: s, max: m } } }

  // ---------- layout pieces ----------
  const panelBody = () => cat === 'ai' ? aiPanel() : <>
    {wide && sliderList() ? <div className="px-1">{sliderList()}</div> : <>
      <div className={wide ? 'flex flex-wrap gap-x-1 gap-y-3 pb-2' : 'flex overflow-x-auto no-scrollbar gap-1 px-3 pt-1 pb-2 order-2'}>{items()}</div>
      <div className={wide ? 'pt-1' : 'px-5 pt-2 min-h-[52px] order-1'}>{controls()}</div></>}
    {cat === 'reshape' && liqMode && <div className={`flex ${wide ? '' : 'justify-center pb-1 order-3'}`}><button onClick={resetLiq} className="press text-[12px] text-[var(--mut)] px-3 py-1">Reset liquify</button></div>}
  </>
  const protectSwitch = (cat === 'reshape' || cat === 'body' || cat === 'face') && <div className={`flex ${wide ? 'pb-2' : 'justify-end px-4 pt-1'}`}>
    <button role="switch" aria-checked={protectOn} aria-label="Protect background" disabled={!segOK || mode !== 'photo'} onClick={() => edit(q => ({ ...q, protect: !q.protect }))}
      className="press flex items-center gap-2 text-[12px] text-[#d1d1d6] disabled:opacity-35">
      <Icon name="shield" size={16} />{mode !== 'photo' ? 'Protect background (photos)' : !segOK ? 'Protect background…' : 'Protect background'}
      <span className={`w-8 h-[18px] rounded-full p-0.5 transition-colors ${protectOn ? 'bg-[var(--acc)]' : 'bg-[#3a3a44]'}`}><span className={`block w-3.5 h-3.5 rounded-full bg-white transition-transform ${protectOn ? 'translate-x-3.5' : ''}`} /></span>
    </button>
  </div>
  const modeSwitch = <Seg label="Editing mode" value={aiMode ? 'ai' : 'studio'} onChange={v => switchMode(v === 'ai')} items={[['studio', 'Studio'], ['ai', 'AI Mode']]} cls={wide ? 'w-[220px]' : 'w-full max-w-[320px] mx-auto'} />
  const compareBtn = (cls = '') => <button aria-label="Hold to compare" title="Hold to see the original (\)" onContextMenu={e => e.preventDefault()}
    onPointerDown={() => setCompare(true)} onPointerUp={() => setCompare(false)} onPointerLeave={() => setCompare(false)} onPointerCancel={() => setCompare(false)}
    className={`press w-10 h-10 rounded-full grid place-items-center ${compare ? 'bg-white text-black' : 'bg-[var(--chip)]/90 hover:bg-[#2a2a33]'} ${cls}`} style={{ touchAction: 'none' }}><Icon name="compare" size={20} /></button>
  const splitBtn = (cls = '') => <button aria-label="Split view" aria-pressed={split} title="Draggable before / after curtain" onClick={() => setSplit(s => !s)}
    className={`press w-10 h-10 rounded-full grid place-items-center ${split ? 'bg-white text-black' : 'bg-[var(--chip)]/90 hover:bg-[#2a2a33]'} ${cls}`}><Icon name="split" size={20} /></button>

  return (
    <div className="h-full flex flex-col bg-[var(--bg)] text-white" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); load(e.dataTransfer.files[0]) }}>
      <input ref={fileIn} type="file" accept="image/*,video/*" hidden onChange={e => { load(e.target.files[0]); e.target.value = '' }} />
      {/* top bar */}
      <header className={`shrink-0 flex items-center gap-1 px-2 ${wide ? 'h-14 border-b border-[var(--line)] bg-[var(--panel)]' : 'h-12'}`} style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <IconBtn icon={has ? 'close' : 'plus'} label={has ? 'New photo' : 'Open photo'} onClick={() => fileIn.current.click()} />
        {wide && <span className="text-[14px] font-semibold tracking-tight mr-3">MyHypic</span>}
        <div className={`flex gap-0.5 ${wide ? '' : 'flex-1 justify-center'}`}>
          {has && <><button aria-label="Undo" title={undoLbl[0] ? 'Undo ' + undoLbl[0] : 'Undo'} disabled={!canUndo[0]} onClick={undoAct} className="press w-10 h-10 grid place-items-center rounded-full disabled:opacity-25 hover:bg-white/5"><Icon name="undo" /></button>
            <button aria-label="Redo" title={undoLbl[1] ? 'Redo ' + undoLbl[1] : 'Redo'} disabled={!canUndo[1]} onClick={redoAct} className="press w-10 h-10 grid place-items-center rounded-full disabled:opacity-25 hover:bg-white/5"><Icon name="redo" /></button>
            <IconBtn icon="reset" label="Reset all" onClick={() => setConfirmAll(true)} disabled={!canUndo[0] && JSON.stringify(p) === JSON.stringify(PARAMS0)} /></>}
        </div>
        {wide && has && <>
          <div className="flex-1 flex justify-center">{modeSwitch}</div>
          {compareBtn()}{splitBtn()}
          <div className="flex items-center gap-0.5 mx-2 px-1 h-9 rounded-full bg-[var(--chip)]">
            <IconBtn icon="zoomout" label="Zoom out" size={18} cls="!w-8 !h-8" onClick={() => zoomBy(1 / 1.25)} />
            <button aria-label="Zoom level" title="Click: 100% / Fit" onClick={() => view.z > 1.01 ? applyView({ z: 1, x: 0, y: 0 }) : zoom100()} className="press w-14 text-[12px] tabular-nums">{pct}%</button>
            <IconBtn icon="zoomin" label="Zoom in" size={18} cls="!w-8 !h-8" onClick={() => zoomBy(1.25)} />
            <button onClick={() => applyView({ z: 1, x: 0, y: 0 })} className="press px-2 text-[12px] text-[var(--mut)] hover:text-white">Fit</button>
          </div>
          <IconBtn icon="keyboard" label="Keyboard shortcuts" onClick={() => setKeysOpen(true)} />
        </>}
        {busy ? <span className="rec text-[13px] text-[#ff453a] px-3">● Exporting</span>
          : <button aria-label="Save" disabled={!has} onClick={() => { commit(); setSheet(true) }} className="press h-8 px-4 rounded-full bg-white text-black text-[13px] font-semibold flex items-center gap-1.5 disabled:opacity-30 ml-1"><Icon name="download" size={16} />{wide ? 'Export' : 'Save'}</button>}
      </header>

      <div className="flex-1 min-h-0 flex">
        {/* photo */}
        <main ref={mainEl} className="flex-1 min-w-0 relative overflow-hidden" onDoubleClick={e => { if (!tool && e.target === cv.current) applyView({ z: 1, x: 0, y: 0 }) }}>
          {!has && <div className="absolute inset-0 grid place-items-center p-6 fade-in">
            <div className="flex flex-col items-center gap-3 w-full max-w-sm">
              <button onClick={() => fileIn.current.click()} className="press w-full aspect-[4/3] max-h-64 rounded-3xl bg-[var(--panel)] border border-dashed border-[#33333d] flex flex-col items-center justify-center gap-3">
                <span className="w-14 h-14 rounded-full bg-white text-black grid place-items-center"><Icon name="plus" size={26} /></span>
                <span className="text-[15px] font-medium">Open a photo or video</span>
                <span className="text-[12px] text-[var(--mut)] text-center px-6">{PHONE ? 'Everything stays on your device' : 'Drop a file here or paste with Ctrl/⌘ + V — everything stays on your device'}</span>
              </button>
              {draft && <button onClick={() => load(draft.file, draft)} className="press w-full p-3 rounded-2xl bg-[var(--panel)] border border-[var(--line)] flex items-center gap-3 text-left">
                <span className="w-10 h-10 rounded-full bg-[var(--chip)] grid place-items-center"><Icon name="undo" size={18} /></span>
                <span><span className="block text-[14px] font-medium">Continue last edit</span><span className="block text-[12px] text-[var(--mut)]">{draft.name} · {new Date(draft.t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}</span></span>
              </button>}
              {draft && <button onClick={() => { clearDraft(); setDraft(null) }} className="text-[12px] text-[var(--mut)]">Discard saved edit</button>}
            </div>
          </div>}
          <canvas ref={cv} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={e => e.pointerType === 'mouse' && !drag.current && hideRing()}
            className="absolute inset-0 m-auto"
            style={{ touchAction: 'none', cursor: tool ? 'none' : view.z > 1 ? 'grab' : 'default', visibility: has ? 'visible' : 'hidden', transform: `translate(${view.x}px, ${view.y}px) scale(${view.z})`, willChange: 'transform' }} />
          {overlays()}
          {aiRun && <div className="shimmer" data-testid="ai-shimmer" />}
          <div ref={ringEl} data-testid="brush-ring" className="pointer-events-none absolute rounded-full border-[1.5px] border-white shadow-[0_0_0_1px_rgba(0,0,0,.35)]" style={{ display: 'none' }} />
          {toast && <div role="status" className="absolute top-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-[#1c1c22]/95 border border-[var(--line)] text-[12px] max-w-[90%] text-center fade-in z-10">{toast}</div>}
          {aiRun && <div className="absolute bottom-3 left-1/2 -translate-x-1/2 px-3 py-1.5 rounded-full bg-[#1c1c22]/95 border border-[var(--line)] text-[12px] flex items-center gap-2 fade-in">{aiRun.step}…<span className="dots"><i /><i /><i /></span></div>}
          {has && !wide && view.z > 1 && <button onClick={() => applyView({ z: 1, x: 0, y: 0 })} className="press absolute top-3 right-3 px-3 py-1.5 rounded-full text-[12px] bg-[var(--chip)]/95 fade-in tabular-nums">{pct}% · Fit</button>}
          {has && !wide && <div className="absolute bottom-3 right-3 flex flex-col gap-2">{splitBtn()}{compareBtn()}</div>}
          {restoring && <div className="absolute inset-0 grid place-items-center bg-black/60 text-[13px] fade-in">Restoring…</div>}
        </main>

        {/* desktop inspector */}
        {wide && has && <aside className="shrink-0 flex border-l border-[var(--line)] bg-[var(--panel)]">
          <nav aria-label="Tools" className="w-[76px] shrink-0 flex flex-col items-center gap-0.5 py-2 overflow-y-auto no-scrollbar border-r border-[var(--line)]">
            <button aria-label="AI" onClick={() => switchMode(true)} className={`press w-[64px] py-2 rounded-xl flex flex-col items-center gap-1 ${cat === 'ai' ? 'bg-[#1b1f2e] text-[var(--acc)]' : 'text-[#c7c7cf] hover:bg-white/5'}`}><Icon name="ai" size={20} /><span className="text-[10.5px]">AI</span></button>
            <span className="w-8 h-px bg-[var(--line)] my-1" />
            {cats.map(([k, l, ic]) => <button key={k} aria-label={l} onClick={() => { setAiMode(false); openCat(k) }} className={`press w-[64px] py-2 rounded-xl flex flex-col items-center gap-1 ${cat === k ? 'bg-white/10 text-white' : 'text-[#c7c7cf] hover:bg-white/5'}`}><Icon name={ic} size={20} /><span className="text-[10.5px] leading-tight text-center">{l}</span></button>)}
            <span className="flex-1" />
            <IconBtn icon="panel" label={collapsed ? 'Show panel' : 'Hide panel'} onClick={() => setCollapsed(c => !c)} />
          </nav>
          {!collapsed && cat && <section className="w-[320px] flex flex-col min-h-0">
            <div className="h-12 shrink-0 flex items-center px-4 border-b border-[var(--line)]">
              <span className="text-[14px] font-semibold flex-1">{catTitle}</span>
              {resettable && <button onClick={() => resetCat(cat)} className="press text-[12px] text-[var(--mut)] hover:text-white px-2 py-1">Reset</button>}
            </div>
            <div key={cat} className="flex-1 overflow-y-auto panel-scroll px-4 py-3 fade-in">{protectSwitch}{panelBody()}</div>
          </section>}
        </aside>}
      </div>

      {/* video transport */}
      {has && mode === 'video' && <div className="shrink-0 flex items-center gap-3 px-4 h-11">
        <button aria-label="Play/Pause" onClick={togglePlay} className="press w-8 h-8 grid place-items-center"><Icon name={playing ? 'pause' : 'play'} size={18} /></button>
        <input aria-label="Seek" type="range" className="hs flex-1" min={trim[0]} max={trim[1]} step=".01" value={Math.min(Math.max(vt, trim[0]), trim[1])}
          style={{ '--a': '0%', '--b': `${(Math.min(Math.max(vt, trim[0]), trim[1]) - trim[0]) / Math.max(.01, trim[1] - trim[0]) * 100}%` }}
          onChange={e => { vid.current.currentTime = +e.target.value; setVt(+e.target.value) }} />
        <span className="text-[11px] text-[var(--mut)] tabular-nums">{fmt(vt)} / {fmt(vd)}</span>
      </div>}

      {/* phone: bottom bar and slide-up drawer */}
      {!wide && <footer className="shrink-0 bg-[var(--bg)]" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        {has && !cat && <div className="fade-in">
          <div className="px-4 pt-2">{modeSwitch}</div>
          <nav aria-label="Tools" className="flex overflow-x-auto no-scrollbar px-2 py-3 gap-1 justify-start">
            {cats.map(([k, l, ic]) => <button key={k} aria-label={l} onClick={() => openCat(k)} className="press shrink-0 w-[68px] flex flex-col items-center gap-1.5 text-[#d1d1d6]">
              <Icon name={ic} size={24} /><span className="text-[11px]">{l}</span></button>)}
          </nav>
        </div>}
        {has && cat && <div key={cat} className="sheet-in max-w-2xl mx-auto rounded-t-2xl bg-[var(--panel)] border-t border-[var(--line)]">
          {cat === 'ai' && <div className="px-4 pt-3">{modeSwitch}</div>}
          {protectSwitch}
          {cat === 'ai' ? <div className="px-4 pt-3">{aiPanel()}</div> : <div className="flex flex-col">{panelBody()}</div>}
          <div className="flex items-center h-12 px-2 border-t border-[var(--line)]">
            <IconBtn icon="close" label="Cancel" onClick={() => closeCat(false)} />
            <span className="flex-1 text-center text-[14px] font-medium">{catTitle}{resettable && <button onClick={() => resetCat(cat)} className="press ml-2 text-[12px] font-normal text-[var(--mut)] px-2 py-1">Reset</button>}</span>
            <IconBtn icon="check" label="Apply" onClick={() => closeCat(true)} />
          </div>
        </div>}
      </footer>}

      {/* export window */}
      {sheet && <div className="fixed inset-0 z-20 bg-black/55 fade-in grid items-end sm:items-center justify-items-center" onClick={() => setSheet(false)}>
        <div role="dialog" aria-label="Export" className="w-full max-w-md bg-[var(--panel)] border border-[var(--line)] rounded-t-2xl sm:rounded-2xl p-4 sheet-in" style={{ paddingBottom: 'calc(env(safe-area-inset-bottom) + 12px)' }} onClick={e => e.stopPropagation()}>
          <div className="flex items-center mb-3"><span className="text-[15px] font-semibold flex-1">Export</span><IconBtn icon="close" label="Close" onClick={() => setSheet(false)} /></div>
          {mode === 'photo' && <div className="flex flex-col gap-3">
            <Seg label="Format" value={ex.fmt} onChange={v => setEx(o => ({ ...o, fmt: v }))} items={[['image/jpeg', 'JPEG'], ['image/png', 'PNG'], ['image/webp', 'WebP']]} />
            {ex.fmt !== 'image/png' && <HSlider label="Quality" value={ex.q} onChange={v => setEx(o => ({ ...o, q: v }))} min={.01} max={1} def={.92} caption="Quality" show={v => Math.round(v * 100) + '%'} />}
            <Seg label="Size" value={ex.size} onChange={v => setEx(o => ({ ...o, size: v }))} items={[['orig', 'Original'], ['2048', '2048 px'], ['1080', '1080 px']]} />
            <label className="flex items-center gap-2 text-[12px] text-[var(--mut)]">File name<input aria-label="File name" value={ex.name} onChange={e => setEx(o => ({ ...o, name: e.target.value }))} className="flex-1 h-9 px-3 rounded-lg bg-[var(--chip)] text-white text-[13px] outline-none" style={{ userSelect: 'text', WebkitUserSelect: 'text' }} /><span>.{extOf(ex.fmt)}</span></label>
            <div data-testid="export-est" className="text-[12px] text-[var(--mut)] tabular-nums h-4">{est ? `${est.w} × ${est.h} px · ≈ ${est.size > 1e6 ? (est.size / 1e6).toFixed(1) + ' MB' : Math.round(est.size / 1e3) + ' KB'}${est.type !== ex.fmt ? ` · saved as ${extOf(est.type).toUpperCase()} on this browser` : ''}` : 'Estimating size…'}</div>
            <div className="flex gap-2">
              <button onClick={copyImage} className="press h-11 px-4 rounded-xl bg-[var(--chip)] text-[14px] flex items-center gap-2"><Icon name="copy" size={18} />Copy</button>
              <button onClick={save} className="press flex-1 h-11 rounded-xl bg-white text-black text-[14px] font-semibold">Save photo</button>
            </div>
            {p.mot > 0 && <button onClick={exportClip} className="press h-11 rounded-xl bg-[var(--chip)] text-[14px]">Export motion clip · {dur}s</button>}
          </div>}
          {mode === 'video' && <button onClick={exportClip} className="press w-full h-11 rounded-xl bg-white text-black text-[14px] font-semibold">Export video</button>}
        </div>
      </div>}
      {/* keyboard shortcuts */}
      {keysOpen && <div className="fixed inset-0 z-30 bg-black/55 grid place-items-center fade-in" onClick={() => setKeysOpen(false)}>
        <div role="dialog" aria-label="Keyboard shortcuts" className="w-[min(92vw,420px)] bg-[var(--panel)] border border-[var(--line)] rounded-2xl p-5" onClick={e => e.stopPropagation()}>
          <div className="text-[15px] font-semibold mb-3">Keyboard shortcuts</div>
          {SHORTCUTS.map(([k, d]) => <div key={k} className="flex justify-between py-1.5 text-[13px] border-b border-[var(--line)] last:border-0"><span className="text-[var(--mut)]">{d}</span><kbd>{k}</kbd></div>)}
        </div>
      </div>}
      {confirmAll && <div className="fixed inset-0 z-30 bg-black/55 grid place-items-center fade-in" onClick={() => setConfirmAll(false)}>
        <div role="dialog" aria-label="Reset all" className="w-[min(92vw,360px)] bg-[var(--panel)] border border-[var(--line)] rounded-2xl p-5" onClick={e => e.stopPropagation()}>
          <div className="text-[15px] font-semibold">Reset all edits?</div>
          <div className="text-[13px] text-[var(--mut)] mt-1">Sliders, reshape, presets and painted masks go back to the original. Blemish fixes stay. You can undo this.</div>
          <div className="flex gap-2 mt-4"><button onClick={() => setConfirmAll(false)} className="press flex-1 h-10 rounded-xl bg-[var(--chip)] text-[14px]">Cancel</button><button onClick={resetAll} className="press flex-1 h-10 rounded-xl bg-white text-black text-[14px] font-semibold">Reset all</button></div>
        </div>
      </div>}
    </div>
  )
}
