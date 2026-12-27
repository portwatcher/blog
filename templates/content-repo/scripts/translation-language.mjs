const languageNames = new Map([
  ['en', 'English'],
  ['ja', 'Japanese'],
  ['zh', 'Chinese'],
  ['zh-CN', 'Simplified Chinese'],
  ['zh-TW', 'Traditional Chinese'],
])
const normalizedLanguageNames = new Map(
  Array.from(languageNames, ([code, name]) => [code.toLowerCase(), name]),
)

export const normalizeLanguage = (lang) => String(lang || '').trim().toLowerCase()
const languageBase = (lang) => normalizeLanguage(lang).split('-')[0]
export const languagesAlign = (left, right) => {
  const normalizedLeft = normalizeLanguage(left)
  const normalizedRight = normalizeLanguage(right)

  return normalizedLeft === normalizedRight || languageBase(normalizedLeft) === languageBase(normalizedRight)
}

export const getLanguageName = (lang) =>
  normalizedLanguageNames.get(normalizeLanguage(lang)) ||
  normalizedLanguageNames.get(languageBase(lang)) ||
  String(lang || '')

export const stripMarkdownNoise = (value) =>
  String(value || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/~~~[\s\S]*?~~~/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/!\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*]\([^)]*\)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')

export const countLanguageSignals = (value) => {
  const counts = {
    kana: 0,
    han: 0,
    latin: 0,
  }

  for (const character of value) {
    if (/^[\u3040-\u309f\u30a0-\u30ff\u31f0-\u31ff]$/u.test(character)) {
      counts.kana += 1
    } else if (/^[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]$/u.test(character)) {
      counts.han += 1
    } else if (/^[A-Za-z]$/.test(character)) {
      counts.latin += 1
    }
  }

  return counts
}

export const detectArticleLanguage = ({ title, description, body }) => {
  const cleanTitle = stripMarkdownNoise(title)
  const cleanDescription = stripMarkdownNoise(description)
  const cleanBody = stripMarkdownNoise(String(body || '').slice(0, 30000))
  const titleCounts = countLanguageSignals(cleanTitle)
  const weightedText = [
    cleanTitle,
    cleanTitle,
    cleanTitle,
    cleanTitle,
    cleanTitle,
    cleanDescription,
    cleanDescription,
    cleanDescription,
    cleanBody,
  ].join('\n')
  const counts = countLanguageSignals(weightedText)
  const cjkCount = counts.kana + counts.han
  const kanaRatio = counts.kana / Math.max(1, cjkCount)

  if (titleCounts.kana >= 2 && counts.kana >= 3) {
    return 'ja'
  }
  if (counts.kana >= 80 && kanaRatio >= 0.2) {
    return 'ja'
  }
  if (counts.kana >= 20 && kanaRatio >= 0.35) {
    return 'ja'
  }
  if (counts.han >= 8 && counts.han >= counts.latin * 0.35) {
    return 'zh'
  }
  if (counts.latin >= 20 && counts.latin >= cjkCount * 1.5) {
    return 'en'
  }

  return ''
}
