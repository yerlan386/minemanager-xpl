// Required photo slot for gold records. Uploads to the private gold bucket and keeps the paths.
import { useEffect, useState } from 'react'
import { Camera, Loader2 } from 'lucide-react'
import { uploadGoldPhoto, goldPhotoUrl } from '../../lib/gold'

function Thumb({ path, bucket }) {
  const [url, setUrl] = useState(null)
  useEffect(() => { let on = true; goldPhotoUrl(path, bucket).then(u => on && setUrl(u)); return () => { on = false } }, [path, bucket])
  return url
    ? <a href={url} target="_blank" rel="noreferrer"><img src={url} alt="Record photo" className="w-20 h-20 object-cover rounded-lg border" /></a>
    : <div className="w-20 h-20 rounded-lg bg-gray-100 animate-pulse" />
}

export function PhotoField({ label, folder, paths = [], onChange, disabled, error, required, bucket = 'gold-photos' }) {
  const [busy, setBusy] = useState(false)
  const [upErr, setUpErr] = useState('')
  async function pick(e) {
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (!files.length) return
    setBusy(true); setUpErr('')
    try {
      const added = []
      for (const f of files) added.push(await uploadGoldPhoto(folder, f, bucket))
      onChange([...paths, ...added])
    } catch (err) { setUpErr(err.message) } finally { setBusy(false) }
  }
  return (
    <div className="space-y-1">
      <p className="text-sm font-semibold text-gray-800">{label}{required && <span className="text-red-600 ml-1" aria-hidden="true">*</span>}</p>
      <div className="flex flex-wrap gap-2 items-center">
        {paths.map(p => <Thumb key={p} path={p} bucket={bucket} />)}
        {!disabled && (
          <label className={`w-20 h-20 rounded-lg border-2 border-dashed flex flex-col items-center justify-center text-xs cursor-pointer ${error ? 'border-red-500 text-red-700' : 'border-gray-300 text-gray-600'}`}>
            {busy ? <Loader2 size={20} className="animate-spin" /> : <Camera size={20} />}
            <span>{busy ? 'Uploading' : 'Add photo'}</span>
            <input type="file" accept="image/*" capture="environment" multiple className="sr-only" onChange={pick} disabled={busy} />
          </label>
        )}
        {disabled && !paths.length && <p className="text-sm text-gray-500">No photo</p>}
      </div>
      {(error || upErr) && <p role="alert" className="text-sm font-medium text-red-700">{upErr || error}</p>}
    </div>
  )
}
