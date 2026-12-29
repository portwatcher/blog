// Keep in step with `marker` in the site's server/utils/career-private-text.ts.
const marker = '^^'
const markedText = /\^\^([\s\S]*?)\^\^/g

const countMarkers = (text) => text.split(marker).length - 1

/** The tokens in a text, sorted; anything else between or beside markers makes the list differ. */
export const listSecretTokens = (text) => {
  const tokens = [...text.matchAll(/\^\^\d+\^\^/g)].map(([token]) => token).sort()
  return countMarkers(text) === tokens.length * 2 ? tokens : [...tokens, 'broken']
}

/**
 * Swaps the text between ^^ and ^^ for numbered tokens, so that it is never
 * sent anywhere, and returns how to put it back. A paragraph in which it is not
 * certain what belongs to a pair is withheld as a whole, as the site hides it.
 */
export const hideTranslationSecrets = (body) => {
  const secrets = []
  const hold = (text) => {
    secrets.push(text)
    return `${marker}${secrets.length}${marker}`
  }

  // Paragraphs at even positions, the blank lines between them at odd ones.
  const parts = body.split(/((?:\r?\n[ \t]*){2,})/)
  const unpaired = parts.flatMap((part, index) => countMarkers(part) % 2 ? [index] : [])
  const first = unpaired[0] ?? parts.length
  const last = unpaired.at(-1) ?? parts.length - 1

  const hidePart = (part) => {
    const isUnclear = [...part.matchAll(markedText)].some(([, text]) => /[\n|]/.test(text))
    return isUnclear ? hold(part) : part.replace(markedText, (pair) => hold(pair))
  }
  const text = [
    ...parts.slice(0, first).map(hidePart),
    ...(unpaired.length > 0 ? [hold(parts.slice(first, last + 1).join(''))] : []),
    ...parts.slice(last + 1).map(hidePart),
  ].join('')

  return {
    text,
    restore: (translated) => translated.replace(/\^\^(\d+)\^\^/g, (token, number) => secrets[number - 1] ?? token),
  }
}
