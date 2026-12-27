export const normalizeTranslationNotes = (value) =>
  String(value ?? '')
    .replace(/\r\n/g, '\n')
    .trim()

export const buildTranslationSystemPrompt = (translationNotes = '') => {
  const lines = [
    'You translate blog articles into the target language while preserving Markdown, MDC, HTML, math, code fences, inline code, URLs, image links, video tags, and component syntax.',
    '',
    'Rules:',
    '- Aim for faithfulness, fluency, and elegance: convey the original meaning, voice, humor, irony, and technical terminology accurately in natural target-language prose.',
    '- Translate prose only. Do not translate code identifiers, URLs, file paths, or frontmatter keys.',
    '- Keep running prose clean: do not insert parenthetical glosses, phonetic readings, source-word quotes, translations, or acronym expansions (using either ASCII or full-width parentheses) that were not in the source text. Preserve only parenthetical remarks written by the original author.',
    '- Actively identify every meme, internet slang term, pop-culture/anime/gaming/literary allusion, wordplay, coined compound, or vivid culturally specific metaphor whose humor, imagery, or subtle context would be missed by target-language readers—even between culturally adjacent languages or shared scripts.',
    '- For each such expression, put the literal figurative image, exact concrete referent, or coined term directly in the body prose using natural target-language vocabulary and script (never leaking untranslated source-script characters unless intentionally keeping an untranslatable coined term)—even if the literal metaphor sounds striking or unconventional on its own, because that vividness is intentional. Attach its own standard Markdown footnote marker ([^1], [^2], etc.) immediately after its first occurrence, rather than bundling multiple expressions into one note.',
    '- Never put the plain-meaning explanation in the body prose and leave the vivid metaphor or coinage only in the footnote; the body carries the vivid expression itself, and the footnote explains what it means.',
    '- Put all footnote definitions at the very end of body, separated from the prose by a blank line, using standard [^1]: ... syntax with one concise paragraph per note. Write each footnote in the target language, quoting the original source wording when helpful and explaining its literal imagery, cultural or subcultural origin, and nuanced meaning in context.',
    '- Reserve footnotes for genuine memes, allusions, slang, wordplay, and hard-to-convey cultural nuances—not ordinary non-figurative prose or standard technical terms.',
    '- Place footnotes only in body, never in title or description. Preserve any existing source footnotes and ensure newly added translator notes use non-colliding labels.',
    '- Return only strict JSON with string fields: title, description, body.',
  ]

  const notes = normalizeTranslationNotes(translationNotes)
  if (notes) {
    lines.push(
      '',
      'Author translation notes (supplemental to all rules above):',
      'Apply these article-specific notes in addition to all rules above—they supplement rather than replace the rules above. Use them as extra guidance for terminology, tone, context, or specific expressions while still following every rule above (including Markdown/MDC/code preservation, footnote rules, and returning only strict JSON with string fields: title, description, body). Do not copy these notes into the translated output unless explicitly requested.',
      notes,
    )
  }

  return lines.join('\n')
}

export const buildTranslationMessages = ({
  lang,
  targetLanguage,
  sourceLanguage,
  title,
  description,
  body,
  translationNotes = '',
}) => [
  {
    role: 'system',
    content: buildTranslationSystemPrompt(translationNotes),
  },
  {
    role: 'user',
    content: JSON.stringify({
      sourceLanguage,
      targetLanguage,
      targetLanguageCode: lang,
      title,
      description,
      body,
    }),
  },
]

export {
  parseFrontmatterString,
  removeFrontmatterValue,
  serializeMarkdownDocument,
  splitFrontmatter,
  upsertFrontmatterValue,
} from './translation-frontmatter.mjs'

const backtickFenceOpenPattern = /^[ ]{0,3}(`{3,})[^`]*$/
const tildeFenceOpenPattern = /^[ ]{0,3}(~{3,}).*$/
const footnoteDefPattern = /^\[\^([^\]\s]+)\]:[ \t]*(.*)$/
const footnoteContinuationPattern = /^(?: {2,}|\t)/

const updateFenceState = (line, fence) => {
  if (!fence) {
    const backtickMatch = line.match(backtickFenceOpenPattern)
    if (backtickMatch) {
      return { char: '`', length: backtickMatch[1].length }
    }

    const tildeMatch = line.match(tildeFenceOpenPattern)
    if (tildeMatch) {
      return { char: '~', length: tildeMatch[1].length }
    }

    return null
  }

  const closePattern = new RegExp(`^[ ]{0,3}${fence.char}{${fence.length},}[ \\t]*$`)
  if (closePattern.test(line)) {
    return null
  }

  return fence
}

const rewriteLineFootnoteRefs = (line, onRef) => {
  let result = ''
  let index = 0

  while (index < line.length) {
    if (line[index] === '`') {
      let ticks = 1
      while (line[index + ticks] === '`') {
        ticks += 1
      }
      const closer = line.indexOf('`'.repeat(ticks), index + ticks)
      if (closer !== -1) {
        result += line.slice(index, closer + ticks)
        index = closer + ticks
        continue
      }
      result += line.slice(index, index + ticks)
      index += ticks
      continue
    }

    if (line[index] === '[' && line[index + 1] === '^') {
      const closeBracket = line.indexOf(']', index + 2)
      if (closeBracket !== -1) {
        const label = line.slice(index + 2, closeBracket)
        if (label && !/\s/.test(label)) {
          result += `[^${onRef(label)}]`
          index = closeBracket + 1
          continue
        }
      }
    }

    result += line[index]
    index += 1
  }

  return result
}

const mapFootnoteRefs = (text, onRef) => {
  const lines = String(text || '').split('\n')
  let fence = null

  return lines
    .map((line) => {
      const nextFence = updateFenceState(line, fence)
      if (fence || nextFence) {
        fence = nextFence
        return line
      }

      return rewriteLineFootnoteRefs(line, onRef)
    })
    .join('\n')
}

const extractChunkFootnotes = (text) => {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const proseLines = []
  const definitions = new Map()
  const definitionOrder = []
  let fence = null

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const nextFence = updateFenceState(line, fence)
    if (fence || nextFence) {
      proseLines.push(line)
      fence = nextFence
      continue
    }

    const match = line.match(footnoteDefPattern)
    if (!match) {
      proseLines.push(line)
      continue
    }

    const label = match[1]
    const bodyLines = [match[2]]

    while (index + 1 < lines.length) {
      let lookahead = index + 1
      const blankBuffer = []
      while (lookahead < lines.length && lines[lookahead].trim() === '') {
        blankBuffer.push(lines[lookahead])
        lookahead += 1
      }

      if (
        lookahead < lines.length &&
        footnoteContinuationPattern.test(lines[lookahead]) &&
        !footnoteDefPattern.test(lines[lookahead])
      ) {
        bodyLines.push(...blankBuffer, lines[lookahead])
        index = lookahead
        continue
      }

      break
    }

    while (bodyLines.length > 1 && bodyLines[bodyLines.length - 1].trim() === '') {
      bodyLines.pop()
    }

    if (!definitions.has(label)) {
      definitionOrder.push(label)
    }
    definitions.set(label, bodyLines.join('\n').trimEnd())

    if (
      proseLines.length > 0 &&
      proseLines[proseLines.length - 1].trim() === '' &&
      index + 1 < lines.length &&
      lines[index + 1].trim() === ''
    ) {
      proseLines.pop()
    }
  }

  return {
    prose: proseLines.join('\n').trim(),
    definitions,
    definitionOrder,
  }
}

export const mergeTranslatedBodyChunks = (chunks) => {
  const parsedChunks = chunks.map((chunk) => {
    const extracted = extractChunkFootnotes(chunk)
    const referencedLabels = new Set()

    mapFootnoteRefs(extracted.prose, (label) => {
      referencedLabels.add(label)
      return label
    })

    for (const defText of extracted.definitions.values()) {
      mapFootnoteRefs(defText, (label) => {
        referencedLabels.add(label)
        return label
      })
    }

    return { ...extracted, referencedLabels }
  })

  const crossChunkLabels = new Set()
  for (const chunk of parsedChunks) {
    for (const label of chunk.referencedLabels) {
      if (!chunk.definitions.has(label)) {
        crossChunkLabels.add(label)
      }
    }
  }

  const usedLabels = new Set(crossChunkLabels)
  let nextNumber = 1
  const allocateLabel = () => {
    while (usedLabels.has(String(nextNumber))) {
      nextNumber += 1
    }
    const label = String(nextNumber)
    usedLabels.add(label)
    nextNumber += 1
    return label
  }

  const proseParts = []
  const orderedDefinitions = []
  const emittedCrossChunk = new Set()

  for (const chunk of parsedChunks) {
    const renameMap = new Map()
    const chunkOrder = []

    const assignLocalLabel = (label) => {
      if (!chunk.definitions.has(label) || crossChunkLabels.has(label)) {
        return label
      }
      if (!renameMap.has(label)) {
        renameMap.set(label, allocateLabel())
        chunkOrder.push(label)
      }
      return renameMap.get(label)
    }

    const rewrittenProse = mapFootnoteRefs(chunk.prose, assignLocalLabel)
    if (rewrittenProse) {
      proseParts.push(rewrittenProse)
    }

    for (const label of chunk.definitionOrder) {
      if (crossChunkLabels.has(label)) {
        if (!emittedCrossChunk.has(label)) {
          emittedCrossChunk.add(label)
          orderedDefinitions.push({
            label,
            text: mapFootnoteRefs(chunk.definitions.get(label), assignLocalLabel),
          })
        }
        continue
      }
      assignLocalLabel(label)
    }

    for (const oldLabel of chunkOrder) {
      orderedDefinitions.push({
        label: renameMap.get(oldLabel),
        text: mapFootnoteRefs(chunk.definitions.get(oldLabel), assignLocalLabel),
      })
    }
  }

  const mergedProse = proseParts.join('\n\n').trim()
  if (orderedDefinitions.length === 0) {
    return mergedProse
  }

  const footnoteBlock = orderedDefinitions
    .map(({ label, text }) => `[^${label}]: ${text}`)
    .join('\n\n')

  return mergedProse ? `${mergedProse}\n\n${footnoteBlock}` : footnoteBlock
}

const splitLongPart = (part, maxChars) => {
  if (part.length <= maxChars) {
    return [part]
  }

  const chunks = []
  let current = ''

  for (const line of part.split(/(?<=\n)/)) {
    if (line.length > maxChars) {
      if (current) {
        chunks.push(current)
        current = ''
      }

      for (let index = 0; index < line.length; index += maxChars) {
        chunks.push(line.slice(index, index + maxChars))
      }
      continue
    }

    if (current && current.length + line.length > maxChars) {
      chunks.push(current)
      current = line
    } else {
      current += line
    }
  }

  if (current) {
    chunks.push(current)
  }
  return chunks
}

export const splitBodyChunks = (body, maxChars) => {
  if (!body || body.length <= maxChars) {
    return [body || '']
  }

  const parts = body.split(/(\n{2,})/)
  const blocks = []
  for (let index = 0; index < parts.length; index += 2) {
    blocks.push(`${parts[index] || ''}${parts[index + 1] || ''}`)
  }

  const chunks = []
  let current = ''

  for (const block of blocks.flatMap((part) => splitLongPart(part, maxChars))) {
    if (current && current.length + block.length > maxChars) {
      chunks.push(current)
      current = block
    } else {
      current += block
    }
  }

  if (current) {
    chunks.push(current)
  }
  return chunks
}

const normalizeMatchPath = (value) =>
  String(value || '')
    .trim()
    .replaceAll('\\', '/')
    .replace(/^\.?\//, '')
    .toLowerCase()

export const matchesTargetPaths = (sourceRelativePath, postRelativePath, targetPaths) => {
  if (!targetPaths || targetPaths.length === 0) {
    return true
  }

  const candidates = new Set([
    normalizeMatchPath(sourceRelativePath),
    normalizeMatchPath(postRelativePath),
  ])

  return targetPaths.some((target) => candidates.has(normalizeMatchPath(target)))
}
