// Studio foundation: look library, stacking, prompt/parameter compiler, and the studio state machine.
export const COLOR_KEYS = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks', 'dehaze', 'warmth', 'tint', 'vibrance', 'saturation', 'fade', 'sharpen', 'vignette', 'grain'] as const
export type ColorKey = (typeof COLOR_KEYS)[number]
export type Adjust = Record<ColorKey, number>
export type Genre = 'editorial' | 'neon' | 'film' | 'surreal' | 'product' | 'social'
export type Mood = 'neutral' | 'warm' | 'cool' | 'moody' | 'dreamy'
export type LightDir = 'front' | 'left' | 'right' | 'back' | 'top'
export type Framing = 'close-up' | 'portrait' | 'full-body' | 'wide'

export interface Look {
  id: string; name: string; genre: Genre; cat?: string
  delta: Partial<Adjust>              // what the on-device renderer does
  identityRisk: 0 | 1 | 2 | 3         // how far a generative backend may drift from the subject
  prompt: { style: string; lighting: string; lens: string; texture: string }
  avoid?: string
}
const L = (id: string, name: string, genre: Genre, identityRisk: Look['identityRisk'], delta: Partial<Adjust>, style: string, lighting: string, lens: string, texture: string, avoid?: string): Look =>
  ({ id, name, genre, identityRisk, delta, prompt: { style, lighting, lens, texture }, avoid })

export const LOOKS: readonly Look[] = [
  L('editorial-flash', 'Editorial Flash', 'editorial', 1, { contrast: .3, highlights: -.2, shadows: -.1, saturation: .1, sharpen: .3, vignette: .15 }, 'high-fashion editorial campaign', 'hard direct flash, crisp shadows', '50mm portrait lens', 'sharp skin detail', 'flat lighting'),
  L('neon-nights', 'Neon Nights', 'neon', 2, { exposure: -.15, contrast: .25, tint: .35, warmth: -.25, vibrance: .4, vignette: .35 }, 'cyberpunk night city', 'magenta and cyan neon rim light', '35mm wide aperture', 'wet reflective surfaces', 'daylight'),
  L('clean-film', 'Clean Film', 'film', 0, { exposure: .05, contrast: .1, highlights: -.2, shadows: .15, warmth: .08, vibrance: .1, grain: .25 }, 'clean 35mm film photograph', 'soft natural light', '35mm prime', 'fine film grain'),
  L('halation-glow', 'Halation Glow', 'film', 1, { exposure: .1, contrast: .05, highlights: .2, warmth: .2, fade: .2, grain: .45, vignette: .2 }, 'cinematic film still with halation', 'warm highlights bleeding red', 'vintage anamorphic lens', 'heavy grain and soft bloom'),
  L('dream-haze', 'Dream Haze', 'surreal', 2, { exposure: .15, contrast: -.2, highlights: -.1, shadows: .25, tint: .15, saturation: -.05, fade: .3 }, 'surreal dreamlike fantasy', 'diffused pastel glow', 'soft-focus lens', 'misty atmosphere', 'harsh contrast'),
  L('product-spot', 'Product Spotlight', 'product', 0, { exposure: .1, contrast: .35, highlights: .1, shadows: -.25, sharpen: .4, vignette: .4 }, 'premium product hero shot', 'single dramatic spotlight on dark backdrop', '85mm macro', 'crisp specular highlights'),
  L('punchy-social', 'Punchy Social', 'social', 1, { contrast: .2, vibrance: .5, saturation: .2, sharpen: .25 }, 'bold social-media ready color', 'bright even daylight', 'phone wide lens', 'vivid saturated color'),
  L('golden-hour', 'Golden Hour', 'editorial', 1, { exposure: .1, contrast: .1, highlights: -.15, warmth: .5, tint: .1, vibrance: .25, vignette: .15, grain: .1 }, 'golden hour portrait', 'low warm sun, long soft shadows', '85mm portrait lens', 'warm glow'),
  L('moody-vintage', 'Moody Vintage', 'film', 1, { exposure: -.1, contrast: .2, highlights: -.3, shadows: .1, warmth: .15, tint: -.1, saturation: -.2, fade: .25, vignette: .35, grain: .5 }, 'moody vintage photograph', 'dim low-key light', '50mm vintage lens', 'faded colors, heavy grain'),
  L('noir', 'Noir', 'editorial', 1, { contrast: .4, saturation: -1, vignette: .3, grain: .3 }, 'black-and-white film noir', 'high-contrast chiaroscuro', '40mm lens', 'silver gelatin grain', 'color'),
  // portrait & physique presets
  L('clean-portrait', 'Clean Portrait', 'social', 0, { exposure: .06, contrast: .06, highlights: -.18, shadows: .14, whites: .08, vibrance: .12, warmth: .04, sharpen: .1 }, 'clean natural portrait', 'soft window light', '85mm portrait lens', 'true-to-life skin'),
  L('soft-skin', 'Soft Skin', 'social', 0, { exposure: .08, contrast: -.08, highlights: -.22, shadows: .18, warmth: .06, tint: .04, vibrance: .08, fade: .06 }, 'soft beauty portrait', 'large diffused key light', '85mm lens', 'smooth even tones'),
  L('bright-airy', 'Bright & Airy', 'social', 0, { exposure: .18, contrast: -.06, highlights: -.25, shadows: .25, whites: .12, saturation: -.06, warmth: .03 }, 'bright airy lifestyle photo', 'high-key daylight', '35mm lens', 'light pastel tones'),
  L('gym-contrast', 'Gym Contrast', 'editorial', 0, { contrast: .28, highlights: -.2, shadows: -.08, whites: .1, blacks: -.18, dehaze: .15, saturation: -.12, sharpen: .25, vignette: .2 }, 'high-contrast fitness photo', 'hard overhead gym light', '50mm lens', 'crisp muscle detail'),
  L('gym-gritty', 'Gritty', 'editorial', 1, { exposure: -.05, contrast: .35, highlights: -.3, blacks: -.22, dehaze: .25, saturation: -.3, warmth: .05, sharpen: .35, vignette: .3, grain: .2 }, 'gritty bodybuilding poster', 'dramatic top light', '35mm lens', 'gritty detail'),
  L('bronze', 'Bronze', 'editorial', 1, { contrast: .2, highlights: -.15, blacks: -.1, warmth: .28, tint: .05, vibrance: .18, sharpen: .2, vignette: .15 }, 'bronzed physique shot', 'warm key light', '85mm lens', 'warm glowing skin'),
  L('silver', 'Silver', 'editorial', 0, { contrast: .15, highlights: -.1, shadows: .1, whites: .1, saturation: -1, grain: .15 }, 'soft black-and-white portrait', 'soft light', '50mm lens', 'fine grain', 'color'),
  L('high-key-bw', 'High-key B&W', 'editorial', 0, { exposure: .15, contrast: .1, highlights: -.1, shadows: .25, whites: .15, saturation: -1 }, 'bright black-and-white portrait', 'high-key light', '85mm lens', 'clean tones', 'color'),
]
const CATS: Record<string, string> = {
  'clean-portrait': 'Portrait', 'soft-skin': 'Portrait', 'bright-airy': 'Portrait', 'punchy-social': 'Portrait',
  'gym-contrast': 'Gym', 'gym-gritty': 'Gym', 'bronze': 'Gym', 'product-spot': 'Gym',
  'clean-film': 'Film', 'halation-glow': 'Film', 'moody-vintage': 'Film',
  'editorial-flash': 'Editorial', 'golden-hour': 'Editorial',
  'neon-nights': 'Moody', 'dream-haze': 'Moody',
  'noir': 'B&W', 'silver': 'B&W', 'high-key-bw': 'B&W',
}
for (const l of LOOKS) l.cat = CATS[l.id] || 'Editorial'
export const LOOK_CATS = ['Portrait', 'Gym', 'Film', 'Editorial', 'Moody', 'B&W']

const UNIPOLAR: ReadonlySet<ColorKey> = new Set<ColorKey>(['fade', 'sharpen', 'vignette', 'grain'])
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
export interface Weighted { id: string; weight: number }

/** Stack looks on top of the user's own sliders (non-destructive); returns color values clamped to valid ranges. */
export function applyLooks(base: Adjust, stack: readonly Weighted[], strength: number): Adjust {
  const out = { ...base }
  for (const { id, weight } of stack) {
    const look = LOOKS.find(l => l.id === id)
    if (!look) continue
    for (const k of COLOR_KEYS) { const d = look.delta[k]; if (d !== undefined) out[k] += d * weight * strength }
  }
  for (const k of COLOR_KEYS) out[k] = clamp(out[k], UNIPOLAR.has(k) ? 0 : -1, 1)
  return out
}

export interface StudioRequest {
  looks: readonly Weighted[]; strength: number; identityLock: number   // strength 0..1.5, lock 0..1
  mood?: Mood; light?: LightDir; framing?: Framing; note?: string; aspect: string; seed?: number
}
export interface CompiledRequest {
  prompt: string; negativePrompt: string
  params: { strength: number; guidance: number; identityLock: number; aspect: string; seed: number; maxSide: number }
}
const fnv = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) } return h >>> 0 }
const LIGHT: Record<LightDir, string> = { front: 'frontal soft light', left: 'key light from the left', right: 'key light from the right', back: 'strong backlight and rim light', top: 'overhead top light' }

/** Deterministic: the same request always compiles to the same prompt, parameters and seed. */
export function compilePrompt(r: StudioRequest): CompiledRequest {
  const picked = [...r.looks].sort((a, b) => b.weight - a.weight || a.id.localeCompare(b.id))
    .map(w => LOOKS.find(l => l.id === w.id)).filter((l): l is Look => !!l)
  const lock = clamp(r.identityLock, 0, 1)
  const identity = lock >= .75 ? "preserve the subject's face, identity, proportions and pose exactly"
    : lock >= .4 ? 'keep the subject clearly recognizable' : 'allow creative reinterpretation of the subject'
  const note = (r.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 300)
  const parts = [
    picked.map(l => l.prompt.style).join(', ') || 'natural photograph',
    r.light ? LIGHT[r.light] : picked[0]?.prompt.lighting,
    picked[0]?.prompt.lens, picked.map(l => l.prompt.texture).join(', '),
    r.mood && r.mood !== 'neutral' ? `${r.mood} mood` : '', r.framing ? `${r.framing} framing` : '', identity, note,
  ].filter(Boolean)
  const risk = Math.max(0, ...picked.map(l => l.identityRisk)) / 3
  const strength = Math.round(clamp(r.strength * (1 - .6 * lock * risk), 0, 1.5) * 100) / 100
  return {
    prompt: parts.join('. '),
    negativePrompt: ['blurry', 'deformed face', 'extra fingers', 'watermark', ...picked.flatMap(l => (l.avoid ? [l.avoid] : []))].join(', '),
    params: { strength, guidance: Math.round((4 + 3 * strength) * 100) / 100, identityLock: lock, aspect: r.aspect, maxSide: 2048,
      seed: r.seed ?? fnv(JSON.stringify([picked.map(l => l.id), note, r.mood, r.light, r.framing])) },
  }
}

// ---- Studio state machine (pure reducer; illegal events are ignored) ----
export interface HistoryEntry { id: string; label: string }
export interface StudioState {
  tag: 'idle' | 'loading' | 'ready' | 'previewing' | 'generating' | 'error'
  history: readonly HistoryEntry[]; cursor: number
  fileName?: string; previewLook?: string; job?: { id: string; progress: number }; error?: string
}
export type StudioEvent =
  | { type: 'LOAD'; name: string } | { type: 'LOADED' } | { type: 'FAIL'; message: string }
  | { type: 'PREVIEW'; lookId: string } | { type: 'CANCEL' } | { type: 'COMMIT'; label: string }
  | { type: 'GENERATE'; jobId: string } | { type: 'PROGRESS'; jobId: string; value: number }
  | { type: 'DONE'; jobId: string; label: string } | { type: 'UNDO' } | { type: 'REDO' }
export const initialState: StudioState = { tag: 'idle', history: [], cursor: -1 }

const push = (s: StudioState, label: string): Pick<StudioState, 'history' | 'cursor'> => {
  const history = [...s.history.slice(0, s.cursor + 1), { id: `h${s.cursor + 2}`, label }]
  return { history, cursor: history.length - 1 }
}
export function studioReducer(s: StudioState, e: StudioEvent): StudioState {
  switch (e.type) {
    case 'LOAD': return { ...initialState, tag: 'loading', fileName: e.name }
    case 'LOADED': return s.tag === 'loading' ? { ...s, tag: 'ready' } : s
    case 'FAIL': return s.tag === 'loading' || s.tag === 'generating' ? { ...s, tag: 'error', job: undefined, error: e.message } : s
    case 'PREVIEW': return s.tag === 'ready' || s.tag === 'previewing' ? { ...s, tag: 'previewing', previewLook: e.lookId } : s
    case 'CANCEL': return s.tag === 'previewing' || s.tag === 'generating' ? { ...s, tag: 'ready', previewLook: undefined, job: undefined } : s
    case 'COMMIT': return s.tag === 'previewing' ? { ...s, ...push(s, e.label), tag: 'ready', previewLook: undefined } : s
    case 'GENERATE': return s.tag === 'ready' ? { ...s, tag: 'generating', job: { id: e.jobId, progress: 0 } } : s
    case 'PROGRESS': return s.tag === 'generating' && s.job?.id === e.jobId ? { ...s, job: { id: e.jobId, progress: clamp(e.value, 0, 1) } } : s
    case 'DONE': return s.tag === 'generating' && s.job?.id === e.jobId ? { ...s, ...push(s, e.label), tag: 'ready', job: undefined } : s
    case 'UNDO': return s.tag === 'ready' && s.cursor >= 0 ? { ...s, cursor: s.cursor - 1 } : s
    case 'REDO': return s.tag === 'ready' && s.cursor < s.history.length - 1 ? { ...s, cursor: s.cursor + 1 } : s
  }
}
