// Save buttons for every form: Save is the big button; Cancel is a plain text link so it
// never looks as important as Save. On phones Save takes the full width.
export function FormActions({ onSave, saveLabel = 'Save entry', onSaveNext, nextLabel, nextTitle, onCancel, disabled, busy, type = 'button' }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
      <button type={type} onClick={onSave} disabled={disabled || busy} className="btn-primary w-full sm:w-auto sm:min-w-[10rem]">{busy ? 'Saving…' : saveLabel}</button>
      {onSaveNext && <button type="button" onClick={onSaveNext} disabled={disabled || busy} className="btn-outline w-full sm:w-auto" title={nextTitle}>{nextLabel}</button>}
      {onCancel && <button type="button" onClick={onCancel} className="min-h-[44px] px-4 text-sm font-semibold text-gray-700 underline underline-offset-2 hover:text-navy sm:ml-1">Cancel</button>}
    </div>
  )
}
