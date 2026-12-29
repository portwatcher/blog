import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarkdownParser } from '@nuxtjs/mdc/runtime'
import { buildCareer } from '../server/utils/career.ts'
import { redactMarkedText } from '../server/utils/career-private-text.ts'
import { hideTranslationSecrets, listSecretTokens } from '../templates/content-repo/scripts/translation-private-text.mjs'

const parse = await createMarkdownParser({ highlight: false })
const readText = (node) => node.type === 'text' ? node.value : (node.children ?? []).map(readText).join('')
const redact = async (markdown) => redactMarkedText((await parse(markdown)).body)
const show = async (markdown) => (await redact(markdown)).body.children.map(readText).join('\n')
const entry = (body) => `---\norganization: Acme\nstart: 2020-01\n---\n\n${body}\n`

test('marked words are blacked out one for one and the rest stays', async () => {
  assert.equal(await show('为 ^^绝密客户^^ 做了 ^^AB c^^ 项目'), '为 ■■■■ 做了 ██ █ 项目')
  assert.equal(await show('^^**粗体**和普通^^，公开'), '■■■■■，公开')
  assert.equal(await show('- a ^^b^^\n- c\n\n| x | y |\n| - | - |\n| ^^z^^ | w |').then((text) => /[bz]/.test(text)), false)
})

test('nothing around the words repeats them', async () => {
  const markdown = [
    '## Work for ^^Secret^^ Corp',
    'See ^^[Secret](https://secret.example "secret")^^, [the ^^Secret^^ site](https://secret.example), https://ok.example/^^secret^^',
    '^^https://secret.example^^',
    '`run ^^secret^^`',
    '```js\nconst a = "^^secret^^"\n```',
    '^^before ![secret](https://secret.example/a.png) after^^',
    '![^^secret^^](https://ok.example/a.png)',
  ].join('\n\n')
  const { body } = await redact(markdown)
  assert.doesNotMatch(JSON.stringify(body), /secret/i)
  assert.match(JSON.stringify(body), /Work for/)
})

test('a marker without its partner hides more, never less', async () => {
  assert.equal(await show('open\n\nstart ^^secret\n\nopen too'), 'open\n█████ ██████\nopen too')
  assert.equal(await show('a ^^b\n\nc\n\nd^^ e\n\nopen'), '█ █\n█\n█ █\nopen')
  assert.equal(await show('stray ^^ here\n\nx ^^secret^^ y'), '█████  ████\nx ██████ y')
})

test('text without markers is passed on untouched', async () => {
  const { body } = await parse('## Title\n\n100% of [it](https://a.example)\n\n```js\na % b\n```')
  assert.deepEqual(redactMarkedText(body).body.children, body.children)
})

test('links in private words are not looked up, and an outdated translation is not shown', async () => {
  const file = async (relativePath, markdown) => ({ relativePath, ...await parse(markdown) })
  const looked = []
  const build = async (translated) => buildCareer([
    await file('career/experiences/a.md', entry('公开 ^^绝密 [x](https://secret.example)^^')),
    await file('career/experiences/b.md', '---\norganization: B\nstart: 2021-01\n---\n\n公开二\n'),
    await file('career/translations/en/experiences/a.md', entry(translated)),
    await file('career/translations/en/experiences/b.md', '---\norganization: B\nstart: 2021-01\n---\n\nsecond\n'),
  ], async (site) => {
    looked.push(site)
    return ''
  })
  const readEnglish = ({ translations }) => readText({ children: translations.en.entries[0].body.children })

  assert.equal(readEnglish(await build('Public top secret x')), '公开 ■■ █')
  assert.equal(readEnglish(await build('Public ^^top secret^^')), '公开 ■■ █')
  assert.equal(readEnglish(await build('Public ^^绝密 [x](https://secret.example)^^')), 'Public ■■ █')
  assert.deepEqual(looked, [])
})

test('private words are withheld from translation and put back', () => {
  const body = 'a ^^one^^ b\n\n- x ^^two\n- three^^ y\n\nz ^^four^^ and ^^five^^'
  const { text, restore } = hideTranslationSecrets(body)
  assert.equal(text, 'a ^^1^^ b\n\n^^2^^\n\nz ^^3^^ and ^^4^^')
  assert.equal(restore(text), body)

  const stray = hideTranslationSecrets('open\n\na ^^b\n\nc\n\nd^^ e\n\nopen')
  assert.equal(stray.text, 'open\n\n^^1^^\n\nopen')
  assert.equal(stray.restore(stray.text), 'open\n\na ^^b\n\nc\n\nd^^ e\n\nopen')

  assert.deepEqual(listSecretTokens('^^2^^ x ^^1^^'), ['^^1^^', '^^2^^'])
  assert.notDeepEqual(listSecretTokens('^^1^^ x ^^'), ['^^1^^'])
})
