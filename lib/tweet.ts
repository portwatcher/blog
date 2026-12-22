export interface TweetReference {
  id: string
  handle: string
}

export type TweetTextPart =
  | { type: 'text', value: string }
  | { type: 'break' }
  | { type: 'link', value: string, href: string }

export interface TweetSummary {
  id: string
  url: string
  authorName: string
  authorHandle: string
  lang: string
  dir: 'ltr' | 'rtl' | 'auto'
  /** Calendar day as `YYYY-MM-DD`, or an empty string when unknown. */
  date: string
  text: TweetTextPart[]
}

export interface TweetOembed {
  url?: string
  author_name?: string
  author_url?: string
  html?: string
}

// Keep in step with `parseTweetUrl` in public/admin/tweet.js.
const tweetUrlPattern = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:twitter|x)\.com\/(?:i\/web|i|(\w{1,15}))\/status(?:es)?\/(\d{1,20})(?:[/?#].*)?$/i
const tweetIdPattern = /^\d{1,20}$/

export const isTweetId = (value: string) => tweetIdPattern.test(value)

export const parseTweetUrl = (value: string): TweetReference | undefined => {
  const match = tweetUrlPattern.exec(value.trim())
  if (!match) {
    return undefined
  }
  return { id: match[2] ?? '', handle: match[1] ?? '' }
}

export const getTweetUrl = ({ id, handle }: TweetReference) =>
  `https://x.com/${handle || 'i'}/status/${id}`

const namedEntities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: '\'',
  nbsp: '\u00a0',
  mdash: '\u2014',
}

const decodeEntities = (value: string) =>
  value.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (entity, hex, decimal, name) => {
    if (name) {
      return namedEntities[String(name).toLowerCase()] ?? entity
    }
    const codePoint = hex ? Number.parseInt(hex, 16) : Number.parseInt(decimal, 10)
    return codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : entity
  })

const readAttribute = (tag: string, name: string) =>
  decodeEntities(new RegExp(`\\s${name}="([^"]*)"`, 'i').exec(tag)?.[1] ?? '')

const stripTags = (html: string) => decodeEntities(html.replace(/<[^>]*>/g, ''))

// Only text, line breaks and http(s) links survive, so the result can be
// rendered as ordinary elements and never as HTML from another site.
const parseTweetText = (html: string) => {
  const parts: TweetTextPart[] = []
  const tokens = /<a\b[^>]*>[\s\S]*?<\/a>|<br\s*\/?>|<[^>]*>|[^<]+/gi

  for (const [token] of html.matchAll(tokens)) {
    if (/^<br/i.test(token)) {
      parts.push({ type: 'break' })
      continue
    }
    if (/^<a\b/i.test(token)) {
      const value = stripTags(token)
      const href = readAttribute(token.slice(0, token.indexOf('>') + 1), 'href')
      parts.push(/^https?:\/\//i.test(href) ? { type: 'link', value, href } : { type: 'text', value })
      continue
    }
    if (!token.startsWith('<')) {
      parts.push({ type: 'text', value: decodeEntities(token) })
    }
  }
  return parts
}

const parseTweetDate = (html: string) => {
  const links = Array.from(html.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi))
  const timestamp = Date.parse(`${stripTags(links.at(-1)?.[1] ?? '')} UTC`)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString().slice(0, 10) : ''
}

export const parseTweetOembed = (id: string, oembed: TweetOembed): TweetSummary | undefined => {
  const html = oembed.html ?? ''
  const paragraph = /(<p\b[^>]*>)([\s\S]*?)<\/p>/i.exec(html)
  if (!paragraph) {
    return undefined
  }

  const handle = /^https?:\/\/(?:www\.)?(?:twitter|x)\.com\/(\w{1,15})\/?$/i.exec(oembed.author_url ?? '')?.[1] ?? ''
  const openingTag = paragraph[1] ?? ''
  const dir = readAttribute(openingTag, 'dir')

  return {
    id,
    url: getTweetUrl({ id, handle }),
    authorName: oembed.author_name || handle,
    authorHandle: handle,
    lang: readAttribute(openingTag, 'lang'),
    dir: dir === 'ltr' || dir === 'rtl' ? dir : 'auto',
    date: parseTweetDate(html.slice(paragraph.index + paragraph[0].length)),
    text: parseTweetText(paragraph[2] ?? ''),
  }
}
