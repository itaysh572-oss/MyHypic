import { useRef, useState } from 'react'
import { Icon } from './icons'
import { curveFn } from './tone'

// Precision slider: live readout, centre tick for -100..+100 controls, double-click / double-tap to reset to its default.
export function HSlider({ label, value, min, max, step = .01, onChange, onCommit, onActive, show = v => Math.round(v * 100), bipolar, caption, def, track }) {
  const [active, setActive] = useState(false), lastTap = useRef(0)
  const t = (value - min) / (max - min), z = bipolar ? (0 - min) / (max - min) : 0
  const a = Math.min(t, z) * 100 + '%', b = Math.max(t, z) * 100 + '%'
  const reset = () => { const d = def ?? (bipolar ? 0 : min); if (value !== d) { onChange(d); setTimeout(() => onCommit?.(), 0) } }
  const end = () => { setActive(false); onActive?.(false); onCommit?.() }
  const down = e => {
    const now = performance.now()
    if (e.pointerType !== 'mouse' && now - lastTap.current < 320) { lastTap.current = 0; e.preventDefault(); reset(); return }
    lastTap.current = now; setActive(true); onActive?.(true)
  }
  return (
    <div className="relative flex items-center gap-3 h-11">
      {caption && <span className="w-[76px] shrink-0 text-[12px] text-[var(--mut)] truncate">{caption}</span>}
      <div className="relative flex-1">
        {active && <div className="absolute -top-7 px-2 py-0.5 rounded-md bg-white text-black text-[11px] font-semibold tabular-nums -translate-x-1/2 pointer-events-none fade-in" style={{ left: `calc(${t * 100}% + ${10 - t * 20}px)` }}>{show(value)}</div>}
        {bipolar && <div className="absolute left-1/2 top-1/2 w-px h-2.5 -translate-y-1/2 bg-[#5a5a66] pointer-events-none" />}
        <input aria-label={label} title="Double-click to reset" type="range" className="hs" min={min} max={max} step={step} value={value} style={{ '--a': a, '--b': b, ...(track ? { '--track': track } : {}) }} data-track={track ? 1 : undefined}
          onChange={e => onChange(+e.target.value)} onPointerDown={down} onPointerUp={end} onPointerCancel={end} onKeyUp={() => onCommit?.()} onBlur={() => { setActive(false); onActive?.(false) }} onDoubleClick={reset} />
      </div>
      <button tabIndex={-1} aria-label={`Reset ${label}`} onDoubleClick={reset} onClick={e => e.detail === 0 && reset()} className="w-10 text-right text-[12px] tabular-nums text-[var(--mut)]">{show(value)}</button>
    </div>
  )
}
export const Tile = ({ id, label, icon, active, dot, onClick, children, disabled, wide }) => (
  <button aria-label={label} aria-pressed={!!active} disabled={disabled} onClick={onClick} data-item={id}
    className={`press shrink-0 ${wide ? 'w-[72px]' : 'w-[64px]'} flex flex-col items-center gap-1.5 ${disabled ? 'opacity-30' : ''}`}>
    <span className={`relative w-12 h-12 rounded-full grid place-items-center transition-colors ${active ? 'bg-white text-black' : 'bg-[var(--chip)] text-white'}`}>
      {children || <Icon name={icon} />}
      {dot && !active && <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full bg-[var(--acc)]" />}
    </span>
    <span className={`text-[11px] leading-tight text-center ${active ? 'text-white' : 'text-[var(--mut)]'}`}>{label}</span>
  </button>
)
export const IconBtn = ({ icon, label, onClick, disabled, cls = '', size }) => (
  <button aria-label={label} title={label} disabled={disabled} onClick={onClick} className={`press w-10 h-10 grid place-items-center rounded-full disabled:opacity-25 hover:bg-white/5 ${cls}`}><Icon name={icon} size={size} /></button>
)
export const Hint = ({ children }) => <div className="min-h-11 py-2 flex items-center text-[12px] text-[var(--mut)]">{children}</div>
export const Note = ({ children }) => <div className="text-[11px] text-[var(--mut)] -mt-1 pb-1">{children}</div>
// segmented control
export function Seg({ items, value, onChange, label, cls = '' }) {
  return (
    <div role="radiogroup" aria-label={label} className={`flex p-0.5 rounded-full bg-[var(--chip)] ${cls}`}>
      {items.map(([v, l]) => <button key={v} role="radio" aria-checked={value === v} aria-label={l} onClick={() => onChange(v)}
        className={`press flex-1 px-3 h-7 rounded-full text-[12px] font-medium whitespace-nowrap ${value === v ? 'bg-white text-black' : 'text-[var(--mut)] hover:text-white'}`}>{l}</button>)}
    </div>
  )
}
export const Chip = ({ active, onClick, children, label }) => (
  <button aria-label={label} aria-pressed={!!active} onClick={onClick} className={`press shrink-0 px-3 h-8 rounded-full text-[12px] ${active ? 'bg-white text-black font-medium' : 'bg-[var(--chip)] text-[#d1d1d6]'}`}>{children}</button>
)

// Tone curve editor: drag points, tap the line to add one, double-tap a point to remove it.
export function CurveEditor({ pts, color = '#fff', onChange, onCommit }) {
  const svg = useRef(), drag = useRef(null), lastTap = useRef({ t: 0, i: -1 }), S = 220
  const f = curveFn(pts), path = Array.from({ length: 65 }, (_, i) => { const x = i / 64; return `${i ? 'L' : 'M'}${x * S},${(1 - Math.min(1, Math.max(0, f(x)))) * S}` }).join('')
  const at = e => { const r = svg.current.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height))] }
  const down = e => {
    e.preventDefault(); svg.current.setPointerCapture?.(e.pointerId)
    const [x, y] = at(e); let i = pts.findIndex(p => Math.hypot(p[0] - x, p[1] - y) < .07)
    const now = performance.now()
    if (i >= 0 && lastTap.current.i === i && now - lastTap.current.t < 350 && i > 0 && i < pts.length - 1) { onChange(pts.filter((_, j) => j !== i)); onCommit?.(); lastTap.current = { t: 0, i: -1 }; return }
    lastTap.current = { t: now, i }
    if (i < 0) { const np = [...pts, [x, y]].sort((a, b) => a[0] - b[0]); i = np.findIndex(p => p[0] === x && p[1] === y); onChange(np) }
    drag.current = i
  }
  const move = e => {
    if (drag.current == null) return
    const [x, y] = at(e), i = drag.current, lo = i > 0 ? pts[i - 1][0] + .02 : 0, hi = i < pts.length - 1 ? pts[i + 1][0] - .02 : 1
    const nx = i === 0 ? 0 : i === pts.length - 1 ? 1 : Math.min(hi, Math.max(lo, x))
    onChange(pts.map((p, j) => j === i ? [nx, y] : p))
  }
  const up = () => { if (drag.current != null) { drag.current = null; onCommit?.() } }
  return (
    <svg ref={svg} data-testid="curve" viewBox={`0 0 ${S} ${S}`} className="w-full max-w-[200px] sm:max-w-[260px] aspect-square rounded-xl bg-[#0f0f13] border border-[var(--line)] touch-none mx-auto block"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {[1, 2, 3].map(i => <g key={i} stroke="#26262E" strokeWidth="1"><line x1={i * S / 4} y1="0" x2={i * S / 4} y2={S} /><line x1="0" y1={i * S / 4} x2={S} y2={i * S / 4} /></g>)}
      <line x1="0" y1={S} x2={S} y2="0" stroke="#3a3a44" strokeDasharray="3 4" />
      <path d={path} fill="none" stroke={color} strokeWidth="2" />
      {pts.map((p, i) => <circle key={i} cx={p[0] * S} cy={(1 - p[1]) * S} r="6" fill="#0B0B0E" stroke={color} strokeWidth="2" />)}
    </svg>
  )
}

// Straighten wheel: a ruler you scrub sideways (1 degree per tick)
export function AngleWheel({ value, onChange, onCommit, min = -45, max = 45 }) {
  const st = useRef(null), PX = 9
  const down = e => { e.currentTarget.setPointerCapture?.(e.pointerId); st.current = { x: e.clientX, v: value } }
  const move = e => { if (!st.current) return; const v = Math.round((st.current.v - (e.clientX - st.current.x) / PX) * 2) / 2; onChange(Math.min(max, Math.max(min, v))) }
  const up = () => { if (st.current) { st.current = null; onCommit?.() } }
  const ticks = []
  for (let d = Math.ceil(value) - 30; d <= Math.floor(value) + 30; d++) if (d >= min && d <= max) ticks.push(d)
  return (
    <div className="relative h-14 select-none touch-none cursor-ew-resize overflow-hidden" role="slider" aria-label="Straighten" aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} tabIndex={0}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={() => { onChange(0); onCommit?.() }}
      onKeyDown={e => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { onChange(Math.min(max, Math.max(min, value + (e.key === 'ArrowLeft' ? -.5 : .5)))); onCommit?.() } }}
      style={{ maskImage: 'linear-gradient(90deg,transparent,#000 25%,#000 75%,transparent)', WebkitMaskImage: 'linear-gradient(90deg,transparent,#000 25%,#000 75%,transparent)' }}>
      <div className="absolute left-1/2 top-0 -translate-x-1/2 text-[12px] font-semibold tabular-nums">{value > 0 ? '+' : ''}{value.toFixed(1).replace('.0', '')}°</div>
      {ticks.map(d => <div key={d} className="absolute bottom-2" style={{ left: `calc(50% + ${(d - value) * PX}px)` }}>
        <div className={`w-px ${d % 10 === 0 ? 'h-4 bg-white' : d % 5 === 0 ? 'h-3 bg-[#8e8e93]' : 'h-2 bg-[#4a4a54]'}`} />
      </div>)}
      <div className="absolute left-1/2 bottom-1 w-0.5 h-6 -translate-x-1/2 bg-[var(--acc)] rounded" />
    </div>
  )
}
