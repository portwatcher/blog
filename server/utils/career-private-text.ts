import type { MDCElement, MDCNode, MDCRoot } from '@nuxtjs/mdc'
import {
  isScreenReaderOnly,
  isStructuralTag,
  redactedFormula,
  redactedMedia,
  redactedSpan,
  redactText,
} from './career-redaction'

/** Put on both sides of the words to black out. Keep in step with public/admin and the content repo scripts. */
const marker = '^^'

// Markers pair up within one stretch of text; these do not interrupt it.
const inlineTags = new Set([
  'a', 'strong', 'b', 'em', 'i', 'del', 's', 'u', 'mark', 'small', 'kbd', 'sup', 'sub', 'span', 'code', 'br', 'img',
  'mjx-container',
])
// Safe to keep on an element that holds private words. An id, address or copy of the code may repeat them.
const harmlessProps = new Set(['className', 'class', 'start', 'align'])

const countMarkers = (value: string) => value.split(marker).length - 1
const hasMarker = (value: unknown) => (JSON.stringify(value) ?? '').includes(marker)
const isFormula = (node: MDCElement) => node.tag === 'mjx-container'

/** Counts the markers in every stretch of text, numbered in reading order. */
const countByStretch = (nodes: MDCNode[]) => {
  const counts = [0]
  const visit = (node: MDCNode) => {
    if (node.type === 'text') {
      counts[counts.length - 1] = (counts.at(-1) ?? 0) + countMarkers(node.value)
      return
    }
    if (node.type !== 'element' || isFormula(node)) {
      return
    }
    const interrupts = !inlineTags.has(node.tag ?? '')
    if (interrupts) {
      counts.push(0)
    }
    node.children.forEach(visit)
    if (interrupts) {
      counts.push(0)
    }
  }
  nodes.forEach(visit)
  return counts
}

const keepHarmlessProps = (props: MDCElement['props']) =>
  Object.fromEntries(Object.entries(props ?? {}).filter(([name, value]) => harmlessProps.has(name) && !hasMarker(value)))

/**
 * Blacks out the words between two markers. When a marker lacks its partner
 * nobody can tell which side was meant, so the whole stretch goes, along with
 * everything up to the next one like it.
 */
export const redactMarkedText = (body: MDCRoot): { body: MDCRoot, hidden: string[] } => {
  const unpaired = countByStretch(body.children).flatMap((count, index) => count % 2 ? [index] : [])
  const first = unpaired[0] ?? Number.POSITIVE_INFINITY
  const last = unpaired.at(-1) ?? Number.NEGATIVE_INFINITY
  const hidden: string[] = []
  let stretch = 0
  let isOpen = false
  let words = ''

  const isHiding = () => isOpen || (stretch >= first && stretch <= last)
  const finishWords = () => {
    if (words.trim()) {
      hidden.push(words.trim())
    }
    words = ''
  }
  const nextStretch = () => {
    finishWords()
    isOpen = false
    stretch += 1
  }

  const redactValue = (value: string): MDCNode[] =>
    value.split(marker).flatMap((part, index): MDCNode[] => {
      if (index > 0) {
        if (isOpen) {
          finishWords()
        }
        isOpen = !isOpen
      }
      if (!part) {
        return []
      }
      if (!isHiding()) {
        return [{ type: 'text', value: part }]
      }
      words += part
      return part.trim() ? [redactedSpan(redactText(part))] : [{ type: 'text', value: part }]
    })

  const visitChildren = (nodes: MDCNode[]) => {
    const results = nodes.map(visit)
    return {
      nodes: results.flatMap((result) => result.nodes),
      isTouched: results.some(({ isTouched }) => isTouched),
    }
  }

  const visitElement = (node: MDCElement): { nodes: MDCNode[], isTouched: boolean } => {
    const startsHidden = isHiding()
    if (isFormula(node)) {
      const isTouched = startsHidden || hasMarker(node)
      return { nodes: isTouched ? [redactedSpan(redactedFormula)] : [node], isTouched }
    }

    const { nodes: children, isTouched: hasTouchedChild } = visitChildren(node.children)
    if (!startsHidden && !hasTouchedChild && !hasMarker(node.props)) {
      return { nodes: [node], isTouched: false }
    }
    if (startsHidden && (node.tag === 'input' || isScreenReaderOnly(node))) {
      return { nodes: [], isTouched: true }
    }

    // A link is dropped even when only part of its text is private: its address tends to say the rest.
    const tag = node.tag === 'a' ? 'span' : node.tag ?? ''
    return {
      nodes: isStructuralTag(tag)
        ? [{ type: 'element', tag, props: keepHarmlessProps(node.props), children }]
        : [redactedMedia()],
      isTouched: true,
    }
  }

  const visit = (node: MDCNode): { nodes: MDCNode[], isTouched: boolean } => {
    if (node.type === 'text') {
      const isTouched = isHiding() || node.value.includes(marker)
      return { nodes: isTouched ? redactValue(node.value) : [node], isTouched }
    }
    if (node.type !== 'element') {
      const isTouched = isHiding() || hasMarker(node)
      return { nodes: isTouched ? [] : [node], isTouched }
    }
    if (inlineTags.has(node.tag ?? '')) {
      return visitElement(node)
    }
    nextStretch()
    const result = visitElement(node)
    nextStretch()
    return result
  }

  const { nodes } = visitChildren(body.children)
  finishWords()
  return { body: { type: 'root', children: nodes }, hidden }
}

/**
 * Whether a translation hides exactly what its source hides. Until it has been
 * made anew, one from before some words were marked still spells them out.
 */
export const hidesSameText = (source: MDCRoot, translation: MDCRoot) => {
  const list = (body: MDCRoot) => JSON.stringify(redactMarkedText(body).hidden.sort())
  return list(source) === list(translation)
}
