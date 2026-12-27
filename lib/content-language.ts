const languageLabels: Record<string, string> = {
  zh: '中文',
  en: 'English',
  ja: '日本語',
}

const normalizeLanguage = (lang: unknown) => String(lang ?? '').trim().toLowerCase()

/** The language without its region or script: "zh-TW" gives "zh". */
export const languageBase = (lang: unknown) => normalizeLanguage(lang).split('-')[0]

export const languagesAlign = (left: unknown, right: unknown) => languageBase(left) === languageBase(right)

export const getLanguageLabel = (lang: string, originalLang: string) => {
  const label = languageLabels[languageBase(lang)] || lang.toUpperCase()
  return languagesAlign(lang, originalLang) ? `${label}(original)` : label
}

export const parseLanguageList = (value: unknown) =>
  String(value ?? '')
    .split(',')
    .map((lang) => lang.trim())
    .filter(Boolean)
