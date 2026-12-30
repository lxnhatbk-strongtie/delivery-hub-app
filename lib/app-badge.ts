import { buildBadgedFaviconHref, DEFAULT_FAVICON_HREF } from '@/lib/mention-notifications'

export type BadgeSource = 'jira' | 'smartsheet'

const counts: Record<BadgeSource, number> = {
  jira: 0,
  smartsheet: 0,
}

const TITLE_PREFIX_RE = /^\(\d+\+?\)\s+/
let lastAppliedHref: string | null = null
let headObserverAttached = false

function drawPngFavicon(hasUnread: boolean): string | null {
  try {
    const size = 64
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    // Rounded square Antigravity blue base
    const r = 14
    const pad = 2
    const w = size - pad * 2
    ctx.fillStyle = '#1A73E8'
    ctx.beginPath()
    ctx.moveTo(pad + r, pad)
    ctx.arcTo(pad + w, pad, pad + w, pad + w, r)
    ctx.arcTo(pad + w, pad + w, pad, pad + w, r)
    ctx.arcTo(pad, pad + w, pad, pad, r)
    ctx.arcTo(pad, pad, pad + w, pad, r)
    ctx.closePath()
    ctx.fill()

    // White bars matching Delivery Hub icon
    ctx.fillStyle = '#FFFFFF'
    const drawBar = (x: number, y: number, bw: number, bh: number) => {
      const br = 2
      ctx.beginPath()
      ctx.moveTo(x + br, y)
      ctx.arcTo(x + bw, y, x + bw, y + bh, br)
      ctx.arcTo(x + bw, y + bh, x, y + bh, br)
      ctx.arcTo(x, y + bh, x, y, br)
      ctx.arcTo(x, y, x + bw, y, br)
      ctx.closePath()
      ctx.fill()
    }
    drawBar(12, 38, 10, 15)
    drawBar(27, 29, 10, 24)
    drawBar(42, 20, 10, 33)

    // Checkmark accent
    ctx.strokeStyle = '#FFFFFF'
    ctx.lineWidth = 4
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(13, 27)
    ctx.lineTo(19.5, 33.5)
    ctx.lineTo(31, 17.5)
    ctx.stroke()

    // High-contrast red notification dot (crisp even at 16x16 on pinned Edge/Chrome tabs)
    if (hasUnread) {
      ctx.beginPath()
      ctx.arc(48, 16, 15, 0, Math.PI * 2)
      ctx.fillStyle = '#EF4444'
      ctx.fill()
      ctx.lineWidth = 4.5
      ctx.strokeStyle = '#FFFFFF'
      ctx.stroke()
    }

    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

function applyDocumentTitle(total: number): void {
  const baseTitle = document.title.replace(TITLE_PREFIX_RE, '')
  if (!baseTitle) return
  if (total > 0) {
    const label = total > 99 ? '99+' : String(total)
    document.title = `(${label}) ${baseTitle}`
  } else {
    document.title = baseTitle
  }
}

function syncFaviconLinks(href: string, type: string): void {
  const links = Array.from(
    document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]'),
  )
  if (links.length > 0) {
    for (const link of links) {
      if (link.type !== type) link.type = type
      if (link.getAttribute('href') !== href) link.href = href
    }
  } else {
    const link = document.createElement('link')
    link.rel = 'icon'
    link.type = type
    link.href = href
    document.head.appendChild(link)
  }
}

function ensureHeadObserver(): void {
  if (headObserverAttached || typeof MutationObserver === 'undefined' || !document.head) return
  headObserverAttached = true
  const observer = new MutationObserver(() => {
    if (!lastAppliedHref) return
    const total = counts.jira + counts.smartsheet
    if (total <= 0) return
    const links = Array.from(
      document.head.querySelectorAll<HTMLLinkElement>('link[rel="icon"], link[rel="shortcut icon"]'),
    )
    const needsSync = links.some((l) => l.getAttribute('href') !== lastAppliedHref)
    if (needsSync) {
      syncFaviconLinks(lastAppliedHref, lastAppliedHref.startsWith('data:image/png') ? 'image/png' : 'image/svg+xml')
    }
  })
  observer.observe(document.head, { childList: true, subtree: false })
}

function applyAppBadge(): void {
  if (typeof document === 'undefined') return
  const total = counts.jira + counts.smartsheet
  const hasUnread = total > 0

  const pngHref = drawPngFavicon(hasUnread)
  const href = pngHref ?? (hasUnread ? buildBadgedFaviconHref(total) : DEFAULT_FAVICON_HREF)
  const type = pngHref ? 'image/png' : 'image/svg+xml'

  lastAppliedHref = href
  syncFaviconLinks(href, type)
  ensureHeadObserver()
  applyDocumentTitle(total)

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

export function refreshAppBadge(): void {
  applyAppBadge()
}
