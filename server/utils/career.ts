import type { MDCNode, MDCRoot } from '@nuxtjs/mdc'
import {
  parseMonth,
  sortCareerEntries,
  type CareerContent,
  type CareerDocument,
  type CareerEntry,
} from '../../lib/career'
import { languagesAlign } from '../../lib/content-language'
import { hidesSameText, redactMarkedText } from './career-private-text'
import { redactBody, redactText } from './career-redaction'
import { resolveSiteIcon } from './friend-icons'

export const careerProfileFile = 'career/profile.md'
export const careerExperiencesFolder = 'career/experiences'
const translationPath = /^career\/translations\/([^/]+)\/(.+)$/
const translatedFields = ['heading', 'organization', 'location', 'position']

export interface CareerSource {
  relativePath: string
  data: Record<string, unknown>
  body: MDCRoot
}

type IconResolver = (siteUrl: string) => Promise<string>

const emptyBody: MDCRoot = { type: 'root', children: [] }

export const emptyCareer: CareerContent = {
  originalLang: '',
  original: { heading: '', profile: emptyBody, entries: [] },
  translations: {},
}

const readText = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''

const isOn = (value: unknown) => value === true || value === 'true'

const isPublishable = ({ relativePath, data }: CareerSource) => {
  if (relativePath === careerProfileFile) {
    return true
  }
  if (!relativePath.startsWith(`${careerExperiencesFolder}/`)) {
    return false
  }
  if (!readText(data.organization) || !parseMonth(data.start)) {
    console.warn(`Skipped ${relativePath}: a career entry needs an organization and a start month.`)
    return false
  }
  return true
}

/**
 * Numbers the locations in the order they first come up. Private entries take no
 * part: neither a number nor a gap in the numbers may hint at where they were.
 */
const numberPlaces = (sources: CareerSource[]) => {
  const located = sources
    .filter(({ data }) => !isOn(data.private) && readText(data.location))
    .map(({ relativePath, data }) => ({
      relativePath,
      start: parseMonth(data.start),
      end: parseMonth(data.end),
      place: readText(data.location).toLowerCase().replace(/\s+/g, ' '),
    }))
  const places = [...new Set(sortCareerEntries(located).map(({ place }) => place))]
  return new Map(located.map(({ relativePath, place }) => [relativePath, places.indexOf(place) + 1]))
}

const normalizeEntry = ({ data, body }: CareerSource, place: number): Omit<CareerEntry, 'id'> => {
  const isPrivate = isOn(data.private)
  const conceal = isPrivate ? redactText : (value: string) => value

  return {
    kind: data.kind === 'education' ? 'education' : 'work',
    organization: conceal(readText(data.organization)),
    location: conceal(readText(data.location)),
    position: conceal(readText(data.position)),
    start: parseMonth(data.start),
    end: isOn(data.current) ? '' : parseMonth(data.end),
    private: isPrivate,
    place: isPrivate ? 0 : place,
    body: isPrivate ? redactBody(body) : redactMarkedText(body).body,
  }
}

const readLinkedSite = (node: MDCNode) => {
  if (node.type !== 'element' || node.tag !== 'a') {
    return ''
  }
  const href = String(node.props?.href ?? '')
  return /^https?:\/\//i.test(href) && URL.canParse(href) ? href : ''
}

const listLinkedSites = (nodes: MDCNode[]): string[] =>
  nodes.flatMap((node) => {
    if (node.type !== 'element') {
      return []
    }
    const site = readLinkedSite(node)
    return site ? [site] : listLinkedSites(node.children)
  })

const addLinkIcons = <T extends MDCNode>(nodes: T[], icons: Map<string, string>): T[] =>
  nodes.map((node) => {
    if (node.type !== 'element') {
      return node
    }
    const icon = icons.get(readLinkedSite(node))
    return {
      ...node,
      props: icon ? { ...node.props, icon } : node.props,
      children: addLinkIcons(node.children, icons),
    }
  })

const withLinkIcons = async (career: CareerDocument, resolveIcon: IconResolver): Promise<CareerDocument> => {
  const bodies = [career.profile, ...career.entries.map(({ body }) => body)]
  const sites = [...new Set(bodies.flatMap(({ children }) => listLinkedSites(children)))]
  const icons = new Map(await Promise.all(
    sites.map(async (site) => [site, await resolveIcon(site)] as const)
  ))
  const decorate = (body: MDCRoot): MDCRoot => ({ ...body, children: addLinkIcons(body.children, icons) })

  return {
    ...career,
    profile: decorate(career.profile),
    entries: career.entries.map((entry) => ({ ...entry, body: decorate(entry.body) })),
  }
}

const buildDocument = (sources: CareerSource[], places: Map<string, number>): CareerDocument => {
  const profile = sources.find(({ relativePath }) => relativePath === careerProfileFile)
  const entries = sources
    .filter((source) => source !== profile)
    .map((source) => normalizeEntry(source, places.get(source.relativePath) ?? 0))

  return {
    heading: readText(profile?.data.heading),
    profile: profile ? redactMarkedText(profile.body).body : emptyBody,
    // Numbered rather than named after the file, whose name gives a private entry away.
    // The order depends on dates alone, so an entry has the same id in every language.
    entries: sortCareerEntries(entries).map((entry, index) => ({ ...entry, id: `experience-${index + 1}` })),
  }
}

/** Takes the words from the translation and everything else, privacy included, from the source. */
const translateSource = (source: CareerSource, translation: CareerSource | undefined): CareerSource => {
  if (!translation || isOn(source.data.private)) {
    return source
  }
  if (translation.body.children.length > 0 && !hidesSameText(source.body, translation.body)) {
    return source
  }
  const words = translatedFields
    .filter((field) => readText(source.data[field]) && readText(translation.data[field]))
    .map((field) => [field, translation.data[field]])
  return {
    ...source,
    data: { ...source.data, ...Object.fromEntries(words) },
    body: translation.body.children.length > 0 ? translation.body : source.body,
  }
}

const groupTranslations = (sources: CareerSource[]) => {
  const languages = new Map<string, Map<string, CareerSource>>()
  for (const source of sources) {
    const [, lang, path] = translationPath.exec(source.relativePath) ?? []
    if (!lang) {
      continue
    }
    const translations = languages.get(lang) ?? new Map<string, CareerSource>()
    languages.set(lang, translations.set(`career/${path}`, source))
  }
  return languages
}

/**
 * Private entries and passages are blacked out here, before the content is cached, so their
 * text is out of reach of every route and page that reads it.
 */
export const buildCareer = async (
  files: CareerSource[],
  resolveIcon: IconResolver = resolveSiteIcon
): Promise<CareerContent> => {
  const sources = files.filter(isPublishable)
  // From the original, because translations may spell one place in several ways.
  const places = numberPlaces(sources)
  const icons = new Map<string, Promise<string>>()
  const resolveIconOnce: IconResolver = (site) => {
    const icon = icons.get(site) ?? resolveIcon(site)
    icons.set(site, icon)
    return icon
  }

  const translations: CareerContent['translations'] = {}
  let originalLang = readText(sources.find(({ relativePath }) => relativePath === careerProfileFile)?.data.lang)
  for (const [lang, translated] of groupTranslations(files)) {
    const translatedSources = sources.map((source) => translateSource(source, translated.get(source.relativePath)))
    if (translatedSources.every((source, index) => source === sources[index])) {
      continue
    }
    translations[lang] = await withLinkIcons(buildDocument(translatedSources, places), resolveIconOnce)
    originalLang ||= readText([...translated.values()][0]?.data.sourceLang)
  }

  return {
    originalLang,
    original: await withLinkIcons(buildDocument(sources, places), resolveIconOnce),
    translations,
  }
}

/** Finds the version to show, falling back to the original, and lists the ones to choose from. */
export const selectCareerVersion = (
  { originalLang, original, translations }: CareerContent,
  { translationLanguages, originalLanguage }: { translationLanguages: string[], originalLanguage: string },
  requestedLang: string
) => {
  const codes = Object.keys(translations)
  // Translations written by hand need not say what they were made from.
  const sourceLang = originalLang || (codes.length > 0 ? originalLanguage : '')
  const versions = translationLanguages.flatMap((lang) => {
    const code = codes.find((candidate) => languagesAlign(candidate, lang))
    return code && !languagesAlign(code, sourceLang) ? [{ lang, career: translations[code] }] : []
  })
  const selected = versions.find(({ lang }) => languagesAlign(lang, requestedLang))

  return {
    ...(selected?.career ?? original),
    lang: selected?.lang ?? sourceLang,
    languages: [sourceLang, ...versions.map(({ lang }) => lang)].filter(Boolean),
  }
}
