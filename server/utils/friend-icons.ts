import { createHash } from 'node:crypto'
import type { FriendLink, FriendLinksDocument } from './friend-links'

const lookupTimeoutMs = 10000
const maxHtmlBytes = 512 * 1024
const maxIconBytes = 512 * 1024
const maxDeclaredIconsTried = 3
const foundTtlMs = 24 * 60 * 60 * 1000
const missingTtlMs = 60 * 60 * 1000
// The page shows icons at 44 CSS px, so anything past 2x that is wasted bytes.
const idealIconSize = 96
const requestHeaders = {
  'user-agent': 'Mozilla/5.0 (compatible; blog-friend-links/1.0)',
  accept: 'text/html,application/xhtml+xml,image/*;q=0.9,*/*;q=0.5',
}

const servedIconTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/svg+xml',
  'image/x-icon',
  'image/vnd.microsoft.icon',
])

export interface StoredFriendIcon {
  body: Uint8Array
  contentType: string
}

interface SiteIconEntry {
  key: string
  expiresAt: number
}

interface IconCandidate {
  href: string
  size: number
  vector: boolean
}

const siteIcons = new Map<string, SiteIconEntry>()
const storedIcons = new Map<string, StoredFriendIcon>()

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

export const listIconsFromHtml = (html: string, pageUrl: string) => {
  const head = html.split(/<\/head\s*>/i)[0] ?? html
  const baseTag = /<base\b[^>]*>/i.exec(head)?.[0]
  const baseHref = baseTag ? decodeHref(readAttribute(baseTag, 'href')) : ''
  const candidates = (head.match(/<link\b[^>]*>/gi) ?? [])
    .map(readCandidate)
    .filter((candidate): candidate is IconCandidate => Boolean(candidate))
    .sort((a, b) => scoreCandidate(a) - scoreCandidate(b))
  const urls: string[] = []

  for (const candidate of candidates) {
    try {
      const base = baseHref ? new URL(baseHref, pageUrl) : new URL(pageUrl)
      const resolved = new URL(candidate.href, base)
      const isHttp = resolved.protocol === 'http:' || resolved.protocol === 'https:'
      if (isHttp && !urls.includes(resolved.href)) {
        urls.push(resolved.href)
      }
    } catch (_error) {
      continue
    }
  }

  return urls
}

const readBodyPrefix = async (response: Response, maxBytes: number, isEnough?: (chunks: Uint8Array[]) => boolean) => {
  const reader = response.body?.getReader()
  if (!reader) {
    return undefined
  }

  const chunks: Uint8Array[] = []
  let received = 0
  let complete = false
  while (received <= maxBytes) {
    const { done, value } = await reader.read()
    if (done) {
      complete = true
      break
    }
    received += value.byteLength
    chunks.push(value)
    if (isEnough?.(chunks)) {
      break
    }
  }
  await reader.cancel().catch(() => undefined)
  return { chunks, complete }
}

const findDeclaredIcons = async (siteUrl: string, signal: AbortSignal) => {
  const response = await fetch(siteUrl, { headers: requestHeaders, redirect: 'follow', signal })
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    return []
  }

  const decoder = new TextDecoder()
  let html = ''
  await readBodyPrefix(response, maxHtmlBytes, (chunks) => {
    html += decoder.decode(chunks[chunks.length - 1], { stream: true })
    return /<\/head\s*>/i.test(html)
  })
  return listIconsFromHtml(html, response.url || siteUrl)
}

const readIconType = (response: Response, iconUrl: string) => {
  const contentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  if (servedIconTypes.has(contentType)) {
    return contentType
  }
  // Plenty of servers hand out .ico files without a proper type.
  if (/\.ico(?:[?#]|$)/i.test(iconUrl)) {
    return 'image/x-icon'
  }
  return ''
}

const downloadIcon = async (iconUrl: string, signal: AbortSignal): Promise<StoredFriendIcon | undefined> => {
  const response = await fetch(iconUrl, { headers: requestHeaders, redirect: 'follow', signal })
  const contentType = response.ok ? readIconType(response, iconUrl) : ''
  if (!contentType) {
    await response.body?.cancel().catch(() => undefined)
    return undefined
  }

  const prefix = await readBodyPrefix(response, maxIconBytes)
  if (!prefix?.complete) {
    return undefined
  }

  const body = Buffer.concat(prefix.chunks)
  return body.byteLength ? { body, contentType } : undefined
}

const lookupSiteIcon = async (siteUrl: string) => {
  const signal = AbortSignal.timeout(lookupTimeoutMs)
  const declared = await findDeclaredIcons(siteUrl, signal).catch(() => [])
  const iconUrls = [...declared.slice(0, maxDeclaredIconsTried), new URL('/favicon.ico', siteUrl).href]

  for (const iconUrl of iconUrls) {
    const icon = await downloadIcon(iconUrl, signal).catch(() => undefined)
    if (icon) {
      return icon
    }
  }
  return undefined
}

const storeIcon = (icon: StoredFriendIcon) => {
  const key = createHash('sha256').update(icon.contentType).update(icon.body).digest('hex').slice(0, 20)
  storedIcons.set(key, icon)
  return key
}

const dropUnusedIcons = () => {
  const used = new Set(Array.from(siteIcons.values(), (entry) => entry.key))
  for (const key of storedIcons.keys()) {
    if (!used.has(key)) {
      storedIcons.delete(key)
    }
  }
}

const resolveSiteIconKey = async (siteUrl: string) => {
  const cached = siteIcons.get(siteUrl)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.key
  }

  const icon = await lookupSiteIcon(siteUrl)
  // A site that is briefly down keeps the icon found earlier.
  const key = icon ? storeIcon(icon) : cached?.key ?? ''
  siteIcons.set(siteUrl, {
    key,
    expiresAt: Date.now() + (icon ? foundTtlMs : missingTtlMs),
  })
  return key
}

const withSiteIcon = async (link: FriendLink): Promise<FriendLink> => {
  if (link.avatar) {
    return link
  }
  return { ...link, icon: await resolveSiteIcon(link.url) }
}

export const friendIconRoute = '/api/friends/icon'

/** Address on this server of a copy of the site's icon, or an empty string. */
export const resolveSiteIcon = async (siteUrl: string) => {
  const key = await resolveSiteIconKey(siteUrl)
  return key ? `${friendIconRoute}/${key}` : ''
}

export const getStoredFriendIcon = (key: string) => storedIcons.get(key)

/**
 * Icons are copied to this server and handed out from our own address, because
 * many sites forbid other pages from loading their images directly.
 */
export const resolveFriendIcons = async (document: FriendLinksDocument): Promise<FriendLinksDocument> => {
  const links = await Promise.all(document.links.map(withSiteIcon))
  dropUnusedIcons()
  return { ...document, links }
}
