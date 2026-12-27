const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const yamlString = (value) => JSON.stringify(String(value ?? ''))

const doubleQuotedEscapeMap = {
  '0': '\0',
  a: '\x07',
  b: '\b',
  t: '\t',
  n: '\n',
  v: '\v',
  f: '\f',
  r: '\r',
  e: '\x1b',
  ' ': ' ',
  '"': '"',
  '/': '/',
  '\\': '\\',
}

const findFrontmatterEntry = (lines, key) => {
  const pattern = new RegExp(`^${escapeRegExp(key)}[ \\t]*:(?:[ \\t]*(.*))?$`)

  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(pattern)
    if (!match) {
      continue
    }

    let scan = index + 1
    let lastContentIndex = index

    while (scan < lines.length) {
      const line = lines[scan]
      if (line.trim() === '') {
        scan += 1
        continue
      }
      if (/^[ \t]/.test(line)) {
        lastContentIndex = scan
        scan += 1
        continue
      }
      break
    }

    return {
      start: index,
      end: lastContentIndex + 1,
      rawEnd: scan,
      inlineValue: match[1] ?? '',
    }
  }

  return null
}

const consumeQuotedNewline = (raw, startIndex) => {
  let index = startIndex + 1
  let blankLines = 0

  while (index < raw.length) {
    let lineStart = index
    while (lineStart < raw.length && (raw[lineStart] === ' ' || raw[lineStart] === '\t')) {
      lineStart += 1
    }
    if (raw[lineStart] === '\n') {
      blankLines += 1
      index = lineStart + 1
      continue
    }
    index = lineStart
    break
  }

  return {
    nextIndex: index,
    replacement: blankLines > 0 ? '\n'.repeat(blankLines) : ' ',
  }
}

const decodeDoubleQuotedYaml = (raw) => {
  let result = ''
  let index = 1

  while (index < raw.length) {
    const char = raw[index]

    if (char === '"') {
      return result
    }

    if (char === '\\') {
      const next = raw[index + 1]
      if (next === undefined) {
        break
      }
      if (next === '\n') {
        index += 2
        while (index < raw.length && (raw[index] === ' ' || raw[index] === '\t')) {
          index += 1
        }
        continue
      }
      const hexLengths = { x: 2, u: 4, U: 8 }
      const hexLen = hexLengths[next]
      if (hexLen) {
        const hex = raw.slice(index + 2, index + 2 + hexLen)
        if (new RegExp(`^[0-9a-fA-F]{${hexLen}}$`).test(hex)) {
          result += String.fromCodePoint(parseInt(hex, 16))
          index += 2 + hexLen
          continue
        }
      }

      result += doubleQuotedEscapeMap[next] ?? next
      index += 2
      continue
    }

    if (char === '\n') {
      result = result.replace(/[ \t]+$/, '')
      const folded = consumeQuotedNewline(raw, index)
      result += folded.replacement
      index = folded.nextIndex
      continue
    }

    result += char
    index += 1
  }

  return result
}

const decodeSingleQuotedYaml = (raw) => {
  let result = ''
  let index = 1

  while (index < raw.length) {
    const char = raw[index]

    if (char === "'") {
      if (raw[index + 1] === "'") {
        result += "'"
        index += 2
        continue
      }
      return result
    }

    if (char === '\n') {
      result = result.replace(/[ \t]+$/, '')
      const folded = consumeQuotedNewline(raw, index)
      result += folded.replacement
      index = folded.nextIndex
      continue
    }

    result += char
    index += 1
  }

  return result
}

const decodeBlockScalar = (headerMatch, continuationLines) => {
  const style = headerMatch[1]
  const indentDigits = headerMatch[2] || headerMatch[5] || ''
  const chomp = headerMatch[3] || headerMatch[4] || ''

  let blockIndent = indentDigits ? Number(indentDigits) : 0
  if (!blockIndent) {
    const firstNonEmpty = continuationLines.find((line) => line.trim() !== '')
    if (!firstNonEmpty) {
      return ''
    }
    blockIndent = firstNonEmpty.match(/^[ ]*/)[0].length
  }

  const dedented = continuationLines.map((line) => {
    if (line.trim() === '') {
      return ''
    }
    if (blockIndent > 0) {
      let stripped = 0
      while (stripped < blockIndent && line[stripped] === ' ') {
        stripped += 1
      }
      return line.slice(stripped)
    }
    return line.replace(/^\t/, '')
  })

  let trailingEmpty = 0
  while (dedented.length > 0 && dedented[dedented.length - 1] === '') {
    dedented.pop()
    trailingEmpty += 1
  }

  if (dedented.length === 0) {
    return ''
  }

  let content = ''
  if (style === '|') {
    content = dedented.join('\n')
  } else {
    let pendingEmpty = 0
    let prevMoreIndented = false

    for (const line of dedented) {
      if (line === '') {
        pendingEmpty += 1
        continue
      }

      const isMoreIndented = /^[ \t]/.test(line)
      if (content !== '') {
        if (prevMoreIndented || isMoreIndented) {
          content += '\n'.repeat(pendingEmpty + 1)
        } else if (pendingEmpty > 0) {
          content += '\n'.repeat(pendingEmpty)
        } else {
          content += ' '
        }
      } else if (pendingEmpty > 0) {
        content += '\n'.repeat(pendingEmpty)
      }

      content += line
      pendingEmpty = 0
      prevMoreIndented = isMoreIndented
    }
  }

  if (chomp === '+') {
    return `${content}\n${'\n'.repeat(trailingEmpty)}`
  }
  return content
}

const foldPlainScalarLines = (lines) => {
  let result = ''
  let pendingEmpty = 0

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) {
      pendingEmpty += 1
      continue
    }

    if (result !== '') {
      result += pendingEmpty > 0 ? '\n'.repeat(pendingEmpty) : ' '
    }
    result += trimmed
    pendingEmpty = 0
  }

  return result
}

export const splitFrontmatter = (content, path = '<document>') => {
  const normalized = String(content || '').replace(/\r\n/g, '\n')
  if (!normalized.startsWith('---\n')) {
    throw new Error(`${path} does not start with YAML frontmatter`)
  }

  // From the end of the opening line, so that empty frontmatter is found as well.
  const end = normalized.indexOf('\n---', 3)
  if (end === -1) {
    throw new Error(`${path} has unterminated YAML frontmatter`)
  }

  const closeEnd = normalized.indexOf('\n', end + 4)
  return {
    frontmatter: normalized.slice(4, Math.max(4, end)),
    body: closeEnd === -1 ? '' : normalized.slice(closeEnd + 1),
  }
}

export const parseFrontmatterString = (frontmatter, key) => {
  const lines = String(frontmatter || '').replace(/\r\n/g, '\n').split('\n')
  const entry = findFrontmatterEntry(lines, key)
  if (!entry) {
    return ''
  }

  const inlineTrimmed = entry.inlineValue.trim()
  const continuationLines = lines.slice(entry.start + 1, entry.rawEnd)

  const blockHeaderMatch = inlineTrimmed.match(
    /^([|>])(?:([1-9])([+-])?|([+-])([1-9])?)?(?:[ \t]+#.*)?$/,
  )
  if (blockHeaderMatch) {
    return decodeBlockScalar(blockHeaderMatch, continuationLines)
  }

  if (inlineTrimmed.startsWith('"')) {
    const combined = [inlineTrimmed, ...continuationLines].join('\n')
    return decodeDoubleQuotedYaml(combined)
  }

  if (inlineTrimmed.startsWith("'")) {
    const combined = [inlineTrimmed, ...continuationLines].join('\n')
    return decodeSingleQuotedYaml(combined)
  }

  if (!inlineTrimmed) {
    const firstNonEmpty = continuationLines.find((line) => line.trim() !== '')
    if (!firstNonEmpty) {
      return ''
    }
    if (
      /^[ \t]+-(?:[ \t]+|$)/.test(firstNonEmpty) ||
      /^[ \t]+[^:\s][^:]*:[ \t]*(?:$|\S)/.test(firstNonEmpty)
    ) {
      return ''
    }
    return foldPlainScalarLines(continuationLines)
  }

  if (
    continuationLines.every((line) => line.trim() === '') &&
    (inlineTrimmed === 'null' || inlineTrimmed === '~')
  ) {
    return ''
  }

  return foldPlainScalarLines([inlineTrimmed, ...continuationLines])
}

export const removeFrontmatterValue = (frontmatter, key) => {
  const lines = String(frontmatter || '').replace(/\r\n/g, '\n').split('\n')
  const entry = findFrontmatterEntry(lines, key)
  if (!entry) {
    return lines.join('\n')
  }

  lines.splice(entry.start, entry.end - entry.start)
  return lines.join('\n')
}

export const upsertFrontmatterValue = (frontmatter, key, value) => {
  const lines = String(frontmatter || '').replace(/\r\n/g, '\n').split('\n')
  const line = `${key}: ${yamlString(value)}`
  const entry = findFrontmatterEntry(lines, key)

  if (entry) {
    lines.splice(entry.start, entry.end - entry.start, line)
    return lines.join('\n')
  }

  while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
    lines.pop()
  }
  lines.push(line)
  return `${lines.join('\n')}\n`
}

export const serializeMarkdownDocument = (frontmatter, body) =>
  `---\n${String(frontmatter || '').trim()}\n---\n${String(body || '').startsWith('\n') ? body : `\n${body || ''}`}`
