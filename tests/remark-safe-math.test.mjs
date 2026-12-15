import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarkdownParser } from '@nuxtjs/mdc/runtime'
import rehypeMathjax from 'rehype-mathjax'
import remarkSafeMath from '../lib/remark-safe-math.ts'

const parserPromise = createMarkdownParser({
  remark: {
    plugins: {
      'remark-math': { instance: remarkSafeMath },
    },
  },
  rehype: {
    plugins: {
      'rehype-mathjax': { instance: rehypeMathjax },
    },
  },
  highlight: false,
})

const collectTags = (node, tags = []) => {
  if (!node || typeof node !== 'object') {
    return tags
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectTags(item, tags)
    }
    return tags
  }
  if (typeof node.tag === 'string') {
    tags.push(node.tag)
  }
  if (Array.isArray(node.children)) {
    collectTags(node.children, tags)
  }
  return tags
}

const collectText = (node) => {
  if (!node) {
    return ''
  }
  if (typeof node === 'string') {
    return node
  }
  if (Array.isArray(node)) {
    return node.map(collectText).join('')
  }
  if (node.type === 'text') {
    return String(node.value || '')
  }
  if (Array.isArray(node.children)) {
    return node.children.map(collectText).join('')
  }
  return ''
}

test('preserves multiple currency amounts in the Npcify English paragraph without math parsing', async () => {
  const parser = await parserPromise
  const paragraph =
    'My new startup project Npcify officially launched on November 3rd, generating $300 in revenue in the first month. Now, halfway through the second month, it has already surpassed $600, and I estimate it could reach $1,000 this month. In Japan, I reached $30,000 in monthly revenue over a year ago. For the entire following year, it remained at $30,000, with growth flatlining.'

  const parsed = await parser(paragraph)
  const tags = collectTags(parsed.body)
  const text = collectText(parsed.body)

  assert.equal(tags.includes('mjx-container'), false)
  assert.equal(text, paragraph)
})

test('preserves repeated currency amounts across other prose patterns', async () => {
  const parser = await parserPromise
  const cases = [
    'In two years, I reached $40,000. $30,000 in July, $40,000 in August, and $30,000 again in September.',
    'I spent a total of $1500, of which $1000 was purely tuition, and $500 was useful.',
    'There will not be $20 on the roadside, like a $20 bill lying on the street.',
  ]

  for (const input of cases) {
    const parsed = await parser(input)
    const tags = collectTags(parsed.body)
    const text = collectText(parsed.body)

    assert.equal(tags.includes('mjx-container'), false, `unexpected math in: ${input}`)
    assert.equal(text, input)
  }
})

test('keeps currency as plain text while still rendering inline math in the same paragraph', async () => {
  const parser = await parserPromise
  const cases = [
    {
      input: 'It costs $300 and satisfies $x = 1$.',
      expectedPrefix: 'It costs $300 and satisfies ',
    },
    {
      input: 'The price is $20 (about $x$ yen).',
      expectedPrefix: 'The price is $20 (about ',
    },
    {
      input: 'Revenue reached $1,000. Let $n = 2$.',
      expectedPrefix: 'Revenue reached $1,000. Let ',
    },
  ]

  for (const { input, expectedPrefix } of cases) {
    const parsed = await parser(input)
    const tags = collectTags(parsed.body)
    const text = collectText(parsed.body)

    assert.equal(tags.filter((tag) => tag === 'mjx-container').length, 1, `expected 1 math node in: ${input}`)
    assert.equal(text.startsWith(expectedPrefix), true, `currency corrupted in: ${input} -> ${text}`)
  }
})

test('renders existing inline math expressions from blog posts', async () => {
  const parser = await parserPromise
  const markdown = [
    '1. $ x^2 + y^2 = z^2 $',
    '2. $ 3x^3 + 2x^2 + y^3 = z^3 $',
    '',
    '$ x (\\theta) = c_1 + r cos ( \\theta ) a_1 + r sin ( \\theta ) b_1 $',
    '',
    'where $(c_1, c_2, c_3 $) is the center of the circle, $\\vec a$ and $\\vec b$ are unit vectors perpendicular to $\\vec n$.',
    '',
    'Randomize `theta` between $ [0, 2 \\pi] $.',
  ].join('\n')

  const parsed = await parser(markdown)
  const tags = collectTags(parsed.body)

  assert.equal(tags.filter((tag) => tag === 'mjx-container').length, 8)
})

test('renders digit-leading inline math and display math blocks', async () => {
  const parser = await parserPromise
  const markdown = [
    'Inline: $1 + 2 = 3$, $3x^3 + 2x^2 = 0$, $1, 2, 3$, and $2 \\sin(\\theta)$.',
    '',
    '$$',
    'E = mc^2',
    '$$',
  ].join('\n')

  const parsed = await parser(markdown)
  const tags = collectTags(parsed.body)

  assert.equal(tags.filter((tag) => tag === 'mjx-container').length, 5)
})
