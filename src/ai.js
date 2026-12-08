// AI mode: turns a plain-English request into edits using the app's own tools.
// Runs entirely on the device (no server, no key), so it answers instantly.
// interpret(text, params, ctx) -> { params, changes, reply, needsPose, action }

const CLAMP = (v, lo = -1, hi = 1) => Math.min(hi, Math.max(lo, v))
const r2 = v => Math.round(v * 100) / 100

// --- vocabulary ---------------------------------------------------------------
const TINY = /\b(a tiny bit|tiny|slightly|slight|a little|little bit|a bit|bit|subtle|subtly|touch|lightly|light|gently|soft(?:ly)?|small amount|kinda|somewhat)\b/
const STRONG = /\b(very|a lot|lots|lot|much|really|super|way|heavily|strong(?:ly)?|extremely|extreme|max(?:imum)?|huge|massive|insanely|so)\b/
const MORE = /\b(more|even|further|again|extra)\b/
const OFF = /\b(no|remove|turn off|switch off|disable|reset|undo|get rid of|without|clear|take off|cancel)\b/
const NEG = /\b(smaller|smaller|less|reduce|decrease|lower|thinner|skinnier|slimmer|narrower|shorter|tighter|flatter|darker|dim|dimmer|cooler|colder|cool|muted|desaturat\w*|softer|weaker|shrink|tone down)\b/
const UNSUPPORTED = [
  [/\b(add|put|insert|place|draw|write)\b/, 'add new things to the photo'],
  [/\b(replace|swap|change)\b.*\b(background|sky|backdrop|scene)\b|\bbackground\b.*\b(to|into)\b.*\b(beach|city|studio|space|forest|gym|white|black)\b/, 'replace the background with a new scene'],
  [/\b(remove|erase|delete)\b.*\b(person|people|someone|guy|girl|man|woman|object|text|watermark|logo|car|tree|thing|stuff|photobomber)\b/, 'erase people or objects'],
  [/\b(turn me into|make me look like|cartoon|anime|pixar|avatar|ai art|generate|create an? (image|picture))\b/, 'generate a new image or art style'],
  [/\b(older|younger|age me|de-?age|baby face)\b/, 'change age'],
  [/\b(tattoo|clothes|outfit|shirt|dress|sunglasses|glasses|hat|makeup|lipstick|tan)\b/, 'change clothes, accessories or makeup'],
]
// targets: path in params, natural direction words, label, and what they need (face / body)
const T = [
  // ---- body ----
  { id: 'armLen', path: 'body.armLen', keys: /\b(arm|arms)\b.*\b(long(?:er)?|stretch(?:ed)?|extend(?:ed)?|lengthen|reach)\b|\b(long(?:er)?|stretch|extend|lengthen)\b.*\b(arm|arms)\b/, label: 'Arm length', need: 'body', neg: /\bshorter\b/ },
  { id: 'arms', path: 'body.arms', keys: /\b(arms?|biceps?|triceps?|guns|forearms?)\b/, label: 'Arms', need: 'body' },
  { id: 'shoulders', path: 'body.shoulders', keys: /\b(shoulders?|delts?|traps?)\b/, label: 'Shoulders', need: 'body' },
  { id: 'chest', path: 'body.chest', keys: /\b(chest|pecs?|pectorals?)\b/, label: 'Chest', need: 'body' },
  { id: 'waist', path: 'body.waist', keys: /\b(waist|stomach|belly|tummy|gut|love handles|midsection|core)\b/, label: 'Waist', need: 'body', natural: /\b(slim|slimmer|smaller|thinner|tight|tighter|flat|flatter|snatch(?:ed)?|tuck|cinch|less|lose|reduce|trim|toned)\b/, neg: /\b(wider|bigger|thicker|fuller)\b/ },
  { id: 'hips', path: 'body.hips', keys: /\b(hips?|thighs?)\b/, label: 'Hips', need: 'body', natural: /\b(slim|slimmer|smaller|thinner|narrow(?:er)?|less)\b/, neg: /\b(wider|bigger|curvier|curvy|fuller|thicker)\b/ },
  { id: 'height', path: 'body.height', keys: /\b(taller|tall|height|stature)\b/, label: 'Height', need: 'body', neg: /\bshorter\b/ },
  { id: 'torso', path: 'body.torso', keys: /\btorso\b/, label: 'Torso length', need: 'body', natural: /\b(longer|taller|stretch\w*)\b/, neg: /\bshorter\b/ },
  { id: 'taper', path: 'body.taper', keys: /\b(v-?taper|taper(?:ed)?)\b/, label: 'V-taper', need: 'body' },
  { id: 'legs', path: 'body.legs', keys: /\blegs?\b/, label: 'Legs', need: 'body', neg: /\bshorter\b/ },
  { id: 'head', path: 'body.head', keys: /\bhead\b/, label: 'Head size', need: 'body' },
  { id: 'vasc', path: 'adj.vasc', keys: /\b(veins?|veiny|vascular\w*|vasc)\b/, label: 'Vascularity', min: 0, need: 'seg' },
  { id: 'definition', path: 'adj.definition', keys: /\b(definition|shredded|striations?|abs|six ?pack|muscle detail)\b/, label: 'Muscle definition', min: 0, need: 'seg' },
  { id: 'rim', path: 'adj.rim', keys: /\brim ?light\w*\b/, label: 'Rim light', min: 0, need: 'seg' },
  { id: 'relight', path: 'adj.relight', keys: /\b(relight|dramatic light\w*|gym light\w*|overhead light\w*|key light|studio light\w*)\b/, label: 'Relight', min: 0, need: 'seg' },
  // ---- face ----
  { id: 'underEye', path: 'adj.underEye', keys: /\b(dark circles?|under ?-?eyes?|eye bags?|bags under)\b/, label: 'Under-eye', need: 'face', min: 0, removal: true, natural: /./ },
  { id: 'shine', path: 'adj.shine', keys: /\b(shine|shiny|oily|oil|greasy)\b/, label: 'Shine', need: 'face', min: 0, removal: true, natural: /./ },
  { id: 'eyesBright', path: 'adj.eyesBright', keys: /\b(bright(?:en|er)?|whiter|white|sparkl\w*|clear(?:er)?)\b.*\beyes?\b|\beyes?\b.*\b(bright(?:en|er)?|whiter|sparkl\w*|clear(?:er)?)\b/, label: 'Bright eyes', need: 'face', min: 0 },
  { id: 'eyes', path: 'shape.eyes', keys: /\beyes?\b/, label: 'Eyes', need: 'face' },
  { id: 'nose', path: 'shape.nose', keys: /\bnose\b/, label: 'Nose', need: 'face', natural: /\b(smaller|thinner|slimmer|narrow(?:er)?|slim)\b/, neg: /\b(bigger|wider|larger)\b/ },
  { id: 'teeth', path: 'adj.teeth', keys: /\bteeth|tooth\b/, label: 'Teeth', need: 'face', min: 0 },
  { id: 'lips', path: 'shape.lips', keys: /\b(lips?|mouth)\b/, label: 'Lips', need: 'face', natural: /\b(full(?:er)?|bigger|plump(?:er)?|thicker|larger)\b/ },
  { id: 'smile', path: 'shape.smile', keys: /\b(smile|smiling|happier|happy)\b/, label: 'Smile', need: 'face', neg: /\b(frown|sad|less)\b/ },
  { id: 'jaw', path: 'shape.jaw', keys: /\b(jaw|jawline|v-?line|v-?shape)\b/, label: 'V-line', need: 'face', natural: /\b(slim(?:mer)?|thin(?:ner)?|smaller|narrow(?:er)?|v-?line|v-?shape|sharp(?:er)?|defined|chisel(?:ed|led)?|snatch(?:ed)?|contour)\b/, neg: /\b(wider|fuller|rounder|bigger|square)\b/ },
  { id: 'chin', path: 'shape.chin', keys: /\bchin\b/, label: 'Chin', need: 'face', natural: /\b(longer|bigger|pointier|pointy)\b/, neg: /\b(shorter|smaller)\b/ },
  { id: 'forehead', path: 'shape.forehead', keys: /\bforehead\b/, label: 'Forehead', need: 'face', natural: /\b(taller|bigger|higher|larger)\b/, neg: /\b(smaller|shorter|lower)\b/ },
  { id: 'eyeDist', path: 'shape.eyeDist', keys: /\beyes?\b.*\b(apart|distance|spacing|closer|wider set)\b|\b(wider set|closer)\b.*\beyes\b/, label: 'Eye distance', need: 'face', natural: /\b(apart|wider)\b/, neg: /\bcloser\b/ },
  { id: 'noseLen', path: 'shape.noseLen', keys: /\bnose\b.*\b(longer|shorter|length)\b|\b(longer|shorter)\b.*\bnose\b/, label: 'Nose length', need: 'face', natural: /\blonger\b/, neg: /\bshorter\b/ },
  { id: 'mouth', path: 'shape.mouth', keys: /\bmouth\b.*\b(wider|narrower|smaller|bigger)\b|\b(wider|narrower)\b.*\bmouth\b/, label: 'Mouth', need: 'face', natural: /\b(wider|bigger)\b/, neg: /\b(narrower|smaller)\b/ },
  { id: 'faceSlim', path: 'shape.slim', keys: /\b(face|cheeks?)\b/, label: 'Slim face', need: 'face', natural: /\b(slim(?:mer)?|thin(?:ner)?|smaller|narrow(?:er)?|v-?line|v-?shape|sharp(?:er)?|defined|chisel(?:ed|led)?|snatch(?:ed)?|contour)\b/, neg: /\b(wider|fuller|rounder|bigger|chubb\w*)\b/ },
  // ---- retouch ----
  { id: 'hairRemove', path: 'adj.hairRemove', keys: /\b(body hair|arm hair|chest hair|leg hair|back hair|beard|stubble|mustache|moustache|facial hair|five o'?clock|unibrow|shave|shaved|hairless|hair remov\w*)\b/, label: 'Hair removal', min: 0, removal: true },
  { id: 'smoothBody', path: 'adj.smoothBody', keys: /\b(body|arms?|legs?|chest|back|shoulders?)\b.*\b(skin|smooth\w*|airbrush\w*)\b|\b(skin|smooth\w*)\b.*\b(body|arms?|legs?|chest|back)\b/, label: 'Smooth body skin', min: 0, need: 'seg' },
  { id: 'smooth', path: 'adj.smooth', keys: /\b(skin|smooth(?:er)?|airbrush\w*|acne|pimples?|blemish(?:es)?|spots|wrinkles?|flawless|pores|complexion)\b/, label: 'Smooth face', min: 0, need: 'face', removalIf: /\b(acne|pimples?|blemish(?:es)?|spots|wrinkles?|pores)\b/ },
  // ---- background ----
  { id: 'bgBlur', path: 'adj.bgBlur', keys: /\b(blur\w*|bokeh|out of focus|portrait mode|depth)\b/, bg: true, label: 'Background blur', min: 0, need: 'seg', natural: /\b(blur\w*|bokeh|portrait|focus)\b/ },
  { id: 'bgBW', path: 'adj.bgBW', keys: /\b(black and white|black & white|b&w|bw|monochrome|grayscale|greyscale|gr[ae]y)\b/, bgOnly: true, label: 'Background B&W', min: 0, need: 'seg', natural: /./ },
  { id: 'bgDim', path: 'adj.bgDim', keys: /\b(dark(?:er|en)?|dim(?:mer)?|moody|shadow)\b/, bgOnly: true, label: 'Background darken', min: 0, need: 'seg', natural: /\b(dark\w*|dim\w*|moody|shadow)\b/ },
  // ---- colour ----
  { id: 'bw', path: 'adj.saturation', keys: /\b(black and white|black & white|b&w|bw|monochrome|grayscale|greyscale)\b/, label: 'Black & white', fixed: -1 },
  { id: 'exposure', path: 'adj.exposure', keys: /\b(bright(?:er|en|ness)?|light(?:er|en)?|exposure|dark(?:er|en)?|dim)\b/, label: 'Brightness', neg: /\b(dark(?:er|en)?|dim|less bright|lower)\b/ },
  { id: 'contrast', path: 'adj.contrast', keys: /\b(contrast|punch(?:y|ier)?)\b/, label: 'Contrast' },
  { id: 'saturation', path: 'adj.saturation', keys: /\b(saturat\w*|colou?rful|vivid|colou?rs?)\b/, label: 'Saturation' },
  { id: 'vibrance', path: 'adj.vibrance', keys: /\bvibran(?:t|ce)\b/, label: 'Vibrance' },
  { id: 'warmth', path: 'adj.warmth', keys: /\b(warm(?:er|th)?|cool(?:er)?|cold(?:er)?|temperature|orange tone|blue tone)\b/, label: 'Warmth', neg: /\b(cool(?:er)?|cold(?:er)?|blue tone|less warm)\b/ },
  { id: 'shadows', path: 'adj.shadows', keys: /\bshadows?\b/, label: 'Shadows', natural: /\b(lift|brighten|brighter|open|recover|lighter)\b/ },
  { id: 'highlights', path: 'adj.highlights', keys: /\bhighlights?\b/, label: 'Highlights', natural: /\b(brighter|boost|more)\b/, neg: /\b(recover|lower|reduce|tame|less|darker)\b/ },
  { id: 'sharpen', path: 'adj.sharpen', keys: /\b(sharp(?:en|er)?|crisp(?:er)?|clear(?:er)?|detail(?:ed)?|hd|clarity)\b/, label: 'Sharpen', min: 0 },
  { id: 'vignette', path: 'adj.vignette', keys: /\bvignette\b/, label: 'Vignette', min: 0 },
  { id: 'grain', path: 'adj.grain', keys: /\b(grain|grainy|noise)\b/, label: 'Grain', min: 0 },
  { id: 'fade', path: 'adj.fade', keys: /\b(fade|faded|matte)\b/, label: 'Fade', min: 0 },
]
const LOOKS = [
  [/\bgolden hour|sunset|golden\b/, 'golden-hour', 'Golden Hour'], [/\bnoir\b/, 'noir', 'Noir'], [/\b(neon|cyberpunk|night ?life)\b/, 'neon-nights', 'Neon Nights'],
  [/\b(dreamy|dream|ethereal|haze|hazy|soft glow)\b/, 'dream-haze', 'Dream Haze'], [/\b(editorial|magazine|fashion|flash)\b/, 'editorial-flash', 'Editorial Flash'],
  [/\b(cinematic|movie|film still|halation)\b/, 'halation-glow', 'Halation Glow'], [/\b(vintage|retro|moody|old school)\b/, 'moody-vintage', 'Moody Vintage'],
  [/\b(film|analog|35 ?mm|kodak|portra)\b/, 'clean-film', 'Clean Film'], [/\bproduct\b/, 'product-spot', 'Product Spotlight'],
  [/\b(instagram|insta|social|punchy filter|vibrant filter)\b/, 'punchy-social', 'Punchy Social'],
]
const HAIR_COLORS = [[/\bplatinum|silver|white|gr[ae]y\b/, '#f2e1b3', 'Platinum'], [/\bblond(?:e)?|honey|golden\b/, '#d4a76a', 'Honey blonde'], [/\b(red|ginger|copper)\b/, '#b3261e', 'Red'],
  [/\b(pink|rose)\b/, '#e8559a', 'Pink'], [/\b(purple|violet|lilac)\b/, '#7b4dff', 'Violet'], [/\bblue\b/, '#2e7bff', 'Blue'], [/\b(green|mint|teal)\b/, '#25c9a5', 'Mint'],
  [/\b(auburn|chestnut)\b/, '#8b5a2b', 'Chestnut'], [/\bbrown|brunette\b/, '#4b2e1e', 'Brown'], [/\bblack|dark\b/, '#1a1a1a', 'Black']]
const CROPS = [[/\b(square|1:1|1 by 1)\b/, '1:1'], [/\b(story|stories|reel|reels|tiktok|9:16|vertical|wallpaper)\b/, '9:16'], [/\b(4:5|instagram post|portrait crop|feed)\b/, '4:5'],
  [/\b(landscape|16:9|widescreen|youtube|horizontal)\b/, '16:9'], [/\b3:4\b/, '3:4'], [/\b(uncrop|original (size|crop|ratio)|no crop)\b/, 'original']]
const MOTIONS = [[/\bzoom ?out\b/, 2, 'Zoom out'], [/\bzoom\b/, 1, 'Zoom in'], [/\bpan\b/, 3, 'Pan'], [/\bshak\w*\b/, 4, 'Shake'], [/\bpuls\w*|beat\b/, 5, 'Pulse'], [/\bglitch\w*\b/, 6, 'Glitch']]
const MUSCLE = /\b(bigger|buff(?:er)?|jacked|swole|muscular|muscles?|stronger|ripped|huge|bulk(?:ier|ed|y)?|gains|pump(?:ed)?|beefy|beefier|massive|gym|built|bodybuilder|aesthetic)\b/
const SLIM_RE = /\b(slim(?:mer)?|thin(?:ner)?|skinn(?:y|ier)|lean(?:er)?|lose weight)\b/
const SLIM = /\b(slim(?:mer)?|thin(?:ner)?|skinn(?:y|ier)|lose weight|lighter weight|lean(?:er)?|less fat|fit(?:ter)?)\b/
const AUTO_RETOUCH = /\b(retouch|beautify|glow ?up|look (?:good|better|pretty|handsome|hot|attractive)|prettier|more handsome|flawless)\b/
const AUTO_ENHANCE = /\b(enhance|improve|fix (?:the )?(?:light|lighting|colou?rs?|exposure)|auto|make it (?:look )?(?:better|pop|nicer)|pop)\b/

// --- helpers ------------------------------------------------------------------
const get = (p, path) => path.split('.').reduce((o, k) => o[k], p)
function set(p, path, v) { const [a, b] = path.split('.'); return b ? { ...p, [a]: { ...p[a], [b]: v } } : { ...p, [a]: v } }
function amountOf(c) {
  const pct = c.match(/(\d{1,3})\s*(%|percent)/) || c.match(/\b(?:by|to)\s+(\d{1,3})\b/)
  if (pct) return CLAMP(+pct[1] / 100, 0, 1)
  if (TINY.test(c.replace(/\b(rim|key|gym|overhead|studio|dramatic) light\w*/g, ''))) return .3
  if (STRONG.test(c)) return .9
  return .6
}
function splitClauses(t) {
  return t.split(/\b(?:and then|then|and also|also|plus|but|while)\b|[,.;!\n&]|\band\b(?!\s+white)/).map(s => s.trim()).filter(Boolean)
}

export function interpret(text, params, ctx = {}) {
  const raw = String(text || '').trim()
  const t = raw.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ')
  const out = { params, changes: [], reply: '', needsPose: false, action: null, skipped: [] }
  if (!t) { out.reply = 'Tell me what to change, for example "make my arms bigger and remove my beard".'; return out }
  if (/^(undo|go back|back|undo that|revert)\b/.test(t)) { out.action = 'undo'; out.reply = 'Undid the last change.'; return out }
  if (/\b(reset|start over|remove (all|every) (edits?|changes)|original photo|back to (the )?original|clear everything)\b/.test(t)) { out.action = 'reset'; out.reply = 'Back to the original photo.'; return out }
  let p = params
  const changes = [], skipped = [], unsupported = new Set()
  const apply = (tg, val, label = tg.label) => {
    const before = get(p, tg.path), v = r2(CLAMP(val, tg.min ?? -1, 1))
    if (tg.need === 'face' && ctx.hasFace === false) { skipped.push(`${label} (no face found)`); return }
    if (tg.need === 'seg' && ctx.hasSeg === false) { skipped.push(`${label} (needs a photo with a person)`); return }
    if (tg.need === 'body' && ctx.hasBody === false) { skipped.push(`${label} (no body found in this photo)`); return }
    if (tg.need === 'body') out.needsPose = true
    p = set(p, tg.path, v); changes.push({ label, from: before, to: v, path: tg.path })
  }
  // decide the value for a target from the words in its clause
  const valueFor = (tg, c, dirHint) => {
    const cur = get(p, tg.path), amt = amountOf(c)
    if (tg.fixed !== undefined) return tg.fixed
    const removal = tg.removal || tg.removalIf?.test(c)
    if (!removal && OFF.test(c) && !NEG.test(c.replace(OFF, ''))) return 0
    let dir = 1
    if (removal) dir = /\b(less|keep some|bring back|restore)\b/.test(c) ? -1 : 1
    else if (tg.neg?.test(c)) dir = -1
    else if (tg.natural?.test(c)) dir = 1
    else if (!tg.natural && NEG.test(c)) dir = -1
    else if (tg.natural && NEG.test(c) && !tg.natural.test(c)) dir = -1
    else if (dirHint && !removal) dir = dirHint
    const explicit = /(\d{1,3})\s*(%|percent)|\b(?:to|at)\s+\d{1,3}\b/.test(c)
    if (explicit && !MORE.test(c)) return dir * amt                                    // "arms to 40" = exactly 40
    if ((tg.min ?? -1) >= 0 && dir < 0) return Math.max(0, cur - amt)                   // "less smoothing"
    if (MORE.test(c) && Math.sign(cur) === dir && cur) return cur + dir * Math.max(.2, amt * .4)
    if (cur && Math.sign(cur) === -dir) return cur + dir * Math.min(Math.abs(cur), amt)  // going back toward 0
    if (cur && Math.sign(cur) === dir && Math.abs(cur) >= amt) return cur + dir * .2       // asked again: a bit further
    return dir * amt
  }
  const clauses = splitClauses(t)
  // a clause like "make my arms" borrows the direction words of its neighbour ("and shoulders bigger")
  const parsed = clauses.map(c => ({ c, dirWord: /\b(bigger|larger|wider|broader|longer|taller|fuller|thicker|more)\b/.test(c) ? 1 : NEG.test(c) ? -1 : 0 }))
  parsed.forEach((x, i) => { if (!x.dirWord) x.hint = parsed[i + 1]?.dirWord || parsed[i - 1]?.dirWord || 0 })
  for (const { c, hint } of parsed) {
    const known = T.some(tg => tg.keys.test(c)) || LOOKS.some(([re]) => re.test(c)) || CROPS.some(([re]) => re.test(c)) || /\b(zoom|glitch|shake|pulse|pan)\b/.test(c)
    const strong = UNSUPPORTED.slice(1).find(([re]) => re.test(c)) // replace background / erase people / generate / age / clothes
    if (strong && !T.some(tg => (tg.removal || tg.removalIf?.test(c)) && tg.keys.test(c))) { unsupported.add(strong[1]); continue }
    if (!known && UNSUPPORTED[0][0].test(c)) { unsupported.add(UNSUPPORTED[0][1]); continue }
    const isBg = /\b(background|bg|backdrop|behind me|back ground)\b/.test(c)
    // hair colour ("make my hair blonde") — not body hair
    if (/\bhair\b/.test(c) && !/\b(body|arm|chest|leg|back|facial) hair\b/.test(c) && !/\bremov|shave/.test(c)) {
      if (OFF.test(c) || /\bnatural\b/.test(c)) { p = { ...p, hairAmt: 0 }; changes.push({ label: 'Hair colour', from: params.hairAmt, to: 0 }); continue }
      const hc = HAIR_COLORS.find(([re]) => re.test(c))
      if (hc) {
        if (ctx.hasSeg === false) { skipped.push('Hair colour (needs a photo with a person)'); continue }
        p = { ...p, hairHex: hc[1], hairAmt: r2(Math.max(.55, amountOf(c) + .2)) }; changes.push({ label: `Hair colour: ${hc[2]}`, from: 0, to: p.hairAmt }); continue
      }
    }
    if (AUTO_RETOUCH.test(c) && !/\b(arms?|waist|chest|legs?|shoulders?)\b/.test(c) && (/\b(me|my|myself|face|i)\b/.test(c) || /^\s*(retouch|beautify|glow ?up)/.test(c))) {
      for (const [path, v, label] of [['adj.smooth', .4, 'Smooth skin'], ['adj.teeth', .3, 'Teeth'], ['adj.eyesBright', .25, 'Bright eyes'], ['adj.sharpen', .15, 'Sharpen']]) apply({ path, label, min: 0, need: path === 'adj.sharpen' ? null : 'face' }, Math.max(get(p, path), v))
      continue
    }
    const crop0 = CROPS.find(([re]) => re.test(c))
    if (crop0) { p = { ...p, ratio: crop0[1] }; changes.push({ label: `Crop ${crop0[1]}`, from: 0, to: 1 }); continue }
    // filters
    if (/\b(no|remove|without|clear)\b.*\bfilter\b/.test(c)) { p = { ...p, look: null }; changes.push({ label: 'Filter off', from: 1, to: 0 }); continue }
    const look = !isBg && LOOKS.find(([re]) => re.test(c))
    if (look && !/\b(eyes|skin|teeth)\b/.test(c)) { p = { ...p, look: look[1], lookAmt: r2(TINY.test(c) ? .5 : STRONG.test(c) ? 1 : .85) }; changes.push({ label: `Filter: ${look[2]}`, from: 0, to: p.lookAmt }); continue }
    // straighten / motion
    const deg = c.match(/\b(?:rotate|straighten|tilt)\w*\b.*?(-?\d{1,2}(?:\.\d)?)\s*(?:°|deg|degrees?)?/)
    if (deg) { const v = CLAMP(+deg[1], -30, 30) * (/\b(left|counter|anti)/.test(c) ? -1 : 1); p = { ...p, rot: v }; changes.push({ label: 'Straighten', from: params.rot, to: v }); continue }
    if (/\b(animat\w*|motion|effect|video|clip)\b/.test(c) || /\bzoom ?(in|out)\b|\bglitch|\bshake\b|\bpulse\b/.test(c)) {
      const mo = MOTIONS.find(([re]) => re.test(c))
      if (mo) { p = { ...p, mot: mo[1], motAmt: r2(STRONG.test(c) ? 1.5 : TINY.test(c) ? .6 : 1) }; changes.push({ label: `Motion: ${mo[2]}`, from: 0, to: 1 }); continue }
    }
    // background tools
    if (isBg || /\b(portrait mode|bokeh)\b/.test(c)) {
      let any = false
      for (const tg of T.filter(x => x.bg || x.bgOnly)) if (tg.keys.test(c)) { apply(tg, valueFor(tg, c, 1)); any = true }
      if (!any && /\b(portrait mode|bokeh|blur)\b/.test(c)) { apply(T.find(x => x.id === 'bgBlur'), valueFor(T.find(x => x.id === 'bgBlur'), c, 1)); any = true }
      if (any) continue
    }
    // specific targets (first match wins per id; several ids may match one clause, e.g. "bigger arms and chest")
    const matched = T.filter(tg => !tg.bgOnly && tg.keys.test(c))
      .filter((tg, _, all) => !(tg.id === 'arms' && all.some(x => x.id === 'armLen')))
      .filter((tg, _, all) => !(tg.id === 'eyes' && all.some(x => x.id === 'eyesBright')))
      .filter((tg, _, all) => !(tg.id === 'smooth' && all.some(x => x.id === 'hairRemove')))
      .filter((tg, _, all) => !(tg.id === 'saturation' && all.some(x => x.id === 'bw')))
      .filter((tg, _, all) => !(tg.id === 'exposure' && all.some(x => ['eyesBright', 'teeth', 'shadows', 'highlights', 'bgDim', 'underEye', 'rim', 'relight'].includes(x.id))))
      .filter((tg, _, all) => !(['eyes', 'eyesBright'].includes(tg.id) && all.some(x => x.id === 'underEye')))
      .filter((tg, _, all) => !(tg.id === 'muscle' && all.some(x => x.id === 'vasc' || x.id === 'definition')))
      .filter(tg => !(tg.id === 'bgBlur' && !isBg && !/\b(portrait mode|bokeh)\b/.test(c)))
      .filter((tg, _, all) => !(tg.id === 'smile' && all.some(x => x.id === 'teeth')))
      .filter((tg, _, all) => !(tg.id === 'faceSlim' && all.some(x => x.id === 'smooth' || x.id === 'smoothBody') && !tg.natural.test(c)))
      .filter((tg, _, all) => !(['arms', 'armLen', 'chest', 'shoulders', 'legs', 'smooth'].includes(tg.id) && all.some(x => x.id === 'smoothBody')))
      .filter((tg, _, all) => !(tg.id === 'muscle' && all.some(x => ['arms', 'armLen', 'shoulders', 'chest'].includes(x.id))))
      .filter((tg, _, all) => !(tg.id === 'eyes' && all.some(x => x.id === 'eyeDist')))
      .filter((tg, _, all) => !(tg.id === 'nose' && all.some(x => x.id === 'noseLen')))
      .filter((tg, _, all) => !(tg.id === 'lips' && all.some(x => x.id === 'mouth')))
    if (matched.length) { for (const tg of matched) apply(tg, valueFor(tg, c, hint)); continue }
    // whole-body requests
    if (MUSCLE.test(c) && (/\b(me|my body|myself|i|physique|body)\b/.test(c) || /^\s*(buff|jacked|swole|muscular|ripped|gains)\b/.test(c))) {
      const tg = { path: 'body.muscle', label: 'Muscle', need: 'body' }; apply(tg, valueFor(tg, c, hint)); continue
    }
    if (SLIM.test(c) && /\b(me|my body|myself|i|body|figure)\b/.test(c)) { const tg = { path: 'body.slim', label: 'Slim body', need: 'body', min: 0, natural: SLIM_RE }; apply(tg, valueFor(tg, c, 1)); continue }
    // follow-ups like "even bigger" / "a bit less" reuse what was changed last time
    if (ctx.last?.length && (MORE.test(c) || NEG.test(c) || /\b(bigger|larger|wider|longer|stronger|again)\b/.test(c))) {
      for (const path of ctx.last) { const tg = T.find(x => x.path === path) || { path, label: path.split('.')[1], min: path.startsWith('adj.') ? 0 : -1 }; apply(tg, valueFor(tg, c.replace(/\beven\b/, 'more'), 1)) }
      continue
    }
    if (AUTO_ENHANCE.test(c) && ctx.auto) { const a = ctx.auto(); for (const k in a) apply({ path: `adj.${k}`, label: k[0].toUpperCase() + k.slice(1) }, a[k]); continue }
    // not clear enough to act on: ask instead of guessing
    if (!out.ask) {
      if (/\b(bigger|larger|thicker|wider|buff|bulk\w*)\b/.test(c)) out.ask = { text: 'Which part should I make bigger?', template: 'make my {x} bigger', options: [['Arms', 'make my arms bigger'], ['Shoulders', 'wider shoulders'], ['Chest', 'bigger chest'], ['Whole upper body', 'make me more muscular']] }
      else if (/\b(slim\w*|thin\w*|smaller|skinn\w*)\b/.test(c)) out.ask = { text: 'What should I slim down?', template: 'slimmer {x}', options: [['Face', 'slimmer face'], ['Waist', 'slimmer waist'], ['Whole body', 'make me slimmer']] }
      else if (/\bhair\b/.test(c) && /\b(remov\w*|rid|clean|less)\b/.test(c)) out.ask = { text: 'Which hair do you mean?', options: [['Body hair', 'remove body hair'], ['Stubble / beard', 'remove my stubble'], ['Hair colour', 'remove hair colour']] }
      else if (/\b(better|nicer|improve|fix|good|best)\b/.test(c)) out.ask = { text: 'What should I focus on?', options: [['Retouch my face', 'retouch my face'], ['More muscular', 'make me more muscular'], ['Better colours', 'enhance'], ['Blur background', 'blur the background']] }
    }
    skipped.push(`"${c}"`)
  }
  out.params = p; out.changes = changes; out.skipped = skipped
  out.last = changes.length ? [...new Set(changes.map(ch => ch.path).filter(Boolean))] : ctx.last || []
  // reply
  const fmt = v => (v > 0 ? '+' : '') + Math.round(v * 100)
  const parts = []
  if (changes.length) parts.push('Done: ' + changes.map(ch => /:/.test(ch.label) || /^Crop|Filter off/.test(ch.label) ? ch.label : ch.label === 'Straighten' ? `Straighten ${ch.to}°` : `${ch.label} ${fmt(ch.to)}`).join(', ') + '.')
  if (unsupported.size) parts.push(`I can't ${[...unsupported].join(' or ')} — that needs generative AI, which this on-device editor doesn't have.`)
  const unknown = skipped.filter(s => s.startsWith('"')), missing = skipped.filter(s => !s.startsWith('"'))
  if (missing.length) parts.push('Skipped: ' + missing.join(', ') + '.')
  if (unknown.length && out.ask) parts.push(out.ask.text)
  else if (unknown.length) parts.push(`I'm not sure what you mean by ${unknown.join(' and ')}. Try things like "bigger arms", "slimmer waist", "remove beard", "blur the background" or "golden hour".`)
  const strong = changes.filter(ch => ch.path && /^(body|shape)\./.test(ch.path) && Math.abs(ch.to) >= .85)
  if (strong.length) { out.strong = strong.map(ch => ch.path); parts.push(`${strong.map(ch => ch.label).join(' and ')} ${strong.length > 1 ? 'are' : 'is'} at a strong setting, which can look edited.`) }
  if (changes.length) out.followups = true
  out.reply = parts.join(' ') || "I didn't catch that. Try \"make my arms bigger\" or \"smooth my skin\"."
  return out
}
