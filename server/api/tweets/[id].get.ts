import { isTweetId } from '../../../lib/tweet'
import { getTweet } from '../../utils/tweets'

export default defineEventHandler(async (event) => {
  const id = getRouterParam(event, 'id') ?? ''
  if (!isTweetId(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid post id' })
  }

  const tweet = await getTweet(id)
  if (!tweet) {
    throw createError({ statusCode: 404, statusMessage: 'Post not found' })
  }

  setResponseHeader(event, 'cache-control', 'public, max-age=3600')
  return tweet
})
