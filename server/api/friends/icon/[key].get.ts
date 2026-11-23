import { getStoredFriendIcon } from '../../../utils/friend-icons'

export default defineEventHandler((event) => {
  const icon = getStoredFriendIcon(getRouterParam(event, 'key') ?? '')
  if (!icon) {
    throw createError({ statusCode: 404, statusMessage: 'Icon not found' })
  }

  setResponseHeaders(event, {
    'content-type': icon.contentType,
    // The address is a hash of the bytes, so a copy never goes stale.
    'cache-control': 'public, max-age=604800, immutable',
    'x-content-type-options': 'nosniff',
    // These bytes come from other sites: an SVG opened directly must not run as ours.
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
  })
  return icon.body
})
