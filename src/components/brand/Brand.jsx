// XPL MineManager brand: hexagon mark (pickaxe + production bars) and the
// "XPL / MineManager / PORTAL" wordmark. Colours from the brand sheet:
// Navy #0A2E4F, Teal #1FB5A0, Amber #F5A003, Slate #F3F5F7.
export const NAVY = '#0A2E4F'
export const TEAL = '#1FB5A0'

// tone 'onLight' draws the outline in navy; 'onDark' in white; 'teal' all teal (icon / favicon)
export function BrandMark({ size = 40, tone = 'onLight', className = '', title = 'XPL MineManager' }) {
  const main = tone === 'onDark' ? '#FFFFFF' : tone === 'teal' ? TEAL : NAVY
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" className={className}
      {...(title ? { role: 'img', 'aria-label': title } : { 'aria-hidden': true, focusable: 'false' })}>
      <path d="M50 7 L87 28.5 L87 71.5 L50 93 L13 71.5 L13 28.5 Z" stroke={main} strokeWidth="7" strokeLinejoin="round" />
      <path d="M13 48 L13 71.5 L33 83" stroke={TEAL} strokeWidth="7" strokeLinejoin="round" strokeLinecap="round" />
      <rect x="29" y="62" width="6" height="16" rx="1.5" fill={TEAL} />
      <rect x="38" y="54" width="6" height="24" rx="1.5" fill={TEAL} />
      <rect x="47" y="64" width="6" height="14" rx="1.5" fill={TEAL} />
      <rect x="62" y="44" width="4.5" height="8" rx="1" fill={main} />
      <rect x="68.5" y="39" width="4.5" height="13" rx="1" fill={main} />
      <rect x="75" y="34" width="4.5" height="18" rx="1" fill={main} />
      <path d="M41 31 L70 76" stroke={main} strokeWidth="7" strokeLinecap="round" />
      <path d="M24 45 Q29 24 59 20" stroke={TEAL} strokeWidth="6.5" strokeLinecap="round" />
    </svg>
  )
}

// Full logo: mark + XPL / MineManager / PORTAL
export function Logo({ tone = 'onLight', size = 'md', className = '' }) {
  const s = { sm: { mark: 34, xpl: 'text-xl', mm: 'text-xs', p: 'text-[8px]' }, md: { mark: 46, xpl: 'text-2xl', mm: 'text-sm', p: 'text-[9px]' }, lg: { mark: 72, xpl: 'text-4xl', mm: 'text-xl', p: 'text-xs' } }[size]
  const ink = tone === 'onDark' ? 'text-white' : 'text-navy'
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <BrandMark size={s.mark} tone={tone} />
      <div className="leading-none text-left">
        <div className={`font-display font-bold tracking-tight ${s.xpl} ${ink}`}>XPL</div>
        <div className={`font-display ${s.mm} ${ink} mt-0.5`}>MineManager</div>
        <div className={`font-display font-semibold ${s.p} text-teal tracking-[0.3em] mt-0.5`}>PORTAL</div>
      </div>
    </div>
  )
}

// Dark "MineManager · ONLINE" pill from the brand sheet
export function StatusBadge({ online }) {
  return (
    <span className="flex items-center gap-1.5 bg-[#061E34] border border-white/10 text-white text-xs font-semibold pl-1.5 pr-1.5 py-1 rounded-full shadow-sm">
      <BrandMark size={18} tone="onDark" title="" />
      <span className="hidden sm:inline font-display">MineManager</span>
      <span className={`hidden sm:inline w-1 h-1 rounded-full ${online ? 'bg-teal' : 'bg-alert'}`} />
      {/* Phones show a coloured dot only, so the header fits in every language */}
      <span className={`sm:hidden w-2.5 h-2.5 rounded-full mr-0.5 ${online ? 'bg-teal' : 'bg-alert'}`} role="img" aria-label={online ? 'Online' : 'Offline'} title={online ? 'Online' : 'Offline'} />
      <span className={`hidden sm:inline px-2 py-0.5 rounded-full text-xs tracking-wider font-bold ${online ? 'bg-teal text-navy' : 'bg-alert text-navy'}`}>
        {online ? 'ONLINE' : 'OFFLINE'}
      </span>
    </span>
  )
}
