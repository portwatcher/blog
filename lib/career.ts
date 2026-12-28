import type { MDCRoot } from '@nuxtjs/mdc'

export type CareerKind = 'work' | 'education'

export interface CareerEntry {
  id: string
  kind: CareerKind
  organization: string
  location: string
  position: string
  /** First month, as YYYY-MM. */
  start: string
  /** Last month, as YYYY-MM; empty while it is still going on. */
  end: string
  /** The text of a private entry is blacked out on the server and never sent. */
  private: boolean
  /**
   * Number of the location, from 1, the same for entries in the same place.
   * 0 without a location and for private entries, whose location stays unknown.
   */
  place: number
  body: MDCRoot
}

export interface CareerDocument {
  heading: string
  profile: MDCRoot
  entries: CareerEntry[]
}

/** The page as it was written, and its translations by language code. */
export interface CareerContent {
  /** Language of the original; empty while nothing says which one it is. */
  originalLang: string
  original: CareerDocument
  translations: Record<string, CareerDocument>
}

export interface CareerResponse extends CareerDocument {
  /** Language of this version. */
  lang: string
  /** Everything the page can be read in, the original first. */
  languages: string[]
  /** The current month, as YYYY-MM, so server rendering and hydration agree. */
  today: string
}

export interface CareerColumn {
  entry: CareerEntry
  /** Grid lines the bar runs between; there is one row for each month. */
  start: number
  end: number
}

export interface CareerTimeline {
  columns: CareerColumn[]
  years: { year: number, start: number, end: number }[]
  /** Number of rows. */
  months: number
  /** Grid line at the end of the current month. */
  now: number
}

const monthsPerYear = 12

const toMonthIndex = (month: string) => {
  const [year, monthOfYear] = month.split('-').map(Number)
  return year * monthsPerYear + monthOfYear - 1
}

/** Reads YYYY-MM or a full date; YAML may already have turned the latter into a Date. */
export const parseMonth = (value: unknown) => {
  const text = value instanceof Date && Number.isFinite(value.getTime())
    ? value.toISOString()
    : String(value ?? '').trim()
  const match = /^(\d{4})-(\d{1,2})(?!\d)/.exec(text)
  const month = Number(match?.[2])
  if (!match || month < 1 || month > monthsPerYear) {
    return ''
  }
  return `${match[1]}-${String(month).padStart(2, '0')}`
}

/** Oldest first, so the columns step down from the top left to the present. */
export const sortCareerEntries = <T extends Pick<CareerEntry, 'start' | 'end'>>(entries: T[]) =>
  [...entries].sort((left, right) => {
    if (left.start !== right.start) {
      return left.start < right.start ? -1 : 1
    }
    return (left.end || '9999-12').localeCompare(right.end || '9999-12')
  })

export const buildCareerTimeline = (entries: CareerEntry[], today: string): CareerTimeline => {
  const now = toMonthIndex(today) + 1
  const spans = entries.map((entry) => {
    const start = toMonthIndex(entry.start)
    // Months are inclusive, so an entry that begins and ends in one month lasts one.
    const end = entry.end ? toMonthIndex(entry.end) + 1 : now
    return { entry, start, end: Math.max(end, start + 1) }
  })
  const earliest = Math.min(now - 1, ...spans.map(({ start }) => start))
  const first = Math.floor(earliest / monthsPerYear) * monthsPerYear
  const last = Math.max(now, ...spans.map(({ end }) => end))
  const toLine = (month: number) => month - first + 1

  const years: CareerTimeline['years'] = []
  for (let month = first; month < last; month += monthsPerYear) {
    years.push({
      year: month / monthsPerYear,
      start: toLine(month),
      end: toLine(Math.min(month + monthsPerYear, last)),
    })
  }

  return {
    columns: spans.map(({ entry, start, end }) => ({ entry, start: toLine(start), end: toLine(end) })),
    years,
    months: last - first,
    now: toLine(now),
  }
}
