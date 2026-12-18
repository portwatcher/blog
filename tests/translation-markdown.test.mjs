import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarkdownParser } from '@nuxtjs/mdc/runtime'
import remarkSafeMath from '../lib/remark-safe-math.ts'
import {
  buildTranslationSystemPrompt,
  matchesTargetPaths,
  mergeTranslatedBodyChunks,
} from '../templates/content-repo/scripts/translation-markdown.mjs'
import { getArticleRouteLocation } from '../utils/index.ts'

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
