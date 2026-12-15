import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import vm from 'node:vm'

const rootDir = path.resolve(import.meta.dirname, '..')
const adminDir = path.join(rootDir, 'public', 'admin')

const loadAdminScripts = (extraGlobals = {}) => {
  const listeners = new Map()
  const documentMock = {
    body: null,
    addEventListener(type, fn) {
      if (!listeners.has(type)) {
        listeners.set(type, [])
      }
      listeners.get(type).push(fn)
    },
    dispatchEvent(event) {
      for (const fn of listeners.get(event.type) || []) {
        fn(event)
      }
      return !event.defaultPrevented
    },
    getElementById() {
      return null
    },
    createRange() {
      return {
        selectNodeContents() {},
        collapse() {},
        setStart() {},
        cloneRange() {
          return this
        },
      }
    },
    execCommand() {
      throw new Error('document.execCommand must not be called for Slate editors')
    },
  }

  class MockDataTransfer {
    constructor() {
      this._data = new Map()
    }
    setData(type, value) {
      this._data.set(type, String(value))
    }
    getData(type) {
      return this._data.get(type) || ''
    }
  }

  class MockEvent {
    constructor(type, init = {}) {
      this.type = type
      this.bubbles = Boolean(init.bubbles)
      this.cancelable = Boolean(init.cancelable)
      this.defaultPrevented = false
    }
    preventDefault() {
      if (this.cancelable) {
        this.defaultPrevented = true
      }
    }
    stopPropagation() {}
  }

  class MockInputEvent extends MockEvent {
    constructor(type, init = {}) {
      super(type, init)
      this.inputType = init.inputType || ''
      this.dataTransfer = init.dataTransfer || null
    }
  }

  class MockClipboardEvent extends MockEvent {
    constructor(type, init = {}) {
      super(type, init)
      this.clipboardData = init.clipboardData || null
    }
  }

  const windowObj = {
    document: documentMock,
    DataTransfer: MockDataTransfer,
    Event: MockEvent,
    InputEvent: MockInputEvent,
    ClipboardEvent: MockClipboardEvent,
    setTimeout,
    clearTimeout,
    sessionStorage: { getItem: () => '', setItem: () => {} },
    localStorage: { getItem: () => '', setItem: () => {} },
    ...extraGlobals,
  }
  windowObj.window = windowObj

  const context = vm.createContext({
    window: windowObj,
    document: documentMock,
    DataTransfer: MockDataTransfer,
    Event: MockEvent,
    InputEvent: MockInputEvent,
    ClipboardEvent: MockClipboardEvent,
    console,
    setTimeout,
    clearTimeout,
    Promise,
    Set,
    WeakSet,
    Object,
    Array,
    Math,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
  })

  for (const filename of ['s3-media-core.js', 's3-media-raw-editor.js', 's3-media-cms-guards.js']) {
    const code = fs.readFileSync(path.join(adminDir, filename), 'utf8')
    vm.runInContext(code, context, { filename })
  }

  return { media: windowObj.BlogCmsMedia, documentMock, windowObj }
}

const createMockStore = (initialEntryDraft) => {
  let state = { entryDraft: initialEntryDraft }
  const subscribers = []
  const dispatched = []

  const toMap = (value) => {
    if (value && typeof value.get === 'function') {
      return value
    }
    const obj = value || {}
    return {
      _raw: obj,
      get(key) {
        return obj[key]
      },
    }
  }

  const store = {
    dispatched,
    getState() {
      return state
    },
    subscribe(fn) {
      subscribers.push(fn)
      return () => {
        const idx = subscribers.indexOf(fn)
        if (idx >= 0) {
          subscribers.splice(idx, 1)
        }
      }
    },
    dispatch(action) {
      dispatched.push(action)
      const prev = state.entryDraft
      if (action.type === 'DRAFT_LOCAL_BACKUP_RETRIEVED') {
        state = {
          entryDraft: toMap({
            entry: prev.get('entry'),
            hasChanged: prev.get('hasChanged'),
            localBackup: toMap({ entry: toMap(action.payload.entry) }),
          }),
        }
      } else if (action.type === 'DRAFT_CREATE_FROM_LOCAL_BACKUP') {
        const entry = prev.get('localBackup').get('entry')
        state = {
          entryDraft: toMap({
            entry,
            hasChanged: true,
            localBackup: undefined,
          }),
        }
      } else if (action.type === 'DRAFT_CREATE_EMPTY') {
        state = {
          entryDraft: toMap({
            entry: toMap({ ...action.payload, newRecord: true }),
            hasChanged: false,
            localBackup: prev.get('localBackup'),
          }),
        }
      } else if (action.type === 'DRAFT_CREATE_FROM_ENTRY') {
        state = {
          entryDraft: toMap({
            entry: toMap({ ...action.payload.entry, newRecord: false }),
            hasChanged: false,
            localBackup: prev.get('localBackup'),
          }),
        }
      } else if (action.type === 'DRAFT_CHANGE_FIELD') {
        state = {
          entryDraft: toMap({
            entry: toMap({ ...prev.get('entry')._raw, ...action.payload }),
            hasChanged: true,
            localBackup: prev.get('localBackup'),
          }),
        }
      } else if (action.type === 'DRAFT_DISCARD') {
        state = {
          entryDraft: toMap({}),
        }
      }

      for (const listener of subscribers.slice()) {
        listener()
      }
      return action
    },
  }

  return { store, toMap }
}

test('raw editor Slate insertion uses beforeinput insertFromPaste instead of execCommand', () => {
  const { media } = loadAdminScripts()
  const received = []
  let focused = false
  const slateTarget = {
    tagName: 'DIV',
    hasAttribute(name) {
      return name === 'data-slate-editor'
    },
    focus() {
      focused = true
    },
    querySelectorAll() {
      return []
    },
    contains() {
      return false
    },
    dispatchEvent(event) {
      received.push(event)
      if (event.type === 'beforeinput' && event.inputType === 'insertFromPaste') {
        event.preventDefault()
      }
      return !event.defaultPrevented
    },
  }

  const block = '\n\n::s3-image{objectKey="blog-media/test.png" width="100" height="50"}\n::\n\n'
  const inserted = media.insertTextAtTarget(slateTarget, block, null)

  assert.equal(inserted, true)
  assert.equal(focused, true)
  assert.equal(received.length, 1)
  assert.equal(received[0].type, 'beforeinput')
  assert.equal(received[0].inputType, 'insertFromPaste')
  assert.equal(received[0].dataTransfer.getData('text/plain'), block)
})

test('visual editor Slate patch clamps out-of-bounds set_selection paths like [3, 2]', () => {
  const { media } = loadAdminScripts()
  const appliedOps = []
  const editor = {
    children: [
      { type: 'paragraph', children: [{ text: 'Paragraph 1' }] },
      { type: 'paragraph', children: [{ text: 'Paragraph 2' }] },
      { type: 'paragraph', children: [{ text: 'Paragraph 3' }] },
      { type: 'shortcode', id: 's3-image', children: [{ text: '' }] },
    ],
    selection: { anchor: { path: [3, 0], offset: 0 }, focus: { path: [3, 0], offset: 0 } },
    apply(op) {
      appliedOps.push(op)
      if (op.type === 'set_selection') {
        this.selection = op.newProperties
      }
    },
  }

  media.patchVisualSlateEditor(editor)

  editor.apply({
    type: 'set_selection',
    properties: editor.selection,
    newProperties: {
      anchor: { path: [3, 2], offset: 0 },
      focus: { path: [3, 2], offset: 0 },
    },
  })

  assert.deepEqual(JSON.parse(JSON.stringify(editor.selection)), {
    anchor: { path: [3, 0], offset: 0 },
    focus: { path: [3, 0], offset: 0 },
  })
  assert.equal(appliedOps.length, 1)
})

test('recovery race guard restores new-post backup overwritten by late DRAFT_CREATE_EMPTY', () => {
  const { media } = loadAdminScripts()
  const { store, toMap } = createMockStore({ get: () => undefined })
  media.installRecoveryGuardOnStore(store)

  const recovered = { collection: 'posts', slug: '', newRecord: true, title: 'Recovered Title' }
  store.dispatch({ type: 'DRAFT_LOCAL_BACKUP_RETRIEVED', payload: { entry: recovered } })
  store.dispatch({ type: 'DRAFT_CREATE_FROM_LOCAL_BACKUP' })
  // User even edits the recovered title before createEmptyDraft finishes!
  store.dispatch({ type: 'DRAFT_CHANGE_FIELD', payload: { title: 'Recovered + Edited Title' } })
  // Late createEmptyDraft arrives and tries to wipe entryDraft to blank.
  store.dispatch({ type: 'DRAFT_CREATE_EMPTY', payload: { collection: 'posts', slug: '', title: '' } })

  const finalDraft = store.getState().entryDraft
  assert.equal(finalDraft.get('hasChanged'), true)
  assert.equal(finalDraft.get('entry').get('title'), 'Recovered + Edited Title')
  assert.equal(finalDraft.get('localBackup'), undefined)
})

test('recovery race guard restores existing-post backup overwritten by late DRAFT_CREATE_FROM_ENTRY', () => {
  const { media } = loadAdminScripts()
  const { store } = createMockStore({ get: () => undefined })
  media.installRecoveryGuardOnStore(store)

  const recovered = { collection: 'posts', slug: 'my-post', newRecord: false, title: 'Recovered Edit' }
  store.dispatch({ type: 'DRAFT_LOCAL_BACKUP_RETRIEVED', payload: { entry: recovered } })
  store.dispatch({ type: 'DRAFT_CREATE_FROM_LOCAL_BACKUP' })
  store.dispatch({
    type: 'DRAFT_CREATE_FROM_ENTRY',
    payload: { entry: { collection: 'posts', slug: 'my-post', title: 'Stale Server Title' } },
  })

  const finalDraft = store.getState().entryDraft
  assert.equal(finalDraft.get('hasChanged'), true)
  assert.equal(finalDraft.get('entry').get('title'), 'Recovered Edit')
})

test('recovery race guard does not restore after DRAFT_DISCARD', () => {
  const { media } = loadAdminScripts()
  const { store } = createMockStore({ get: () => undefined })
  media.installRecoveryGuardOnStore(store)

  store.dispatch({
    type: 'DRAFT_LOCAL_BACKUP_RETRIEVED',
    payload: { entry: { collection: 'posts', slug: '', newRecord: true, title: 'Old Backup' } },
  })
  store.dispatch({ type: 'DRAFT_CREATE_FROM_LOCAL_BACKUP' })
  store.dispatch({ type: 'DRAFT_DISCARD' })
  store.dispatch({ type: 'DRAFT_CREATE_EMPTY', payload: { collection: 'posts', slug: '', title: '' } })

  const finalDraft = store.getState().entryDraft
  assert.equal(finalDraft.get('hasChanged'), false)
  assert.equal(finalDraft.get('entry').get('title'), '')
})

test('admin index loads all split s3-media scripts and every script stays within line limits', () => {
  const html = fs.readFileSync(path.join(adminDir, 'index.html'), 'utf8')
  const expectedScripts = [
    's3-media-core.js',
    's3-media-raw-editor.js',
    's3-media-cms-guards.js',
    's3-media-library.js',
    's3-media.js',
  ]

  let lastIndex = -1
  for (const filename of expectedScripts) {
    const matchIndex = html.indexOf(`/admin/${filename}?v=`)
    assert.ok(matchIndex > lastIndex, `Expected /admin/${filename} in load order`)
    lastIndex = matchIndex

    const lineCount = fs.readFileSync(path.join(adminDir, filename), 'utf8').split('\n').length
    assert.ok(lineCount <= 600, `${filename} has ${lineCount} lines (expected <= 600)`)
  }
})
