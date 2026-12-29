import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { createMarkdownParser } from '@nuxtjs/mdc/runtime'
import { buildCareer, selectCareerVersion } from '../server/utils/career.ts'
import { detectCareerLanguage } from '../templates/content-repo/scripts/translate-career.mjs'
import { splitFrontmatter } from '../templates/content-repo/scripts/translation-markdown.mjs'

const execFileAsync = promisify(execFile)
const templateScriptsDir = path.resolve(import.meta.dirname, '..', 'templates', 'content-repo', 'scripts')
const parse = await createMarkdownParser({ highlight: false })
const settings = { translationLanguages: ['zh', 'en', 'ja'], originalLanguage: 'zh' }

const source = async (relativePath, markdown) => {
  const { data, body } = await parse(markdown)
  return { relativePath, data, body }
}

const profile = `---
heading: 示例姓名
translationNotes: 名字写作 Sample Name
---

写代码，也写字。
`
const acme = `---
kind: work
organization: 示例公司
location: 东京
position: 工程师
start: 2019-07
end: 2022-03
---

负责官网，见 [文档](https://docs.example.com)。
`
const secret = `---
kind: work
organization: 绝密科技
location: 深圳
position: 顾问
start: 2015-06
private: true # not yet
---

机密内容。
`

/** Runs the real script in a copy of the content repo against a stand-in for the translation API. */
const withContentRepo = async (files, run) => {
  const root = await mkdtemp(path.join(tmpdir(), 'blog-translate-career-'))
  const requests = []
  const server = http.createServer(async (request, response) => {
    const chunks = []
    for await (const chunk of request) {
      chunks.push(chunk)
    }
    const { messages } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    const { sourceLanguage, targetLanguage, targetLanguageCode, ...content } = JSON.parse(messages[1].content)
    requests.push({ system: messages[0].content, sourceLanguage, targetLanguage, content })
    const answer = Object.fromEntries(
      Object.entries(content).map(([name, value]) => [name, value && `[${targetLanguageCode}] ${value}`]),
    )
    response.writeHead(200, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }))
  })
  const write = async (file, content) => {
    await mkdir(path.dirname(path.join(root, file)), { recursive: true })
    await writeFile(path.join(root, file), content)
  }

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    await cp(templateScriptsDir, path.join(root, 'scripts'), { recursive: true })
    for (const [file, content] of Object.entries(files)) {
      await write(file, content)
    }
    await run({
      requests,
      write,
      remove: (file) => rm(path.join(root, file)),
      read: (file) => readFile(path.join(root, file), 'utf8'),
      list: async () => (await readdir(path.join(root, 'career/translations'), { recursive: true }))
        .filter((file) => file.endsWith('.md'))
        .sort(),
      translate: async (...args) => {
        requests.length = 0
        await execFileAsync(process.execPath, [path.join(root, 'scripts/translate-posts.mjs'), ...args], {
          cwd: root,
          env: {
            ...process.env,
            TRANSLATION_OPENAI_API_KEY: 'test-key',
            TRANSLATION_OPENAI_BASE_URL: `http://127.0.0.1:${server.address().port}/v1`,
            TRANSLATION_OPENAI_MODEL: 'test-model',
            TRANSLATION_LANGUAGES: 'zh,en,ja',
          },
        })
      },
    })
  } finally {
    await new Promise((resolve) => server.close(resolve))
    await rm(root, { recursive: true, force: true })
  }
}

test('the career page is translated into the other languages, without its private entries', async () => {
  await withContentRepo({
    'career/profile.md': profile,
    'career/experiences/2019-07-acme.md': acme,
    'career/experiences/2015-06-secret.md': secret,
  }, async ({ requests, translate, list, read, write, remove }) => {
    await translate()

    assert.deepEqual(await list(), [
      'en/experiences/2019-07-acme.md',
      'en/profile.md',
      'ja/experiences/2019-07-acme.md',
      'ja/profile.md',
    ])
    assert.equal(requests.length, 4)
    assert.doesNotMatch(JSON.stringify(requests), /绝密|机密|深圳/)
    assert.ok(requests.every(({ sourceLanguage }) => sourceLanguage === 'Chinese'))

    const [acmeRequest] = requests.filter(({ content }) => content.organization)
    assert.deepEqual(Object.keys(acmeRequest.content), ['organization', 'location', 'position', 'body'])
    assert.match(acmeRequest.system, /string fields: organization, location, position, body\./)
    assert.ok(requests.some(({ system, content }) => content.heading && system.includes('名字写作 Sample Name')))

    const translated = await read('career/translations/en/experiences/2019-07-acme.md')
    assert.match(translated, /organization: "\[en\] 示例公司"/)
    assert.match(translated, /sourceLang: "zh"/)
    assert.match(translated, /\[en\] 负责官网，见 \[文档\]\(https:\/\/docs\.example\.com\)。/)
    assert.doesNotMatch(await read('career/translations/en/profile.md'), /translationNotes|名字写作/)
    assert.equal(await read('career/profile.md'), profile)

    // Dates are not translated, so changing them costs nothing.
    await write('career/experiences/2019-07-acme.md', acme.replace('2022-03', '2022-04'))
    await translate()
    assert.equal(requests.length, 0)

    await write('career/experiences/2019-07-acme.md', acme.replace('工程师', '架构师'))
    await translate('--path', 'career/experiences/2019-07-acme.md')
    assert.equal(requests.length, 2)

    // Turning an entry private, or deleting it, takes its translations away.
    await write('career/experiences/2019-07-acme.md', acme.replace('kind: work', 'private: true'))
    await remove('career/profile.md')
    await translate()
    assert.deepEqual(await list(), [])
    assert.equal(requests.length, 0)
  })
})

test('private words inside a public entry are not sent and return in the translation', async () => {
  const path = 'career/experiences/2019-07-acme.md'
  await withContentRepo({
    'career/profile.md': profile,
    [path]: acme.replace('负责官网', '为 ^^绝密客户^^ 负责官网'),
  }, async ({ requests, translate, read }) => {
    await translate()
    assert.doesNotMatch(JSON.stringify(requests), /绝密客户/)
    const [request] = requests.filter(({ content }) => content.organization)
    assert.match(request.content.body, /为 \^\^1\^\^ 负责官网/)
    assert.match(request.system, /Keep each one exactly as it is/)
    assert.ok(requests.every(({ system, content }) => !content.heading || !system.includes('withheld')))
    assert.match(await read('career/translations/en/experiences/2019-07-acme.md'), /为 \^\^绝密客户\^\^ 负责官网/)
  })
})

test('the original language can be stated when detection would get it wrong', async () => {
  await withContentRepo({
    'career/profile.md': profile.replace('---\n', '---\nlang: ja\n'),
  }, async ({ requests, translate, list }) => {
    await translate()
    assert.deepEqual(await list(), ['en/profile.md', 'zh/profile.md'])
    assert.ok(requests.every(({ sourceLanguage }) => sourceLanguage === 'Japanese'))
  })
})

test('Latin names and terms do not make a résumé English', () => {
  const detect = (body) => detectCareerLanguage([{ fields: {}, body }])
  assert.equal(detect('用 TypeScript、Kubernetes、PostgreSQL、ClickHouse 搭建 Data Platform'), 'zh')
  assert.equal(detect('TypeScript と Kubernetes を使って Data Platform を作りました'), 'ja')
  assert.equal(detect('Built the data platform at Example Inc. (示例), then led a team of twelve engineers.'), 'en')
  assert.equal(detect(''), '')
})

test('empty frontmatter is still frontmatter', () => {
  assert.deepEqual(splitFrontmatter('---\n---\n\nHello'), { frontmatter: '', body: '\nHello' })
})

test('a translation changes the words and nothing else', async () => {
  const looked = []
  const career = await buildCareer([
    await source('career/profile.md', profile),
    await source('career/experiences/2019-07-acme.md', acme),
    await source('career/experiences/2015-06-secret.md', secret),
    await source('career/translations/en/experiences/2019-07-acme.md', `---
organization: Example Company
location: Tokyo
start: 1999-01
private: true
lang: en
sourceLang: zh
---

Ran the website, see [docs](https://docs.example.com).
`),
    // Left over from before the entry was made private.
    await source('career/translations/en/experiences/2015-06-secret.md', '---\norganization: Top Secret\n---\n\nSecret.\n'),
    await source('career/translations/ja/experiences/2001-01-gone.md', '---\norganization: 旧会社\n---\n'),
  ], async (site) => {
    looked.push(site)
    return ''
  })

  assert.deepEqual(Object.keys(career.translations), ['en'])
  assert.deepEqual(looked, ['https://docs.example.com'])
  assert.doesNotMatch(JSON.stringify(career), /secret|绝密|机密|深圳/i)

  const english = selectCareerVersion(career, settings, 'en')
  assert.equal(english.lang, 'en')
  assert.deepEqual(english.languages, ['zh', 'en'])
  assert.equal(english.heading, '示例姓名')

  const [blackedOut, company] = english.entries
  assert.deepEqual(blackedOut, career.original.entries[0])
  assert.equal(blackedOut.organization, '■■■■')
  assert.deepEqual(
    { ...company, body: undefined },
    {
      id: 'experience-2',
      kind: 'work',
      organization: 'Example Company',
      location: 'Tokyo',
      position: '工程师',
      start: '2019-07',
      end: '2022-03',
      private: false,
      place: 1,
      body: undefined,
    },
  )
  assert.match(JSON.stringify(company.body), /Ran the website/)
})

test('a language the page is not available in shows the original', async () => {
  const career = await buildCareer([await source('career/profile.md', profile)])
  for (const lang of ['', 'en', 'zh', 'fr']) {
    const version = selectCareerVersion(career, settings, lang)
    assert.equal(version.heading, '示例姓名')
    assert.deepEqual([version.lang, version.languages], ['', []])
  }
})
