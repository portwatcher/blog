import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { createMarkdownParser } from '@nuxtjs/mdc/runtime'
import { getTweetUrl, parseTweetOembed, parseTweetUrl } from '../lib/tweet.ts'

const loadEditorComponent = () => {
  let component
  const window = {
    CMS: {
      registerWidget() {},
      registerEditorComponent(value) {
        component = value
      },
    },
    createClass: (value) => value,
    h() {},
  }
  const context = vm.createContext({ window, console, document: {} })
  for (const file of ['s3-media-core.js', 'tweet.js']) {
    vm.runInContext(fs.readFileSync(new URL(`../public/admin/${file}`, import.meta.url), 'utf8'), context)
  }
  return component
}

const urls = [
  ['https://x.com/jack/status/20', 'https://x.com/jack/status/20'],
  ['https://twitter.com/jack/status/20?s=20&t=abc', 'https://x.com/jack/status/20'],
  ['https://mobile.twitter.com/jack/statuses/20/photo/1', 'https://x.com/jack/status/20'],
  ['x.com/i/web/status/20', 'https://x.com/i/status/20'],
  [' https://x.com/i/status/20 ', 'https://x.com/i/status/20'],
]
const invalidUrls = ['', 'https://x.com/jack', 'https://evil.com/jack/status/20', 'https://x.com.evil.com/a/status/20', 'https://x.com/jack/status/20abc']

test('post links are recognised and normalised the same way on the site and in the editor', () => {
  const component = loadEditorComponent()
  for (const [url, expected] of urls) {
    const reference = parseTweetUrl(url)
    assert.ok(reference, url)
    assert.equal(getTweetUrl(reference), expected)
    assert.equal(component.toBlock({ url }), `::tweet{url="${expected}"}\n::`)
  }
  for (const url of invalidUrls) {
    assert.equal(parseTweetUrl(url), undefined, url)
    assert.match(component.toPreview({ url }), /no valid link yet/)
  }
})

test('editor blocks round-trip and parse as an MDC component', async () => {
  const component = loadEditorComponent()
  const block = component.toBlock({ url: 'https://x.com/jack/status/20' })
  assert.equal(component.fromBlock(component.pattern.exec(block)).url, 'https://x.com/jack/status/20')

  const unfinished = component.toBlock({ url: 'https://x.com/"}{jack' })
  assert.equal(component.fromBlock(component.pattern.exec(unfinished)).url, 'https://x.com/jack')

  const parse = await createMarkdownParser({ highlight: false })
  const { body } = await parse(`Before\n\n${block}\n\nAfter`)
  const node = body.children.find((child) => child.tag === 'tweet')
  assert.equal(node.props.url, 'https://x.com/jack/status/20')
})

test('oEmbed HTML becomes plain parts, without markup or unsafe links', () => {
  const tweet = parseTweetOembed('20', {
    author_name: 'jack',
    author_url: 'https://x.com/jack',
    html: '<blockquote class="twitter-tweet"><p lang="en" dir="ltr">a &amp;lt; b &#39;c&#39;<br><img src=x onerror=alert(1)><a href="https://t.co/x?a=1&amp;b=2">t.co/x</a><a href="javascript:alert(1)">bad</a></p>&mdash; jack (@jack) <a href="https://x.com/jack/status/20">March 21, 2006</a></blockquote>',
  })
  assert.deepEqual(tweet, {
    id: '20',
    url: 'https://x.com/jack/status/20',
    authorName: 'jack',
    authorHandle: 'jack',
    lang: 'en',
    dir: 'ltr',
    date: '2006-03-21',
    text: [
      { type: 'text', value: 'a &lt; b \'c\'' },
      { type: 'break' },
      { type: 'link', value: 't.co/x', href: 'https://t.co/x?a=1&b=2' },
      { type: 'text', value: 'bad' },
    ],
  })
  assert.equal(parseTweetOembed('20', { html: '' }), undefined)
})
