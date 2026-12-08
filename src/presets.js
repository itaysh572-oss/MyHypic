export const COLOR_DEFAULT = { exposure:0, contrast:0, highlights:0, shadows:0, whites:0, blacks:0, dehaze:0, warmth:0, tint:0, vibrance:0, saturation:0, fade:0, sharpen:0, vignette:0, grain:0 }
export const PORTRAIT_DEFAULT = { smooth:0, smoothBody:0, shine:0, underEye:0, teeth:0, eyesBright:0, hairRemove:0, bgBlur:0, bgBW:0, bgDim:0, vasc:0, veinTone:.4, definition:0, texProt:.6, relight:0, rim:0 }
export const SHAPE_DEFAULT = { slim:0, eyes:0, nose:0, lips:0, smile:0 }
export const PRESETS = {
  'Clean Film':   { exposure:.05, contrast:.1, highlights:-.2, shadows:.15, warmth:.08, vibrance:.1, grain:.25 },
  'Soft Glow':    { exposure:.15, contrast:-.15, highlights:-.1, shadows:.2, warmth:.05, tint:.1, vibrance:.15, fade:.15 },
  'Moody Vintage':{ exposure:-.1, contrast:.2, highlights:-.3, shadows:.1, warmth:.15, tint:-.1, saturation:-.2, fade:.25, vignette:.35, grain:.5 },
  'Golden Hour':  { exposure:.1, contrast:.1, highlights:-.15, warmth:.5, tint:.1, vibrance:.25, vignette:.15, grain:.1 },
  'Cool Matte':   { contrast:-.1, shadows:.3, highlights:-.2, warmth:-.3, vibrance:-.1, fade:.3, grain:.15 },
  'Vivid Pop':    { exposure:.05, contrast:.2, vibrance:.5, saturation:.15, sharpen:.2 },
  'B&W':          { contrast:.2, saturation:-1, vignette:.2, grain:.2 },
}
