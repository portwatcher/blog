import type { CareerResponse } from '../../lib/career'
import { parseLanguageList } from '../../lib/content-language'
import { selectCareerVersion } from '../utils/career'
import { getRuntimeContent } from '../utils/runtime-content'

export default defineEventHandler(async (event): Promise<CareerResponse> => {
  const { career } = await getRuntimeContent(event)
  const config = useRuntimeConfig(event).public
  const settings = {
    translationLanguages: parseLanguageList(config.translationLanguages || 'zh,en,ja'),
    originalLanguage: String(config.originalLanguage || 'zh'),
  }

  return {
    ...selectCareerVersion(career, settings, String(getQuery(event).lang ?? '')),
    today: new Date().toISOString().slice(0, 7),
  }
})
