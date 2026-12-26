import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { cp, mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { promisify } from 'node:util'
import { createMarkdownParser } from '@nuxtjs/mdc/runtime'
import remarkSafeMath from '../lib/remark-safe-math.ts'
import {
  buildTranslationMessages,
  buildTranslationSystemPrompt,
  matchesTargetPaths,
  mergeTranslatedBodyChunks,
  parseFrontmatterString,
  removeFrontmatterValue,
  upsertFrontmatterValue,
} from '../templates/content-repo/scripts/translation-markdown.mjs'
import { translateArticle } from '../templates/content-repo/scripts/translate-posts.mjs'
import { getArticleRouteLocation } from '../utils/index.ts'

const execFileAsync = promisify(execFile)
const templateScriptsDir = path.resolve(import.meta.dirname, '..', 'templates', 'content-repo', 'scripts')

const findNodes = (node, predicate, results = []) => {
  if (!node || typeof node !== 'object') {
    return results
  }
  if (predicate(node)) {
    results.push(node)
  }
  if (Array.isArray(node.children)) {
    for (const child of node.children) {
      findNodes(child, predicate, results)
    }
  }
  return results
}

test('mergeTranslatedBodyChunks renumbers colliding footnotes across chunks and collects them at the bottom', () => {
  const chunk1 = [
    'First paragraph with a reference[^1] and another[^2].',
    '',
    '[^1]: First chunk note one.',
    '[^2]: First chunk note two.',
  ].join('\n')

  const chunk2 = [
    'Second paragraph with its own note[^1] and second[^2].',
    '',
    '[^1]: Second chunk note one.',
    '[^2]: Second chunk note two.',
  ].join('\n')

  const merged = mergeTranslatedBodyChunks([chunk1, chunk2])

  assert.equal(
    merged,
    [
      'First paragraph with a reference[^1] and another[^2].',
      '',
      'Second paragraph with its own note[^3] and second[^4].',
      '',
      '[^1]: First chunk note one.',
      '',
      '[^2]: First chunk note two.',
      '',
      '[^3]: Second chunk note one.',
      '',
      '[^4]: Second chunk note two.',
    ].join('\n'),
  )
})

test('mergeTranslatedBodyChunks leaves fenced code blocks and inline code spans untouched', () => {
  const chunk = [
    'Use `[^1]` inline and real note[^note] here.',
    '',
    '```md',
    'Example[^1]',
    '',
    '[^1]: Inside code fence.',
    '```',
    '',
    '[^note]: Actual footnote definition.',
  ].join('\n')

  const merged = mergeTranslatedBodyChunks([chunk])

  assert.equal(
    merged,
    [
      'Use `[^1]` inline and real note[^1] here.',
      '',
      '```md',
      'Example[^1]',
      '',
      '[^1]: Inside code fence.',
      '```',
      '',
      '[^1]: Actual footnote definition.',
    ].join('\n'),
  )
})

test('mergeTranslatedBodyChunks preserves cross-chunk source footnotes without collision', () => {
  const chunk1 = [
    'Author note[^1] and translator note[^tn].',
    '',
    '[^tn]: Translator note in chunk 1.',
  ].join('\n')

  const chunk2 = [
    'More prose with chunk 2 translator note[^1-local].',
    '',
    '[^1]: Original author footnote defined in chunk 2.',
    '[^1-local]: Translator note in chunk 2.',
  ].join('\n')

  const merged = mergeTranslatedBodyChunks([chunk1, chunk2])

  assert.equal(
    merged,
    [
      'Author note[^1] and translator note[^2].',
      '',
      'More prose with chunk 2 translator note[^3].',
      '',
      '[^2]: Translator note in chunk 1.',
      '',
      '[^1]: Original author footnote defined in chunk 2.',
      '',
      '[^3]: Translator note in chunk 2.',
    ].join('\n'),
  )
})

test('mergeTranslatedBodyChunks preserves multi-line indented footnote continuations', () => {
  const chunk = [
    'Line with note[^a].',
    '',
    '[^a]: First line of note.',
    '    Second indented line of note.',
    '',
    'Trailing paragraph.',
  ].join('\n')

  const merged = mergeTranslatedBodyChunks([chunk])

  assert.equal(
    merged,
    [
      'Line with note[^1].',
      '',
      'Trailing paragraph.',
      '',
      '[^1]: First line of note.',
      '    Second indented line of note.',
    ].join('\n'),
  )
})

test('matchesTargetPaths matches full and relative paths case-insensitively', () => {
  const sourceRel = 'posts/startup/2026-12-15-example.md'
  const postRel = 'startup/2026-12-15-example.md'

  assert.equal(matchesTargetPaths(sourceRel, postRel, []), true)
  assert.equal(matchesTargetPaths(sourceRel, postRel, ['posts/Startup/2026-12-15-example.md']), true)
  assert.equal(matchesTargetPaths(sourceRel, postRel, ['./startup\\2026-12-15-example.md']), true)
  assert.equal(matchesTargetPaths(sourceRel, postRel, ['posts/life/other.md']), false)
})

test('buildTranslationSystemPrompt instructs footnote usage without overfitting examples', () => {
  const prompt = buildTranslationSystemPrompt()

  assert.match(prompt, /footnote/i)
  assert.match(prompt, /memes|allusions|wordplay/i)
  assert.match(prompt, /never in title or description/i)
  assert.doesNotMatch(prompt, /韭菜|ニラ|人奸|宝具|老登/)
  assert.doesNotMatch(prompt, /Author translation notes/i)
  assert.equal(buildTranslationSystemPrompt('   \n\t  '), prompt)
})

test('buildTranslationSystemPrompt and buildTranslationMessages include optional translationNotes', () => {
  const notes = '- Keep "Npcify" untranslated\n- Use a dry, conversational tone'
  const prompt = buildTranslationSystemPrompt(notes)

  assert.match(prompt, /Author translation notes \(supplemental to all rules above\):/i)
  assert.match(prompt, /supplement rather than replace the rules above/i)
  assert.doesNotMatch(prompt, /prioritize them over/i)
  assert.match(prompt, /Keep "Npcify" untranslated/)
  assert.match(prompt, /Use a dry, conversational tone/)
  assert.match(prompt, /Do not copy these notes into the translated output/i)

  const messages = buildTranslationMessages({
    lang: 'en',
    targetLanguage: 'English',
    sourceLanguage: 'Chinese',
    title: '测试标题',
    description: '测试简介',
    body: '正文内容',
    translationNotes: notes,
  })

  assert.equal(messages.length, 2)
  assert.equal(messages[0].role, 'system')
  assert.equal(messages[0].content, prompt)
  assert.equal(messages[1].role, 'user')

  const userPayload = JSON.parse(messages[1].content)
  assert.deepEqual(userPayload, {
    sourceLanguage: 'Chinese',
    targetLanguage: 'English',
    targetLanguageCode: 'en',
    title: '测试标题',
    description: '测试简介',
    body: '正文内容',
  })
  assert.equal('translationNotes' in userPayload, false)
})

test('frontmatter helpers parse, update, and remove single-line and multi-line YAML scalars', () => {
  const literalFrontmatter = [
    'title: "Quoted \\"Title\\""',
    'description: >-',
    '  First folded line',
    '  second folded line.',
    '',
    '  Second paragraph.',
    'translationNotes: |-',
    '  - Keep "Npcify" untranslated',
    '  - Explain slang in footnotes',
    '',
    '  Tone: wry and casual.',
    'singleQuoted: \'Don\'\'t translate',
    '  this phrase\'',
    'wrappedPlain: Keep brand names intact',
    '  across every paragraph.',
    'cover:',
    '  provider: s3',
    '  key: blog-media/example.webp',
    'emptyNull: null',
    'status: public',
  ].join('\n')

  assert.equal(parseFrontmatterString(literalFrontmatter, 'title'), 'Quoted "Title"')
  assert.equal(
    parseFrontmatterString(literalFrontmatter, 'description'),
    'First folded line second folded line.\nSecond paragraph.',
  )
  assert.equal(
    parseFrontmatterString(literalFrontmatter, 'translationNotes'),
    '- Keep "Npcify" untranslated\n- Explain slang in footnotes\n\nTone: wry and casual.',
  )
  assert.equal(parseFrontmatterString(literalFrontmatter, 'singleQuoted'), "Don't translate this phrase")
  assert.equal(
    parseFrontmatterString(literalFrontmatter, 'wrappedPlain'),
    'Keep brand names intact across every paragraph.',
  )
  assert.equal(parseFrontmatterString(literalFrontmatter, 'cover'), '')
  assert.equal(parseFrontmatterString(literalFrontmatter, 'emptyNull'), '')
  assert.equal(parseFrontmatterString(literalFrontmatter, 'missingKey'), '')

  const withoutNotes = removeFrontmatterValue(literalFrontmatter, 'translationNotes')
  assert.equal(parseFrontmatterString(withoutNotes, 'translationNotes'), '')
  assert.doesNotMatch(withoutNotes, /Explain slang in footnotes/)
  assert.doesNotMatch(withoutNotes, /Tone: wry and casual/)
  assert.equal(parseFrontmatterString(withoutNotes, 'status'), 'public')
  assert.match(withoutNotes, /key: blog-media\/example\.webp/)

  const replacedDesc = upsertFrontmatterValue(withoutNotes, 'description', 'Translated summary')
  assert.equal(parseFrontmatterString(replacedDesc, 'description'), 'Translated summary')
  assert.doesNotMatch(replacedDesc, /First folded line/)
  assert.doesNotMatch(replacedDesc, /Second paragraph/)
})

test('translateArticle forwards translationNotes to single-chunk and chunked requests', async () => {
  const calls = []
  const fakeTranslate = async (input) => {
    calls.push(input)
    return {
      title: `EN:${input.title}`,
      description: input.description ? `EN:${input.description}` : '',
      body: input.body ? `EN:${input.body}` : '',
    }
  }

  const notes = 'Keep Npcify untranslated.'
  await translateArticle(
    {
      lang: 'en',
      sourceLanguage: 'Chinese',
      title: '标题',
      description: '简介',
      body: '第一段\n\n第二段',
      translationNotes: notes,
    },
    fakeTranslate,
    1000,
  )

  assert.equal(calls.length, 1)
  assert.equal(calls[0].translationNotes, notes)

  calls.length = 0
  await translateArticle(
    {
      lang: 'en',
      sourceLanguage: 'Chinese',
      title: '标题',
      description: '简介',
      body: `${'第一段内容很长。'.repeat(10)}\n\n${'第二段内容很长。'.repeat(10)}`,
      translationNotes: notes,
    },
    fakeTranslate,
    100,
  )

  assert.equal(calls.length, 3)
  for (const call of calls) {
    assert.equal(call.translationNotes, notes)
  }
})

test('translate-posts CLI sends translationNotes to LLM, strips them from outputs, and re-translates on note edits', async () => {
  const workDir = await mkdtemp(path.join(tmpdir(), 'blog-translate-notes-'))
  const capturedRequests = []

  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) {
      chunks.push(chunk)
    }
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    capturedRequests.push(payload)
    const userPayload = JSON.parse(payload.messages[1].content)

    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: `[${userPayload.targetLanguageCode}] ${userPayload.title}`,
                description: `[${userPayload.targetLanguageCode}] ${userPayload.description}`,
                body: `[${userPayload.targetLanguageCode}] ${userPayload.body.trim()}`,
              }),
            },
          },
        ],
      }),
    )
  })

  try {
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const baseUrl = `http://127.0.0.1:${address.port}/v1`

    await cp(templateScriptsDir, path.join(workDir, 'scripts'), { recursive: true })
    await mkdir(path.join(workDir, 'posts', 'Tech'), { recursive: true })

    const postPath = path.join(workDir, 'posts', 'Tech', 'demo.md')
    await writeFile(
      postPath,
      [
        '---',
        'title: 测试文章',
        'description: 简短摘要',
        'category: Tech',
        'date: 2026-12-26 16:00',
        'status: public',
        'translationNotes: |-',
        '  - Keep "Npcify" untranslated',
        '  - Explain cultural puns in footnotes',
        '---',
        '',
        '这是一篇测试中文文章，包含足够多的汉字用来触发语言检测。',
        '',
      ].join('\n'),
      'utf8',
    )

    const env = {
      ...process.env,
      TRANSLATION_OPENAI_API_KEY: 'test-key',
      TRANSLATION_OPENAI_BASE_URL: baseUrl,
      TRANSLATION_OPENAI_MODEL: 'test-model',
      TRANSLATION_LANGUAGES: 'zh,en',
      TRANSLATION_SOURCE_LANG: 'zh',
    }

    await execFileAsync(process.execPath, [path.join(workDir, 'scripts', 'translate-posts.mjs')], {
      cwd: workDir,
      env,
    })

    assert.equal(capturedRequests.length, 1)
    assert.match(capturedRequests[0].messages[0].content, /Keep "Npcify" untranslated/)
    assert.match(capturedRequests[0].messages[0].content, /Explain cultural puns in footnotes/)

    const translatedPath = path.join(workDir, 'translations', 'en', 'Tech', 'demo.md')
    const translatedContent = await readFile(translatedPath, 'utf8')
    assert.doesNotMatch(translatedContent, /translationNotes/)
    assert.doesNotMatch(translatedContent, /Explain cultural puns in footnotes/)
    assert.match(translatedContent, /title: "\[en\] 测试文章"/)

    // Second run with unchanged file skips re-translation.
    await execFileAsync(process.execPath, [path.join(workDir, 'scripts', 'translate-posts.mjs')], {
      cwd: workDir,
      env,
    })
    assert.equal(capturedRequests.length, 1)

    // Updating translationNotes invalidates sourceHash and sends updated notes.
    await writeFile(
      postPath,
      [
        '---',
        'title: 测试文章',
        'description: 简短摘要',
        'category: Tech',
        'date: 2026-12-26 16:00',
        'status: public',
        'translationNotes: Keep "Npcify" untranslated and use concise phrasing.',
        '---',
        '',
        '这是一篇测试中文文章，包含足够多的汉字用来触发语言检测。',
        '',
      ].join('\n'),
      'utf8',
    )

    await execFileAsync(process.execPath, [path.join(workDir, 'scripts', 'translate-posts.mjs')], {
      cwd: workDir,
      env,
    })
    assert.equal(capturedRequests.length, 2)
    assert.match(
      capturedRequests[1].messages[0].content,
      /Keep "Npcify" untranslated and use concise phrasing\./,
    )
  } finally {
    await new Promise((resolve) => server.close(resolve))
    await rm(workDir, { recursive: true, force: true })
  }
})

test('MDC parser with remarkSafeMath renders clickable footnote refs and backrefs', async () => {
  const parser = await createMarkdownParser({
    remark: {
      plugins: {
        'remark-math': { instance: remarkSafeMath },
      },
    },
    highlight: false,
  })

  const markdown = mergeTranslatedBodyChunks([
    [
      '初月の売上は$300から$1,000に伸びた。AI様のために人類をニラにする[^1]。',
      '',
      '[^1]: 原文の比喩表現に関する訳注。',
    ].join('\n'),
  ])

  const parsed = await parser(markdown)
  const refLinks = findNodes(
    parsed.body,
    (node) => node.type === 'element' && node.tag === 'a' && node.props?.dataFootnoteRef !== undefined,
  )
  const backRefs = findNodes(
    parsed.body,
    (node) => node.type === 'element' && node.tag === 'a' && node.props?.dataFootnoteBackref !== undefined,
  )
  const sections = findNodes(
    parsed.body,
    (node) => node.type === 'element' && node.tag === 'section' && node.props?.dataFootnotes !== undefined,
  )

  assert.equal(refLinks.length, 1)
  assert.equal(refLinks[0].props.href, '#user-content-fn-1')
  assert.equal(refLinks[0].props.id, 'user-content-fnref-1')
  assert.equal(sections.length, 1)
  assert.equal(backRefs.length, 1)
  assert.equal(backRefs[0].props.href, '#user-content-fnref-1')
})

test('getArticleRouteLocation builds named article route from originalTitle when translated', () => {
  assert.deepEqual(
    getArticleRouteLocation({
      title: 'Broken Window Fallacy?',
      originalTitle: '破窗谬论 : 裁军会导致大量失业吗？',
    }),
    {
      name: 'articles-title',
      params: { title: '破窗谬论 : 裁军会导致大量失业吗？' },
    },
  )

  assert.deepEqual(
    getArticleRouteLocation({
      title: 'What is AI?',
    }),
    {
      name: 'articles-title',
      params: { title: 'What is AI?' },
    },
  )
})
