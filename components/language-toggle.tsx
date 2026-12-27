'use client'

import { Globe } from 'lucide-react'
import { useLanguage } from '@/components/language-provider'
import { cn } from '@/lib/utils'

export function LanguageToggle() {
  const { lang, setLang } = useLanguage()

  return (
    <div
      className="inline-flex h-8 items-center gap-0.5 rounded-full border bg-card px-1 py-0.5 text-xs font-medium"
      role="group"
      aria-label={lang === 'vi' ? 'Chuyển đổi ngôn ngữ' : 'Switch language'}
    >
      <Globe className="mx-1 h-3.5 w-3.5 text-muted-foreground" />
      <button
        type="button"
        onClick={() => setLang('vi')}
        aria-pressed={lang === 'vi'}
        className={cn(
          'rounded-full px-2 py-0.5 transition-colors',
          lang === 'vi'
            ? 'bg-primary text-primary-foreground shadow-sm'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        VI
      </button>
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={cn(
          'rounded-full px-2 py-0.5 transition-colors',
          lang === 'en'
            ? 'bg-primary text-primary-foreground shadow-sm'
            : 'text-muted-foreground hover:text-foreground',
        )}
      >
        EN
      </button>
    </div>
  )
}
