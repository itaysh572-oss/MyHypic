// Liquify "dab": warps pixels inside a soft circular brush on a 2D canvas, with bilinear resampling.
export const MODES = ['Push', 'Bloat', 'Pucker', 'Twirl']

export function dab(ctx, mode, cx, cy, r, k, dx = 0, dy = 0) {
  const W = ctx.canvas.width, H = ctx.canvas.height
  const ix0 = Math.max(0, Math.floor(cx - r)), iy0 = Math.max(0, Math.floor(cy - r))
  const ix1 = Math.min(W, Math.ceil(cx + r)), iy1 = Math.min(H, Math.ceil(cy + r))
  if (ix1 - ix0 < 2 || iy1 - iy0 < 2) return
  const pad = Math.ceil(Math.hypot(dx, dy) + r * 0.7) + 2 // how far a sample can reach outside the brush
  const sx0 = Math.max(0, ix0 - pad), sy0 = Math.max(0, iy0 - pad)
  const sx1 = Math.min(W, ix1 + pad), sy1 = Math.min(H, iy1 + pad)
  const sw = sx1 - sx0, sh = sy1 - sy0
  const S = ctx.getImageData(sx0, sy0, sw, sh).data
  const out = ctx.getImageData(ix0, iy0, ix1 - ix0, iy1 - iy0), O = out.data, ow = ix1 - ix0
  for (let y = iy0; y < iy1; y++) for (let x = ix0; x < ix1; x++) {
    const ddx = x + .5 - cx, ddy = y + .5 - cy, d = Math.hypot(ddx, ddy)
    if (d >= r) continue
    const t = 1 - d / r, f = t * t * (3 - 2 * t) // smooth falloff
    let px, py
    if (mode === 'Push') { px = x + .5 - dx * f * k; py = y + .5 - dy * f * k }
    else if (mode === 'Bloat') { px = x + .5 - ddx * f * k * .3; py = y + .5 - ddy * f * k * .3 }
    else if (mode === 'Pucker') { px = x + .5 + ddx * f * k * .3; py = y + .5 + ddy * f * k * .3 }
    else { const a = f * k * .3, c = Math.cos(a), s = Math.sin(a); px = cx + ddx * c - ddy * s; py = cy + ddx * s + ddy * c } // Twirl
    const u = Math.min(sw - 1.001, Math.max(0, px - .5 - sx0)), v = Math.min(sh - 1.001, Math.max(0, py - .5 - sy0))
    const u0 = u | 0, v0 = v | 0, fu = u - u0, fv = v - v0, o = ((y - iy0) * ow + (x - ix0)) * 4
    for (let c = 0; c < 4; c++) {
      const a = S[(v0 * sw + u0) * 4 + c], b = S[(v0 * sw + u0 + 1) * 4 + c], e = S[((v0 + 1) * sw + u0) * 4 + c], g = S[((v0 + 1) * sw + u0 + 1) * 4 + c]
      O[o + c] = (a * (1 - fu) + b * fu) * (1 - fv) + (e * (1 - fu) + g * fu) * fv
    }
  }
  ctx.putImageData(out, ix0, iy0)
}
