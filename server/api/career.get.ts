import type { CareerResponse } from '../../lib/career'
import { getRuntimeContent } from '../utils/runtime-content'

export default defineEventHandler(async (event): Promise<CareerResponse> => {
  const { career } = await getRuntimeContent(event)
  return { ...career, today: new Date().toISOString().slice(0, 7) }
})
