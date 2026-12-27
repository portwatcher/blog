import type { InjectionKey } from 'vue'
import { languageBase } from '~/lib/content-language'
import { isUiLocale } from '~/utils/ui-locale'

const createCareerText = (lang: MaybeRefOrGetter<string>) => {
  const { locale: uiLocale, t } = useI18n()
  const locale = computed(() => {
    const base = languageBase(toValue(lang))
    return isUiLocale(base) ? base : uiLocale.value
  })

  return {
    locale,
    text: (key: string) => t(`career.${key}`, {}, { locale: locale.value }),
  }
}

const careerTextKey: InjectionKey<ReturnType<typeof createCareerText>> = Symbol('career-text')

/**
 * Labels and dates on the career page are in the language it is being read in,
 * which can differ from the language of the rest of the interface.
 */
export const provideCareerText = (lang: MaybeRefOrGetter<string>) => {
  const careerText = createCareerText(lang)
  provide(careerTextKey, careerText)
  return careerText
}

export const useCareerText = () => {
  const careerText = inject(careerTextKey)
  if (!careerText) {
    throw new Error('useCareerText() needs a parent that calls provideCareerText().')
  }
  return careerText
}
