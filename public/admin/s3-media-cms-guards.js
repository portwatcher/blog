(function () {
  var media = window.BlogCmsMedia;
  var slate = media && media.slate;
  if (!media || !slate) {
    console.error('s3-media-raw-editor.js must be loaded before s3-media-cms-guards.js.');
    return;
  }

  var patchedVisualEditors = typeof WeakSet === 'function' ? new WeakSet() : null;
  var guardedStores = typeof WeakSet === 'function' ? new WeakSet() : null;

  function isVoidBlock(editor, node) {
    if (!editor || !node || typeof node !== 'object' || !Array.isArray(node.children)) {
      return false;
    }
    var isVoid = typeof editor.isVoid === 'function' && editor.isVoid(node);
    var isInline = typeof editor.isInline === 'function' && editor.isInline(node);
    return isVoid && !isInline;
  }

  function getSelectedVoidBlock(editor) {
    if (!editor || !editor.selection || !editor.selection.focus || !Array.isArray(editor.selection.focus.path)) {
      return null;
    }
    var path = editor.selection.focus.path.slice();
    while (path.length > 0) {
      var node = slate.getNodeAtPath(editor, path);
      if (isVoidBlock(editor, node)) {
        return { node: node, path: path };
      }
      path.pop();
    }
    return null;
  }

  function patchVisualSlateEditor(editor) {
    if (!editor || typeof editor.apply !== 'function') return;
    if (patchedVisualEditors && patchedVisualEditors.has(editor)) return;
    if (patchedVisualEditors) {
      patchedVisualEditors.add(editor);
    }

    var originalApply = editor.apply;
    editor.apply = function (op) {
      if (op && op.type === 'set_selection' && op.newProperties) {
        var nextProps = op.newProperties;
        var anchorInvalid = Boolean(nextProps.anchor) && !slate.isValidSlatePoint(editor, nextProps.anchor);
        var focusInvalid = Boolean(nextProps.focus) && !slate.isValidSlatePoint(editor, nextProps.focus);

        if (anchorInvalid || focusInvalid) {
          var safeAnchor = nextProps.anchor ? slate.clampPointToValidLeaf(editor, nextProps.anchor) : nextProps.anchor;
          var safeFocus = nextProps.focus ? slate.clampPointToValidLeaf(editor, nextProps.focus) : nextProps.focus;
          if (!safeAnchor && !safeFocus) {
            return;
          }
          var patchedOp = Object.assign({}, op, {
            newProperties: Object.assign({}, nextProps, {
              anchor: safeAnchor,
              focus: safeFocus,
            }),
          });
          return originalApply.call(editor, patchedOp);
        }
      }

      return originalApply.call(editor, op);
    };
  }

  function insertParagraphAfterVoidBlock(editor, editable, voidBlock) {
    var parentPath = voidBlock.path.slice(0, -1);
    var nextIndex = voidBlock.path[voidBlock.path.length - 1] + 1;
    var nextPath = parentPath.concat(nextIndex);
    var nextPoint = { path: nextPath.concat(0), offset: 0 };

    editor.apply({
      type: 'insert_node',
      path: nextPath,
      node: { type: 'paragraph', children: [{ text: '' }] },
    });
    editor.apply({
      type: 'set_selection',
      properties: editor.selection,
      newProperties: { anchor: nextPoint, focus: nextPoint },
    });
    editable.focus();
  }

  function removeVoidBlock(editor, editable, voidBlock, isBackward) {
    var parentPath = voidBlock.path.slice(0, -1);
    var parent = slate.getNodeAtPath(editor, parentPath);
    if (!parent || !Array.isArray(parent.children)) return;

    var index = voidBlock.path[voidBlock.path.length - 1];
    if (parent.children.length === 1) {
      var replacementPath = parentPath.concat(index + 1);
      editor.apply({
        type: 'insert_node',
        path: replacementPath,
        node: { type: 'paragraph', children: [{ text: '' }] },
      });
      editor.apply({
        type: 'remove_node',
        path: voidBlock.path,
        node: voidBlock.node,
      });
      var resetPoint = { path: parentPath.concat(0, 0), offset: 0 };
      editor.apply({
        type: 'set_selection',
        properties: editor.selection,
        newProperties: { anchor: resetPoint, focus: resetPoint },
      });
      editable.focus();
      return;
    }

    editor.apply({
      type: 'remove_node',
      path: voidBlock.path,
      node: voidBlock.node,
    });

    var targetPoint = null;
    if (isBackward && index > 0) {
      targetPoint = slate.findLastLeafPoint(editor, parentPath.concat(index - 1));
    } else if (index < parent.children.length) {
      targetPoint = slate.findFirstLeafPoint(editor, parentPath.concat(index));
    } else if (index > 0) {
      targetPoint = slate.findLastLeafPoint(editor, parentPath.concat(index - 1));
    }

    if (targetPoint) {
      editor.apply({
        type: 'set_selection',
        properties: editor.selection,
        newProperties: { anchor: targetPoint, focus: targetPoint },
      });
    }
    editable.focus();
  }

  function ensureVisualEditorPatchedFromTarget(target) {
    if (!target || !target.closest) return null;
    var visualRoot = target.closest('.cms-editor-visual');
    if (!visualRoot) return null;
    var editable = visualRoot.querySelector('[data-slate-editor="true"]');
    if (!editable) return null;
    var editor = slate.getSlateEditor(editable);
    if (editor) {
      patchVisualSlateEditor(editor);
    }
    return { editable: editable, editor: editor };
  }

  function registerVisualEditorSafetyHandlers() {
    document.addEventListener('focusin', function (event) {
      ensureVisualEditorPatchedFromTarget(event.target);
    }, true);

    document.addEventListener('mousedown', function (event) {
      ensureVisualEditorPatchedFromTarget(event.target);
    }, true);

    document.addEventListener('keydown', function (event) {
      if (event.defaultPrevented || event.isComposing) return;
      if (!event.target || !event.target.closest) return;
      if (event.target.closest('[contenteditable="false"]')) return;

      var editable = event.target.closest('.cms-editor-visual [data-slate-editor="true"]');
      if (!editable) return;

      var editor = slate.getSlateEditor(editable);
      if (!editor) return;
      patchVisualSlateEditor(editor);

      if (!slate.isCollapsedSelection(editor.selection)) return;
      var voidBlock = getSelectedVoidBlock(editor);
      if (!voidBlock) return;

      if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        insertParagraphAfterVoidBlock(editor, editable, voidBlock);
        return;
      }

      if ((event.key === 'Backspace' || event.key === 'Delete') && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        event.stopPropagation();
        removeVoidBlock(editor, editable, voidBlock, event.key === 'Backspace');
      }
    }, true);
  }

  function findReduxStore() {
    var root = document.getElementById('nc-root') || document.body.firstElementChild;
    var start = slate.findReactFiber(root);
    if (!start) return null;

    var visited = typeof Set === 'function' ? new Set() : null;
    var stack = [start];
    while (stack.length > 0) {
      var fiber = stack.pop();
      if (!fiber) continue;
      if (visited) {
        if (visited.has(fiber)) continue;
        visited.add(fiber);
      }

      var store = fiber.memoizedProps && fiber.memoizedProps.store;
      if (store && typeof store.getState === 'function' && typeof store.subscribe === 'function' && typeof store.dispatch === 'function') {
        return store;
      }
      if (fiber.child) stack.push(fiber.child);
      if (fiber.sibling) stack.push(fiber.sibling);
    }

    return null;
  }

  function getEntryDraft(store) {
    var state = store && typeof store.getState === 'function' ? store.getState() : null;
    return state ? state.entryDraft : null;
  }

  function mapGet(map, key) {
    if (!map) return undefined;
    if (typeof map.get === 'function') return map.get(key);
    return map[key];
  }

  function installRecoveryGuardOnStore(store) {
    if (!store || typeof store.subscribe !== 'function') return false;
    if (guardedStores && guardedStores.has(store)) return true;
    if (guardedStores) {
      guardedStores.add(store);
    }

    var prevDraft = getEntryDraft(store);
    var hadInitialEntryBeforeBackup = Boolean(mapGet(prevDraft, 'entry'));
    var pendingRecoveryRestore = null;
    var isRestoring = false;

    store.subscribe(function () {
      if (isRestoring) return;

      var nextDraft = getEntryDraft(store);
      var prevEntry = mapGet(prevDraft, 'entry');
      var nextEntry = mapGet(nextDraft, 'entry');
      var prevBackup = mapGet(prevDraft, 'localBackup');
      var nextBackup = mapGet(nextDraft, 'localBackup');
      var nextHasChanged = Boolean(mapGet(nextDraft, 'hasChanged'));
      var prevIsPersisting = Boolean(mapGet(prevEntry, 'isPersisting'));
      var nextIsPersisting = Boolean(mapGet(nextEntry, 'isPersisting'));

      if (!nextEntry && !nextBackup) {
        hadInitialEntryBeforeBackup = false;
        pendingRecoveryRestore = null;
        prevDraft = nextDraft;
        return;
      }

      if (!prevBackup && nextBackup) {
        hadInitialEntryBeforeBackup = Boolean(prevEntry);
      }

      if (prevBackup && !nextBackup && nextEntry && nextHasChanged) {
        var prevBackupEntry = mapGet(prevBackup, 'entry');
        if (
          prevBackupEntry &&
          mapGet(nextEntry, 'collection') === mapGet(prevBackupEntry, 'collection') &&
          !hadInitialEntryBeforeBackup
        ) {
          pendingRecoveryRestore = {
            entry: nextEntry,
            collection: mapGet(nextEntry, 'collection') || '',
            slug: mapGet(nextEntry, 'slug') || '',
            newRecord: Boolean(mapGet(nextEntry, 'newRecord')),
          };
        }
      } else if (pendingRecoveryRestore) {
        if (prevIsPersisting && !nextIsPersisting) {
          pendingRecoveryRestore = null;
        } else if (nextEntry && nextHasChanged) {
          pendingRecoveryRestore.entry = nextEntry;
        } else if (nextEntry && !nextHasChanged && nextEntry !== prevEntry) {
          var sameCollection = (mapGet(nextEntry, 'collection') || '') === pendingRecoveryRestore.collection;
          var nextNewRecord = Boolean(mapGet(nextEntry, 'newRecord'));
          var sameTarget = pendingRecoveryRestore.newRecord
            ? nextNewRecord
            : (!nextNewRecord && (mapGet(nextEntry, 'slug') || '') === pendingRecoveryRestore.slug);

          if (sameCollection && sameTarget) {
            var savedEntry = pendingRecoveryRestore.entry;
            pendingRecoveryRestore = null;
            hadInitialEntryBeforeBackup = true;
            isRestoring = true;
            try {
              store.dispatch({
                type: 'DRAFT_LOCAL_BACKUP_RETRIEVED',
                payload: { entry: savedEntry },
              });
              store.dispatch({
                type: 'DRAFT_CREATE_FROM_LOCAL_BACKUP',
              });
            } finally {
              isRestoring = false;
            }
            prevDraft = getEntryDraft(store);
            return;
          }
        }
      }

      if (nextEntry && !nextBackup && !pendingRecoveryRestore) {
        hadInitialEntryBeforeBackup = true;
      }

      prevDraft = nextDraft;
    });

    return true;
  }

  function registerRecoveryRaceGuard() {
    var attached = false;
    var observer = null;

    function tryAttach() {
      if (attached) return true;
      var store = findReduxStore();
      if (store && installRecoveryGuardOnStore(store)) {
        attached = true;
        if (observer) {
          observer.disconnect();
          observer = null;
        }
        return true;
      }
      return false;
    }

    var CMS = window.CMS;
    if (CMS && typeof CMS.init === 'function' && !CMS.init.__blogRecoveryGuarded) {
      var originalInit = CMS.init;
      var wrappedInit = function () {
        var result = originalInit.apply(this, arguments);
        if (!tryAttach()) {
          Promise.resolve().then(tryAttach);
          window.setTimeout(tryAttach, 0);
          window.setTimeout(tryAttach, 50);
        }
        return result;
      };
      wrappedInit.__blogRecoveryGuarded = true;
      CMS.init = wrappedInit;
    }

    if (!tryAttach() && typeof MutationObserver === 'function' && document.body) {
      observer = new MutationObserver(function () {
        tryAttach();
      });
      observer.observe(document.body, { childList: true, subtree: true });
    }
  }

  media.patchVisualSlateEditor = patchVisualSlateEditor;
  media.registerVisualEditorSafetyHandlers = registerVisualEditorSafetyHandlers;
  media.installRecoveryGuardOnStore = installRecoveryGuardOnStore;
  media.registerRecoveryRaceGuard = registerRecoveryRaceGuard;
})();
