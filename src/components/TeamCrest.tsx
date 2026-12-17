import { matchData } from '../data/match'

export function TeamCrest({ team, size = 34 }: { team: 'home' | 'away'; size?: number }) {
  const color = team === 'home' ? '#10b981' : '#a855f7'
  const color2 = team === 'home' ? '#047857' : '#6d28d9'
  const label = team === 'home' ? matchData.home.short : matchData.away.short
  const gradientId = `crest-badge-${team}`
  return (
    <svg width={size} height={size * 1.32} viewBox="-22 -26 44 60" aria-hidden="true" style={{ flexShrink: 0, display: 'block' }}>
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.95" />
          <stop offset="100%" stopColor={color2} stopOpacity="0.95" />
        </linearGradient>
      </defs>
      <path d="M-18 -22 L18 -22 L18 6 C18 16 8 24 0 30 C-8 24 -18 16 -18 6 Z" fill={`url(#${gradientId})`} stroke="rgba(255,255,255,0.38)" strokeWidth="1.2" />
      <path d="M-14 -18 L14 -18 L14 5 C14 13 6 20 0 25 C-6 20 -14 13 -14 5 Z" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="0.9" />
      <text x="0" y="-2" textAnchor="middle" fontSize="11" fontWeight="800" fontFamily="'DM Sans', sans-serif" fill="#f4f8fb" letterSpacing="1">{label}</text>
      <circle cx="0" cy="10" r="4.5" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="0.8" />
      <path d="M-4.5 10 H4.5 M0 5.5 V14.5" stroke="rgba(255,255,255,0.4)" strokeWidth="0.6" />
    </svg>
  )
}
