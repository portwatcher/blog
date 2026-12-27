import type { MDCNode, MDCRoot } from '@nuxtjs/mdc'
import {
  parseMonth,
  sortCareerEntries,
  type CareerDocument,
  type CareerEntry,
} from '../../lib/career'
import { redactBody, redactText } from './career-redaction'
import { resolveSiteIcon } from './friend-icons'

export const careerProfileFile = 'career/profile.md'
export const careerExperiencesFolder = 'career/experiences'

export interface CareerSource {
  relativePath: string
  data: Record<string, unknown>
  body: MDCRoot
}

type IconResolver = (siteUrl: string) => Promise<string>

const emptyBody: MDCRoot = { type: 'root', children: [] }

export const emptyCareer: CareerDocument = {
  heading: '',
  profile: emptyBody,
  entries: [],
}

const readText = (value: unknown) =>
  typeof value === 'string' || typeof value === 'number' ? String(value).trim() : ''

const isOn = (value: unknown) => value === true || value === 'true'

const normalizeEntry = ({ relativePath, data, body }: CareerSource): Omit<CareerEntry, 'id'> | undefined => {
  const organization = readText(data.organization)
  const start = parseMonth(data.start)
  if (!organization || !start) {
    console.warn(`Skipped ${relativePath}: a career entry needs an organization and a start month.`)
    return undefined
  }

  const isPrivate = isOn(data.private)
  const conceal = isPrivate ? redactText : (value: string) => value

  return {
    kind: data.kind === 'education' ? 'education' : 'work',
    organization: conceal(organization),
    location: conceal(readText(data.location)),
    position: conceal(readText(data.position)),
    start,
    end: isOn(data.current) ? '' : parseMonth(data.end),
    private: isPrivate,
    body: isPrivate ? redactBody(body) : { type: 'root', children: body.children },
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

/**
 * Private entries are blacked out here, before the content is cached, so their
 * text is out of reach of every route and page that reads it.
 */
export const buildCareer = (
  sources: CareerSource[],
  resolveIcon: IconResolver = resolveSiteIcon
): Promise<CareerDocument> => {
  const profile = sources.find(({ relativePath }) => relativePath === careerProfileFile)
  const entries = sources
    .filter(({ relativePath }) => relativePath.startsWith(`${careerExperiencesFolder}/`))
    .map(normalizeEntry)
    .filter((entry) => entry !== undefined)

  return withLinkIcons({
    heading: readText(profile?.data.heading),
    profile: profile ? { type: 'root', children: profile.body.children } : emptyBody,
    // Numbered rather than named after the file, whose name gives a private entry away.
    entries: sortCareerEntries(entries).map((entry, index) => ({ ...entry, id: `experience-${index + 1}` })),
  }, resolveIcon)
}
