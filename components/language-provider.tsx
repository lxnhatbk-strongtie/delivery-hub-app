'use client'

import React, { createContext, useContext, useEffect, useState } from 'react'
import { refreshAppBadge } from '@/lib/app-badge'

export type Lang = 'vi' | 'en'

type LanguageContextValue = {
  lang: Lang
  setLang: (lang: Lang) => void
  toggleLang: () => void
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: 'en',
  setLang: () => {},
  toggleLang: () => {},
})

const STORAGE_KEY = 'jira-report-lang'
const TITLES: Record<Lang, string> = {
  vi: 'Delivery Hub — Theo dõi tiến độ giao sản phẩm',
  en: 'Delivery Hub — Product Delivery Progress',
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Lang>('en')

  useEffect(() => {
    let alive = true
    queueMicrotask(() => {
      if (!alive) return
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY)
        if (saved === 'en' || saved === 'vi') {
          setLangState(saved)
          document.documentElement.lang = saved
          document.title = TITLES[saved]
          refreshAppBadge()
        }
      } catch {
        // ignore storage errors
      }
    })
    return () => { alive = false }
  }, [])

  const setLang = (next: Lang) => {
    setLangState(next)
    try {
      window.localStorage.setItem(STORAGE_KEY, next)
      document.documentElement.lang = next
      document.title = TITLES[next]
      refreshAppBadge()
    } catch {
      // ignore storage errors
    }
  }

  const toggleLang = () => setLang(lang === 'vi' ? 'en' : 'vi')

  return (
    <LanguageContext.Provider value={{ lang, setLang, toggleLang }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage() {
  return useContext(LanguageContext)
}
