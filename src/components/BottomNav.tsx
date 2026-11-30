export type Tab = 'today' | 'skincheck' | 'trend' | 'profile'

const TABS: { id: Tab; label: string }[] = [
  { id: 'today', label: '今日' },
  { id: 'skincheck', label: '测肤' },
  { id: 'trend', label: '趋势' },
  { id: 'profile', label: '档案' },
]

function Icon({ name }: { name: Tab }) {
  const common = {
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.8,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }

  if (name === 'today') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" {...common}>
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4" />
      </svg>
    )
  }

  if (name === 'trend') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" {...common}>
        <path d="M4 17l5-5 4 3 7-8" />
        <path d="M15 7h5v5" />
      </svg>
    )
  }

  if (name === 'skincheck') {
    return (
      <svg viewBox="0 0 24 24" width="22" height="22" {...common}>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
    )
  }

  return (
    <svg viewBox="0 0 24 24" width="22" height="22" {...common}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6" />
    </svg>
  )
}

export function BottomNav({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <nav className="tabbar" aria-label="主导航">
      {TABS.map((item) => (
        <button
          key={item.id}
          type="button"
          className={`tab${tab === item.id ? ' active' : ''}`}
          onClick={() => onChange(item.id)}
          aria-current={tab === item.id ? 'page' : undefined}
        >
          <span className="tab-icon">
            <Icon name={item.id} />
          </span>
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  )
}
