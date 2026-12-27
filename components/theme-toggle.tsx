'use client'

import { Moon, Sun } from 'lucide-react'
import { useTheme } from 'next-themes'
import { Button } from '@/components/ui/button'
import { useLanguage } from '@/components/language-provider'

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const { lang } = useLanguage()

  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-8 w-8 rounded-full border bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
      onClick={() => setTheme(resolvedTheme === 'dark' ? 'light' : 'dark')}
      title={lang === 'vi' ? 'Chuyển giao diện sáng/tối' : 'Toggle theme'}
    >
      <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
      <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
      <span className="sr-only">{lang === 'vi' ? 'Chuyển giao diện sáng/tối' : 'Toggle theme'}</span>
    </Button>
  )
}
