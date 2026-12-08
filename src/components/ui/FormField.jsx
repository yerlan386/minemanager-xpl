import { useId } from 'react'
import { Mic, MicOff } from 'lucide-react'
import { useVoiceInput } from '../../hooks/useVoiceInput'

// One label per field, required mark shown once, error in plain words right under the field.
export function FormField({ label, error, required, children, hint, id }) {
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={id} className="block text-sm font-semibold text-gray-800">
          {label}{required && <span className="text-red-600 ml-1" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {hint && !error && <p className="text-xs text-gray-600">{hint}</p>}
      {error && <p role="alert" className="text-sm font-medium text-red-700">{error}</p>}
    </div>
  )
}

const errCls = error => error ? ' border-red-500 focus:border-red-600 focus:ring-red-600' : ''

export function Input({ label, error, required, hint, id, className = '', ...props }) {
  const auto = useId(); const fid = id || auto
  return (
    <FormField label={label} error={error} required={required} hint={hint} id={fid}>
      <input id={fid} className={`form-input${errCls(error)} ${className}`} aria-invalid={!!error} aria-required={required || undefined} {...props} />
    </FormField>
  )
}

export function Select({ label, error, required, hint, options = [], placeholder, id, ...props }) {
  const auto = useId(); const fid = id || auto
  return (
    <FormField label={label} error={error} required={required} hint={hint} id={fid}>
      <select id={fid} className={`form-select${errCls(error)}`} aria-invalid={!!error} aria-required={required || undefined} {...props}>
        {placeholder && <option value="">{placeholder}</option>}
        {options.map(o => (
          <option key={typeof o === 'string' ? o : o.value} value={typeof o === 'string' ? o : o.value}>
            {typeof o === 'string' ? o : o.label}
          </option>
        ))}
      </select>
    </FormField>
  )
}

// Voice input fills comment fields only, never numbers, weights or seal numbers.
export function VoiceTextarea({ label, error, required, hint, value, onChange, rows = 3, placeholder, name, disabled, id }) {
  const auto = useId(); const fid = id || auto
  const { listening, start, stop, supported } = useVoiceInput(transcript => {
    onChange({ target: { name, value: (value ? value + ' ' : '') + transcript } })
  })
  return (
    <FormField label={label} error={error} required={required} hint={hint} id={fid}>
      <div className="relative">
        <textarea id={fid} className={`form-textarea pr-14${errCls(error)}`} rows={rows} value={value}
          onChange={onChange} name={name} placeholder={placeholder} disabled={disabled} />
        {supported && !disabled && (
          <button type="button" onClick={listening ? stop : start}
            className={`absolute bottom-2 right-2 p-2.5 rounded-lg transition-colors ${
              listening ? 'bg-red-100 text-red-700 animate-pulse' : 'bg-gray-100 text-gray-600 hover:bg-navy hover:text-white'}`}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}>
            {listening ? <MicOff size={18} /> : <Mic size={18} />}
          </button>
        )}
      </div>
    </FormField>
  )
}

// Shows a plain-words message as soon as a number is out of range (no negatives unless
// the field allows them, never above max). Save handlers and the database check again.
export function NumberInput({ label, error, required, hint, prefix, suffix, id, allowNegative = false, ...props }) {
  const auto = useId(); const fid = id || auto
  const v = props.value === '' || props.value == null ? null : Number(props.value)
  if (!error && v !== null) {
    const name = label || 'This number'
    if (Number.isNaN(v)) error = `${name} must be a number.`
    else if (!allowNegative && v < 0) error = `${name} cannot be negative.`
    else if (props.max !== undefined && props.max !== '' && v > Number(props.max)) error = `${name} cannot be more than ${props.max}.`
  }
  return (
    <FormField label={label} error={error} required={required} hint={hint} id={fid}>
      <div className="relative">
        {prefix && <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-600 text-sm font-medium">{prefix}</span>}
        <input id={fid} type="number" inputMode="decimal" onWheel={e => e.currentTarget.blur()}
          className={`form-input ${prefix ? 'pl-8' : ''} ${suffix ? 'pr-12' : ''}${errCls(error)}`}
          aria-invalid={!!error} aria-required={required || undefined} {...props} />
        {suffix && <span className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-600 text-sm font-medium">{suffix}</span>}
      </div>
    </FormField>
  )
}
