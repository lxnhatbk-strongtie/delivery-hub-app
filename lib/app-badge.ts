import { buildBadgedFaviconHref, DEFAULT_FAVICON_HREF } from '@/lib/mention-notifications'

export type BadgeSource = 'jira' | 'smartsheet'

const counts: Record<BadgeSource, number> = {
  jira: 0,
  smartsheet: 0,
}

const BADGE_LINK_ATTR = 'data-dh-badge'
const TITLE_PREFIX_RE = /^\(\d+\+?\)\s+/

function drawPngBadgeFavicon(total: number): string | null {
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

    if (total > 0) {
      const label = total > 99 ? '99+' : String(total)
      const isSingle = label.length === 1
      const isDouble = label.length === 2

      ctx.fillStyle = '#EF4444'
      ctx.strokeStyle = '#FFFFFF'
      ctx.lineWidth = 3

      if (isSingle) {
        ctx.beginPath()
        ctx.arc(46, 18, 16, 0, Math.PI * 2)
        ctx.fill()
        ctx.stroke()
      } else {
        const bx = isDouble ? 24 : 14
        const bw = isDouble ? 38 : 48
        const by = 2
        const bh = 32
        const br = 16
        ctx.beginPath()
        ctx.moveTo(bx + br, by)
        ctx.arcTo(bx + bw, by, bx + bw, by + bh, br)
        ctx.arcTo(bx + bw, by + bh, bx, by + bh, br)
        ctx.arcTo(bx, by + bh, bx, by, br)
        ctx.arcTo(bx, by, bx + bw, by, br)
        ctx.closePath()
        ctx.fill()
        ctx.stroke()
      }

      ctx.fillStyle = '#FFFFFF'
      ctx.font = `700 ${isSingle ? 24 : isDouble ? 21 : 18}px Arial, Helvetica, sans-serif`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, isSingle ? 46 : isDouble ? 43 : 38, 19)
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

function applyAppBadge(): void {
  if (typeof document === 'undefined') return
  const total = counts.jira + counts.smartsheet

  // Remove only our own dynamic badge favicon link (never touch Next.js managed <link> nodes)
  document.head.querySelectorAll(`link[${BADGE_LINK_ATTR}="1"]`).forEach((el) => el.remove())

  const pngHref = drawPngBadgeFavicon(total)
  const link = document.createElement('link')
  link.rel = 'icon'
  link.setAttribute(BADGE_LINK_ATTR, '1')
  if (pngHref) {
    link.type = 'image/png'
    link.href = pngHref
  } else {
    link.type = 'image/svg+xml'
    link.href = total > 0 ? buildBadgedFaviconHref(total) : DEFAULT_FAVICON_HREF
  }
  document.head.appendChild(link)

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
