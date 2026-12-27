import type { CareerEntry } from '~/lib/career'

/** Formats an entry's months in the language of the page, e.g. "Jul 2019 – Present". */
export const useCareerPeriod = () => {
  const { locale, text } = useCareerText()
  const formatter = computed(() => new Intl.DateTimeFormat(locale.value, {
    year: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }))
  const formatMonth = (month: string) => formatter.value.format(new Date(`${month}-01T00:00:00Z`))

  return ({ start, end }: Pick<CareerEntry, 'start' | 'end'>) =>
    `${formatMonth(start)} – ${end ? formatMonth(end) : text('present')}`
}
