// On-screen signature. Stores { name, at, image } where image is a small PNG.
import { useRef, useState, useEffect } from 'react'
import { Eraser, Check } from 'lucide-react'

export function SignaturePad({ label, name, value, onChange, disabled, error }) {
  const canvas = useRef(null)
  const drawing = useRef(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    const c = canvas.current
    if (!c) return
    const ctx = c.getContext('2d')
    ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#0B1F3A'
    if (value?.image) {
      const img = new Image()
      img.onload = () => { ctx.clearRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0) }
      img.src = value.image
    }
  }, [value?.image])

  const pos = e => {
    const r = canvas.current.getBoundingClientRect()
    const p = e.touches ? e.touches[0] : e
    return [(p.clientX - r.left) * (canvas.current.width / r.width), (p.clientY - r.top) * (canvas.current.height / r.height)]
  }
  const start = e => {
    if (disabled || value) return
    e.preventDefault(); drawing.current = true
    const ctx = canvas.current.getContext('2d'); ctx.beginPath(); ctx.moveTo(...pos(e))
  }
  const move = e => {
    if (!drawing.current) return
    e.preventDefault()
    const ctx = canvas.current.getContext('2d'); ctx.lineTo(...pos(e)); ctx.stroke(); setDirty(true)
  }
  const end = () => { drawing.current = false }
  const clear = () => {
    const c = canvas.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); setDirty(false); onChange(null)
  }
  const accept = () => onChange({ name, at: new Date().toISOString(), image: canvas.current.toDataURL('image/png') })

  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-gray-800">{label}{name ? `: ${name}` : ''}</p>
      <canvas ref={canvas} width={480} height={140} aria-label={`Signature box for ${label}`}
        className={`w-full h-28 rounded-xl border-2 touch-none ${value ? 'border-green-500 bg-green-50' : error ? 'border-red-500' : 'border-dashed border-gray-300 bg-white'}`}
        onMouseDown={start} onMouseMove={move} onMouseUp={end} onMouseLeave={end}
        onTouchStart={start} onTouchMove={move} onTouchEnd={end} />
      {!disabled && (
        <div className="flex gap-2">
          <button type="button" onClick={clear} className="btn-outline py-1.5 px-3 text-sm gap-1"><Eraser size={14} /> Clear</button>
          {!value && <button type="button" onClick={accept} disabled={!dirty || !name}
            className="btn-primary py-1.5 px-3 text-sm gap-1"><Check size={14} /> Confirm signature</button>}
          {value && <span className="text-sm text-green-700 font-semibold self-center">Signed {new Date(value.at).toLocaleTimeString()}</span>}
        </div>
      )}
      {!name && !disabled && <p className="text-xs text-gray-600">Pick the person first.</p>}
      {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
    </div>
  )
}
