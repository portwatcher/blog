import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarkdownParser } from '@nuxtjs/mdc/runtime'
import { buildCareerTimeline, parseMonth, sortCareerEntries } from '../lib/career.ts'
import { buildCareer } from '../server/utils/career.ts'
import { redactBody, redactText } from '../server/utils/career-redaction.ts'

const parse = await createMarkdownParser({ highlight: false })
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
const countCharacters = (value) => Array.from(graphemes.segment(value)).length

const source = async (relativePath, markdown) => {
  const { data, body } = await parse(markdown)
  return { relativePath, data, body }
}

const secretEntry = `---
organization: 绝密科技 Secret Labs
location: 深圳
position: Principal 工程师
start: 2015-06
end: 2018-11
private: true
---

## 机密标题 Classified

Worked on [TopSecret](https://secret.example.com/path "Hidden title") with **people**.

<!-- hidden comment -->

- [ ] secret chore

![confidential alt](https://secret.example.com/a.png)

::s3-image{objectKey="blog-media/secret.webp" alt="secret alt"}
::

\`\`\`js
const leakedCode = 1
\`\`\`

Note[^1]

[^1]: footnote secret
`

const readText = (node) =>
  node.type === 'text' ? node.value : (node.children ?? []).map(readText).join('')

test('redacted text keeps the number of characters and the spaces', () => {
  for (const value of ['Secret Labs', '绝密科技', 'Principal 工程师', '👩‍👩‍👧 café', '']) {
    const redacted = redactText(value)
    assert.equal(countCharacters(redacted), countCharacters(value))
    assert.match(redacted, /^[█■\s]*$/u)
  }
  assert.equal(redactText('Hi 工程师'), '██ ■■■')
})

test('a redacted body keeps its structure and nothing that was written', async () => {
  const { body } = await parse(secretEntry)
  const redacted = redactBody(body)

  assert.match(readText(redacted), /^[█■\s]*$/u)
  assert.equal(redacted.children[0].tag, 'h2')
  assert.equal(countCharacters(readText(redacted.children[0])), countCharacters('机密标题 Classified'))
  assert.doesNotMatch(
    JSON.stringify(redacted).replaceAll('ariaHidden', ''),
    /secret|classified|机密|hidden|confidential|leakedCode|href|objectKey|"id"|user-content/i,
  )
  assert.equal(JSON.stringify(redacted).match(/redacted-media/g).length, 2)
})

test('private entries leave the server without their text, file name or links', async () => {
  const looked = []
  const { original: career } = await buildCareer([
    await source('career/experiences/2015-06-secret-labs.md', secretEntry),
    await source('career/experiences/2013-07-acme.md', `---
kind: education
organization: Acme
start: 2013-07
current: true
end: 2014-01
---

See [docs](https://docs.example.com) and [archive](/archive).
`),
    await source('career/experiences/broken.md', '---\norganization: No dates\n---\n'),
    await source('career/profile.md', '---\nheading: Someone\n---\n\nHi, [site](https://docs.example.com).\n'),
  ], async (site) => {
    looked.push(site)
    return '/api/friends/icon/abc'
  })

  assert.deepEqual(looked, ['https://docs.example.com'])
  assert.equal(career.heading, 'Someone')
  assert.deepEqual(career.entries.map(({ id, kind, start, end }) => ({ id, kind, start, end })), [
    { id: 'experience-1', kind: 'education', start: '2013-07', end: '' },
    { id: 'experience-2', kind: 'work', start: '2015-06', end: '2018-11' },
  ])
  assert.equal(career.entries[1].organization, '■■■■ ██████ ████')
  assert.doesNotMatch(JSON.stringify(career), /secret|绝密|深圳|principal/i)

  const [link, archiveLink] = career.entries[0].body.children[0].children.filter(({ tag }) => tag === 'a')
  assert.equal(link.props.icon, '/api/friends/icon/abc')
  assert.equal(archiveLink.props.icon, undefined)
})

test('months are read from the forms YAML can give them', () => {
  assert.equal(parseMonth('2020-3'), '2020-03')
  assert.equal(parseMonth('2020-03-15'), '2020-03')
  assert.equal(parseMonth(new Date('2020-03-15')), '2020-03')
  for (const value of ['', undefined, null, '2020', '2020-13', '2020-00', 'soon', new Date('x')]) {
    assert.equal(parseMonth(value), '')
  }
})

test('entries run from the oldest to the newest, ongoing ones last among equals', () => {
  const entries = [
    { start: '2020-01', end: '' },
    { start: '2020-01', end: '2021-01' },
    { start: '2015-05', end: '' },
  ]
  assert.deepEqual(sortCareerEntries(entries), [entries[2], entries[1], entries[0]])
})

test('the chart runs down from the first year to the end of the current month', () => {
  const timeline = buildCareerTimeline([
    { start: '2023-01', end: '2023-12' },
    { start: '2024-07', end: '' },
    { start: '2024-07', end: '2024-01' },
  ], '2024-12')

  assert.equal(timeline.months, 24)
  assert.equal(timeline.now, 25)
  assert.deepEqual(timeline.years, [{ year: 2023, start: 1, end: 13 }, { year: 2024, start: 13, end: 25 }])
  assert.deepEqual(timeline.columns.map(({ start, end }) => [start, end]), [
    [1, 13],
    [19, 25],
    // An end before the start still leaves a month to point at.
    [19, 20],
  ])
})

test('an end in the future goes past the line for now', () => {
  const timeline = buildCareerTimeline([{ start: '2024-01', end: '2025-12' }], '2024-12')
  assert.equal(timeline.now, 13)
  assert.equal(timeline.columns[0].end, 25)
})

test('locations are numbered without a trace of the private ones', async () => {
  const entry = (start, location, more = '') => source(
    `career/experiences/${start}.md`,
    `---\norganization: Company\nstart: ${start}\nlocation: ${location}\n${more}---\n`,
  )
  const places = async (...sources) => {
    const { original, translations } = await buildCareer(await Promise.all(sources))
    return [original, ...Object.values(translations)].map(({ entries }) => entries.map(({ place }) => place))
  }
  const visible = [entry('2014-01', '杭州'), entry('2018-01', '东京'), entry('2020-01', '东京'), entry('2021-01', "''")]

  assert.deepEqual(await places(...visible), [[1, 2, 2, 0]])
  // One in a place of its own, one in a place that others are in.
  assert.deepEqual(
    await places(...visible, entry('2015-01', '深圳', 'private: true\n'), entry('2019-01', '东京', 'private: true\n')),
    [[1, 0, 2, 0, 2, 0]],
  )
  // Translations that spell a place in two ways.
  assert.deepEqual(await places(
    ...visible,
    source('career/translations/ja/experiences/2018-01.md', '---\nlocation: 日本、東京\n---\n'),
    source('career/translations/ja/experiences/2020-01.md', '---\nlocation: 日本・東京\n---\n'),
  ), [[1, 2, 2, 0], [1, 2, 2, 0]])
})
