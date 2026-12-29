import assert from 'node:assert/strict'
import { test } from 'node:test'
import { getStoredFriendIcon, onSiteIconRecovered, resolveSiteIcon } from '../server/utils/friend-icons.ts'

const icon = () => new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/x-icon' } })
const flush = () => new Promise((resolve) => setImmediate(resolve))

test('a page that does not answer still leaves the site its /favicon.ico', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/favicon.ico')) {
      return icon()
    }
    throw new TypeError('fetch failed')
  })
  assert.match(await resolveSiteIcon('https://slow-page.test'), /^\/api\/friends\/icon\/\w+$/)
})

test('an icon declared by the page wins over /favicon.ico', async (t) => {
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (url.endsWith('/logo.png')) {
      return new Response('declared', { headers: { 'content-type': 'image/png' } })
    }
    return url.endsWith('/favicon.ico') ? icon() : new Response('<link rel="icon" href="/logo.png"></head>')
  })
  const address = await resolveSiteIcon('https://declared.test')
  assert.equal(getStoredFriendIcon(address.split('/').pop())?.contentType, 'image/png')
})

test('a site that does not answer is asked again until its icon arrives', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(console, 'warn', () => undefined)
  let up = false
  const fetchMock = t.mock.method(globalThis, 'fetch', async (url) => {
    if (!up) {
      throw new TypeError('fetch failed')
    }
    return url.endsWith('/favicon.ico') ? icon() : new Response('</head>')
  })
  let recovered = 0
  onSiteIconRecovered(() => {
    recovered += 1
  })

  assert.equal(await resolveSiteIcon('https://down.test'), '')
  t.mock.timers.tick(30_000)
  await flush()
  await flush()
  assert.equal(fetchMock.mock.callCount(), 4)
  assert.equal(recovered, 0)

  up = true
  t.mock.timers.tick(120_000)
  await flush()
  await flush()
  assert.equal(recovered, 1)
  assert.match(await resolveSiteIcon('https://down.test'), /icon\/\w+$/)
})

test('a site without an icon is left alone', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const fetchMock = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }))
  assert.equal(await resolveSiteIcon('https://plain.test'), '')
  const calls = fetchMock.mock.callCount()
  t.mock.timers.tick(24 * 60 * 60 * 1000)
  await flush()
  assert.equal(fetchMock.mock.callCount(), calls)
})
