import type { MDCElement, MDCNode, MDCRoot } from '@nuxtjs/mdc'

const narrowBlock = '█'
const wideBlock = '■'
export const redactedFormula = narrowBlock.repeat(3)

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// Characters that take a full em, so a blacked-out line keeps its length.
const wideCharacter = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]|\p{Extended_Pictographic}|[\u{20000}-\u{3ffff}]/u

// Everything about an element is dropped except its place in the structure:
// attributes can hold addresses, alt texts, heading slugs and whole code blocks.
const structuralTags = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'hr', 'br',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd',
  'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
  'pre', 'code', 'strong', 'b', 'em', 'i', 'del', 's', 'u', 'mark', 'small', 'kbd', 'sup', 'sub', 'span',
  'div', 'section', 'figure', 'figcaption',
])
export const isStructuralTag = (tag: string) => structuralTags.has(tag)

const droppedTags = new Set(['input', 'script', 'style', 'template', 'binding'])

/** Replaces every visible character with a block, one for one; spaces stay so lines still wrap. */
export const redactText = (value: string) =>
  Array.from(graphemes.segment(value), ({ segment }) => {
    if (/^\s+$/u.test(segment)) {
      return segment
    }
    return wideCharacter.test(segment) ? wideBlock : narrowBlock
  }).join('')

export const redactedSpan = (value: string): MDCElement => ({
  type: 'element',
  tag: 'span',
  props: { className: ['redacted'], ariaHidden: 'true' },
  children: [{ type: 'text', value }],
})

export const redactedMedia = (): MDCElement => ({
  type: 'element',
  tag: 'span',
  props: { className: ['redacted-media'] },
  children: [],
})

export const isScreenReaderOnly = (node: MDCElement) => {
  const className = node.props?.className ?? node.props?.class
  return (Array.isArray(className) ? className : String(className ?? '').split(' ')).includes('sr-only')
}

const redactNode = (node: MDCNode): MDCNode[] => {
  if (node.type === 'text') {
    return node.value.trim() ? [redactedSpan(redactText(node.value))] : [{ type: 'text', value: node.value }]
  }
  if (node.type !== 'element' || !node.tag || droppedTags.has(node.tag) || isScreenReaderOnly(node)) {
    return []
  }
  if (node.tag === 'mjx-container') {
    return [redactedSpan(redactedFormula)]
  }

  const tag = node.tag === 'a' ? 'span' : node.tag
  if (!structuralTags.has(tag)) {
    // Pictures, videos, embeds and any component this list does not know.
    return [redactedMedia()]
  }
  return [{ type: 'element', tag, props: {}, children: node.children.flatMap(redactNode) }]
}

export const redactBody = (body: MDCRoot): MDCRoot => ({
  type: 'root',
  children: body.children.flatMap(redactNode),
})
