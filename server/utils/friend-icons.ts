import type { FriendLink, FriendLinksDocument } from './friend-links'

const lookupTimeoutMs = 8000
const maxHtmlBytes = 512 * 1024
const foundTtlMs = 24 * 60 * 60 * 1000
const missingTtlMs = 60 * 60 * 1000
// The page shows icons at 44 CSS px, so anything past 2x that is wasted bytes.
const idealIconSize = 96
const requestHeaders = {
  'user-agent': 'Mozilla/5.0 (compatible; blog-friend-links/1.0)',
  accept: 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.5',
}

interface IconCacheEntry {
  icon: string
  expiresAt: number
}

interface IconCandidate {
  href: string
  size: number
  vector: boolean
}

const iconCache = new Map<string, IconCacheEntry>()

const readAttribute = (tag: string, name: string) => {
  const pattern = new RegExp(`\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i')
  const match = pattern.exec(tag)
  return (match?.[1] ?? match?.[2] ?? match?.[3] ?? '').trim()
}

const decodeHref = (href: string) => href.replace(/&amp;/gi, '&')

const readDeclaredSize = (tag: string) => {
  const sizes = readAttribute(tag, 'sizes')
    .split(/\s+/)
    .map((size) => Number.parseInt(size, 10))
    .filter((size) => Number.isFinite(size) && size > 0)
  return sizes.length ? Math.max(...sizes) : 0
}

const readCandidate = (tag: string): IconCandidate | undefined => {
  const rel = readAttribute(tag, 'rel').toLowerCase().split(/\s+/)
  const href = decodeHref(readAttribute(tag, 'href'))
  if (!href || href.startsWith('data:')) {
    return undefined
  }

  const isTouchIcon = rel.includes('apple-touch-icon') || rel.includes('apple-touch-icon-precomposed')
  if (!rel.includes('icon') && !isTouchIcon) {
    return undefined
  }

  const vector = readAttribute(tag, 'type').toLowerCase() === 'image/svg+xml' ||
    /\.svg(?:[?#]|$)/i.test(href) ||
    readAttribute(tag, 'sizes').toLowerCase() === 'any'
  const fallbackSize = isTouchIcon ? 180 : 32

  return {
    href,
    size: readDeclaredSize(tag) || fallbackSize,
    vector,
  }
}

// Sharp enough first, then as small as possible; a vector icon is always sharp.
const scoreCandidate = (candidate: IconCandidate) => {
  if (candidate.vector) {
    return 0
  }
  if (candidate.size >= idealIconSize) {
    return candidate.size - idealIconSize
  }
  return 10000 + idealIconSize - candidate.size
}

export const pickIconFromHtml = (html: string, pageUrl: string) => {
  const head = html.split(/<\/head\s*>/i)[0] ?? html
  const baseTag = /<base\b[^>]*>/i.exec(head)?.[0]
  const baseHref = baseTag ? decodeHref(readAttribute(baseTag, 'href')) : ''
  const candidates = (head.match(/<link\b[^>]*>/gi) ?? [])
    .map(readCandidate)
    .filter((candidate): candidate is IconCandidate => Boolean(candidate))
    .sort((a, b) => scoreCandidate(a) - scoreCandidate(b))

  for (const candidate of candidates) {
    try {
      const base = baseHref ? new URL(baseHref, pageUrl) : new URL(pageUrl)
      const resolved = new URL(candidate.href, base)
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        return resolved.href
      }
    } catch (_error) {
      continue
    }
  }

  return ''
}

const readHtmlPrefix = async (response: Response) => {
  const reader = response.body?.getReader()
  if (!reader) {
    return ''
  }

  const decoder = new TextDecoder()
  let html = ''
  let received = 0
  while (received < maxHtmlBytes) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    received += value.byteLength
    html += decoder.decode(value, { stream: true })
    if (/<\/head\s*>/i.test(html)) {
      break
    }
  }
  await reader.cancel().catch(() => undefined)
  return html
}

const findDeclaredIcon = async (siteUrl: string, signal: AbortSignal) => {
  const response = await fetch(siteUrl, { headers: requestHeaders, redirect: 'follow', signal })
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    return ''
  }
  const html = await readHtmlPrefix(response)
  return pickIconFromHtml(html, response.url || siteUrl)
}

const findRootFavicon = async (siteUrl: string, signal: AbortSignal) => {
  const faviconUrl = new URL('/favicon.ico', siteUrl).href
  const response = await fetch(faviconUrl, { headers: requestHeaders, redirect: 'follow', signal })
  await response.body?.cancel().catch(() => undefined)
  const contentType = response.headers.get('content-type') ?? ''
  if (!response.ok || !contentType.toLowerCase().startsWith('image/')) {
    return ''
  }
  return response.url || faviconUrl
}

const lookupSiteIcon = async (siteUrl: string) => {
  const signal = AbortSignal.timeout(lookupTimeoutMs)
  const declared = await findDeclaredIcon(siteUrl, signal).catch(() => '')
  if (declared) {
    return declared
  }
  return findRootFavicon(siteUrl, signal).catch(() => '')
}

const resolveSiteIcon = async (siteUrl: string) => {
  const cached = iconCache.get(siteUrl)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.icon
  }

  const icon = await lookupSiteIcon(siteUrl)
  // A site that is briefly down keeps the icon found earlier.
  const kept = icon || cached?.icon || ''
  iconCache.set(siteUrl, {
    icon: kept,
    expiresAt: Date.now() + (icon ? foundTtlMs : missingTtlMs),
  })
  return kept
}

const withSiteIcon = async (link: FriendLink): Promise<FriendLink> => {
  if (link.avatar) {
    return link
  }
  return { ...link, icon: await resolveSiteIcon(link.url) }
}

export const resolveFriendIcons = async (document: FriendLinksDocument): Promise<FriendLinksDocument> => ({
  ...document,
  links: await Promise.all(document.links.map(withSiteIcon)),
})
