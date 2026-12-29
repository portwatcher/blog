import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const read = (name) => fs.readFileSync(new URL(`../public/admin/${name}`, import.meta.url), 'utf8')

const loadToggle = () => {
  const window = {
    addEventListener() {},
    setTimeout,
    clearTimeout,
    BlogCmsMedia: { slate: { isCollapsedSelection: ({ anchor, focus }) => JSON.stringify(anchor) === JSON.stringify(focus) } },
  }
  const element = { style: {}, addEventListener() {} }
  const document = { body: { appendChild() {} }, createElement: () => element, addEventListener() {} }
  vm.runInNewContext(read('private-text.js'), { window, document, console })
  return window.BlogCmsMedia.togglePrivateText
}
const toggle = loadToggle()

const nodeAt = (root, path) => path.reduce((node, index) => node.children[index], root)
const createEditor = (children, anchor, focus = anchor) => {
  const editor = {
    children,
    selection: { anchor, focus },
    isVoid: (node) => node.type === 'shortcode',
    isInline: (node) => node.type === 'link',
    apply({ type, path, offset, text }) {
      const leaf = nodeAt(editor, path)
      if (type === 'remove_text') {
        assert.equal(leaf.text.slice(offset, offset + text.length), text)
      }
      const removed = type === 'remove_text' ? text.length : 0
      leaf.text = leaf.text.slice(0, offset) + (removed ? '' : text) + leaf.text.slice(offset + removed)
    },
  }
  return editor
}
const show = (node) => node.text ?? node.children.map(show).join(node.children.some(({ type }) => type && type !== 'link') ? '\n' : '')
const point = (path, offset) => ({ path, offset })
const p = (...children) => ({ type: 'paragraph', children })

test('selected words are marked, and unmarked again', () => {
  const editor = createEditor([p({ text: 'work for Secret Corp' })], point([0, 0], 16), point([0, 0], 8))
  assert.equal(toggle(editor), true)
  assert.equal(show(editor), 'work for ^^Secret^^ Corp')

  editor.selection = { anchor: point([0, 0], 12), focus: point([0, 0], 15) }
  toggle(editor)
  assert.equal(show(editor), 'work for Secret Corp')
})

test('markers go around bold text and links rather than into them', () => {
  const editor = createEditor([
    p({ text: 'a ' }, { text: 'bold', bold: true }, { text: ' and ' }, { type: 'link', children: [{ text: 'site' }] }, { text: ' z' }),
  ], point([0, 1], 0), point([0, 3, 0], 4))
  toggle(editor)
  assert.deepEqual(editor.children[0].children.map(show), ['a ^^', 'bold', ' and ', 'site', '^^ z'])
})

test('every paragraph and list item gets its own pair, embeds are passed over', () => {
  const item = (text) => ({ type: 'list-item', children: [p({ text })] })
  const editor = createEditor([
    p({ text: 'one two' }),
    { type: 'shortcode', children: [{ text: '' }] },
    { type: 'bulleted-list', children: [item('three'), item('four five')] },
  ], point([0, 0], 4), point([2, 1, 0, 0], 4))
  toggle(editor)
  assert.equal(show(editor), 'one ^^two^^\n\n^^three^^\n^^four^^ five')
})

test('in Markdown mode heading and list signs stay in front', () => {
  const editor = createEditor([p({ text: '## Title' }), p({ text: '- a\n- b' })], point([0, 0], 0), point([1, 0], 7))
  toggle(editor)
  assert.equal(show(editor), '## ^^Title^^\n- ^^a^^\n- ^^b^^')
})

test('a selection that reaches past private words widens them', () => {
  const editor = createEditor([p({ text: 'a ^^b^^ c ^^d^^ e' })], point([0, 0], 4), point([0, 0], 9))
  toggle(editor)
  assert.equal(show(editor), 'a ^^b c^^ ^^d^^ e')

  editor.selection = { anchor: point([0, 0], 0), focus: point([0, 0], show(editor).length) }
  toggle(editor)
  assert.equal(show(editor), '^^a b c d e^^')
})

test('nothing happens without a selection', () => {
  assert.equal(toggle(createEditor([p({ text: 'a' })], point([0, 0], 1))), false)
  assert.equal(toggle(createEditor([p({ text: 'a  ' })], point([0, 0], 1), point([0, 0], 3))), false)
})
