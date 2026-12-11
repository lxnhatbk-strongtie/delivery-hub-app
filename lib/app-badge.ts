import { buildBadgedFaviconHref, DEFAULT_FAVICON_HREF } from '@/lib/mention-notifications'

export type BadgeSource = 'jira' | 'smartsheet'

const counts: Record<BadgeSource, number> = {
  jira: 0,
  smartsheet: 0,
}

function applyAppBadge(): void {
  if (typeof document === 'undefined') return
  const total = counts.jira + counts.smartsheet
  const href = total > 0 ? buildBadgedFaviconHref(total) : DEFAULT_FAVICON_HREF
  const links = Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]'))
  if (links.length > 0) {
    links.forEach((link) => {
      link.type = 'image/svg+xml'
      link.href = href
    })
  } else {
    const link = document.createElement('link')
    link.rel = 'icon'
    link.type = 'image/svg+xml'
    link.href = href
    document.head.appendChild(link)
  }

  const nav = navigator as Navigator & {
    setAppBadge?: (contents?: number) => Promise<void>
    clearAppBadge?: () => Promise<void>
  }
  if (total > 0) {
    nav.setAppBadge?.(total).catch(() => {})
  } else {
    nav.clearAppBadge?.().catch(() => {})
  }
}

export function setNotificationBadgeCount(source: BadgeSource, count: number): void {
  counts[source] = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
  applyAppBadge()
}
