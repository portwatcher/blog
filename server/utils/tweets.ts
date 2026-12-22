import { parseTweetOembed, type TweetOembed, type TweetSummary } from '../../lib/tweet'

// Articles wait for this on the server, so a slow X must not hold them up for long.
const lookupTimeoutMs = 3000
const foundTtlMs = 24 * 60 * 60 * 1000
const missingTtlMs = 10 * 60 * 1000
const maxCachedTweets = 500

interface CachedTweet {
  tweet: TweetSummary | undefined
  expiresAt: number
}

const cachedTweets = new Map<string, CachedTweet>()
const pendingTweets = new Map<string, Promise<TweetSummary | undefined>>()

const fetchTweet = async (id: string) => {
  const endpoint = new URL('https://publish.twitter.com/oembed')
  endpoint.searchParams.set('url', `https://twitter.com/i/status/${id}`)
  endpoint.searchParams.set('omit_script', '1')
  endpoint.searchParams.set('dnt', 'true')

  const response = await fetch(endpoint, { signal: AbortSignal.timeout(lookupTimeoutMs) })
  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined)
    // Deleted and protected posts are gone for good; anything else may be a hiccup.
    return { tweet: undefined, gone: response.status === 404 || response.status === 403 }
  }
  return { tweet: parseTweetOembed(id, await response.json() as TweetOembed), gone: false }
}

const refreshTweet = async (id: string) => {
  const result = await fetchTweet(id).catch(() => ({ tweet: undefined, gone: false }))
  const tweet = result.tweet ?? (result.gone ? undefined : cachedTweets.get(id)?.tweet)

  cachedTweets.delete(id)
  cachedTweets.set(id, {
    tweet,
    expiresAt: Date.now() + (result.tweet ? foundTtlMs : missingTtlMs),
  })
  if (cachedTweets.size > maxCachedTweets) {
    const oldest = cachedTweets.keys().next().value
    if (oldest !== undefined) {
      cachedTweets.delete(oldest)
    }
  }
  return tweet
}

export const getTweet = async (id: string) => {
  const cached = cachedTweets.get(id)
  if (cached && cached.expiresAt > Date.now()) {
    return cached.tweet
  }

  const pending = pendingTweets.get(id)
  if (pending) {
    return pending
  }

  const lookup = refreshTweet(id).finally(() => pendingTweets.delete(id))
  pendingTweets.set(id, lookup)
  return lookup
}
