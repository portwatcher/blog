(function () {
  var media = window.BlogCmsMedia;
  if (!media) {
    console.error('s3-media-core.js must be loaded before s3-media-raw-editor.js.');
    return;
  }

  function nextFrame() {
    return new Promise(function (resolve) {
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(function () {
          resolve();
        });
      } else {
        window.setTimeout(resolve, 16);
      }
    });
  }

  function findReactFiber(element) {
    if (!element) return null;
    var keys = Object.keys(element);
    for (var i = 0; i < keys.length; i += 1) {
      var key = keys[i];
      if (
        key.indexOf('__reactFiber$') === 0 ||
        key.indexOf('__reactContainer$') === 0 ||
        key.indexOf('__reactInternalInstance$') === 0
      ) {
        return element[key];
      }
    }
    return null;
  }

  function getSlateEditor(editable) {
    var fiber = findReactFiber(editable);
    while (fiber) {
      var props = fiber.memoizedProps;
      if (props && props.editor && Array.isArray(props.editor.children) && typeof props.editor.apply === 'function') {
        return props.editor;
      }
      fiber = fiber.return;
    }
    return null;
  }

  function getNodeAtPath(root, path) {
    if (!root || !Array.isArray(path)) return null;
    var current = root;
    for (var i = 0; i < path.length; i += 1) {
      var index = path[i];
      if (!current || !Array.isArray(current.children) || index < 0 || index >= current.children.length) {
        return null;
      }
      current = current.children[index];
    }
    return current;
  }

  function isValidSlatePoint(editor, point) {
    if (!editor || !point || !Array.isArray(point.path) || typeof point.offset !== 'number') {
      return false;
    }
    var node = getNodeAtPath(editor, point.path);
    if (!node || typeof node.text !== 'string') {
      return false;
    }
    return point.offset >= 0 && point.offset <= node.text.length;
  }

  function findFirstLeafPoint(root, basePath) {
    var node = getNodeAtPath(root, basePath);
    var path = basePath.slice();
    while (node && Array.isArray(node.children) && node.children.length > 0) {
      path.push(0);
      node = node.children[0];
    }
    if (!node || typeof node.text !== 'string') {
      return null;
    }
    return { path: path, offset: 0 };
  }

  function findLastLeafPoint(root, basePath) {
    var node = getNodeAtPath(root, basePath);
    var path = basePath.slice();
    while (node && Array.isArray(node.children) && node.children.length > 0) {
      var lastIndex = node.children.length - 1;
      path.push(lastIndex);
      node = node.children[lastIndex];
    }
    if (!node || typeof node.text !== 'string') {
      return null;
    }
    return { path: path, offset: node.text.length };
  }

  function clampPointToValidLeaf(editor, point) {
    if (isValidSlatePoint(editor, point)) {
      return point;
    }
    if (!editor || !Array.isArray(editor.children) || editor.children.length === 0) {
      return null;
    }

    var candidatePath = point && Array.isArray(point.path) ? point.path.slice() : [];
    while (candidatePath.length > 0) {
      var existing = getNodeAtPath(editor, candidatePath);
      if (existing) {
        if (typeof existing.text === 'string') {
          var rawOffset = typeof point.offset === 'number' ? point.offset : existing.text.length;
          return {
            path: candidatePath,
            offset: Math.max(0, Math.min(existing.text.length, rawOffset)),
          };
        }
        var leaf = findLastLeafPoint(editor, candidatePath);
        if (leaf) {
          return leaf;
        }
      }
      candidatePath.pop();
    }

    return findLastLeafPoint(editor, []);
  }

  function cloneSlateSelection(selection) {
    if (!selection || !selection.anchor || !selection.focus) return null;
    if (!Array.isArray(selection.anchor.path) || !Array.isArray(selection.focus.path)) return null;
    return {
      anchor: { path: selection.anchor.path.slice(), offset: selection.anchor.offset },
      focus: { path: selection.focus.path.slice(), offset: selection.focus.offset },
    };
  }

  function isCollapsedSelection(selection) {
    if (!selection || !selection.anchor || !selection.focus) return false;
    if (selection.anchor.offset !== selection.focus.offset) return false;
    if (selection.anchor.path.length !== selection.focus.path.length) return false;
    for (var i = 0; i < selection.anchor.path.length; i += 1) {
      if (selection.anchor.path[i] !== selection.focus.path[i]) return false;
    }
    return true;
  }

  function setRawEditorStatus(root, message, isError) {
    if (!root) return;

    var status = root.querySelector('.blog-cms-upload-status');
    if (!status) {
      status = document.createElement('div');
      status.className = 'blog-cms-upload-status';
      root.appendChild(status);
    }

    status.textContent = message || '';
    status.dataset.visible = message ? 'true' : 'false';
    status.dataset.error = isError ? 'true' : 'false';

    if (message && !isError) {
      window.clearTimeout(status._hideTimer);
      status._hideTimer = window.setTimeout(function () {
        status.dataset.visible = 'false';
      }, 2400);
    }
  }

  function getRawEditorRoot(target) {
    if (!target || !target.closest) return null;
    var root = target.closest('.cms-editor-raw');
    if (!root || root.closest('.blog-cms-media-library')) return null;
    return root;
  }

  function getEditableTarget(root) {
    if (!root) return null;
    return root.querySelector('[contenteditable="true"], textarea');
  }

  function isSlateEditable(target) {
    return Boolean(target && target.hasAttribute && target.hasAttribute('data-slate-editor'));
  }

  function isRangeConnectedInTarget(target, range) {
    return Boolean(
      target &&
      range &&
      range.startContainer &&
      range.endContainer &&
      range.startContainer.isConnected &&
      range.endContainer.isConnected &&
      target.contains(range.startContainer) &&
      target.contains(range.endContainer)
    );
  }

  function getDropCaretRange(target, event) {
    if (!target || !event || typeof event.clientX !== 'number' || typeof event.clientY !== 'number') {
      return null;
    }

    var range = null;
    if (typeof document.caretRangeFromPoint === 'function') {
      range = document.caretRangeFromPoint(event.clientX, event.clientY);
    } else if (typeof document.caretPositionFromPoint === 'function') {
      var position = document.caretPositionFromPoint(event.clientX, event.clientY);
      if (position && position.offsetNode) {
        range = document.createRange();
        range.setStart(position.offsetNode, position.offset);
        range.collapse(true);
      }
    }

    return isRangeConnectedInTarget(target, range) ? range : null;
  }

  function createEndRange(target) {
    if (!target) return null;
    var leaves = target.querySelectorAll('[data-slate-string], [data-slate-zero-width]');
    var range = document.createRange();
    if (leaves.length > 0) {
      var lastLeaf = leaves[leaves.length - 1];
      var textNode = lastLeaf.firstChild;
      if (textNode && textNode.nodeType === 3) {
        var isZeroWidth = lastLeaf.hasAttribute('data-slate-zero-width');
        range.setStart(textNode, isZeroWidth ? 0 : textNode.textContent.length);
        range.collapse(true);
        return range;
      }
    }
    range.selectNodeContents(target);
    range.collapse(false);
    return range;
  }

  function captureInsertionPoint(target, dropEvent) {
    if (!target) return null;

    if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
      return {
        type: 'field',
        start: target.selectionStart || 0,
        end: target.selectionEnd || target.selectionStart || 0,
      };
    }

    var slateEditor = isSlateEditable(target) ? getSlateEditor(target) : null;
    var slateSelection = slateEditor ? cloneSlateSelection(slateEditor.selection) : null;

    var dropRange = getDropCaretRange(target, dropEvent);
    if (dropRange) {
      return { type: 'range', range: dropRange.cloneRange(), slateSelection: slateSelection };
    }

    var selection = window.getSelection && window.getSelection();
    if (selection && selection.rangeCount) {
      var range = selection.getRangeAt(0);
      if (isRangeConnectedInTarget(target, range)) {
        return { type: 'range', range: range.cloneRange(), slateSelection: slateSelection };
      }
    }

    return slateSelection ? { type: 'slate', slateSelection: slateSelection } : null;
  }

  function restoreInsertionPoint(target, insertionPoint) {
    if (!target) return;

    if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
      if (insertionPoint && insertionPoint.type === 'field') {
        target.selectionStart = insertionPoint.start;
        target.selectionEnd = insertionPoint.end;
      }
      return;
    }

    var selection = window.getSelection && window.getSelection();
    if (selection && insertionPoint && insertionPoint.type === 'range' && isRangeConnectedInTarget(target, insertionPoint.range)) {
      selection.removeAllRanges();
      selection.addRange(insertionPoint.range.cloneRange());
      return;
    }

    var slateEditor = isSlateEditable(target) ? getSlateEditor(target) : null;
    if (slateEditor && insertionPoint && insertionPoint.slateSelection) {
      var safeAnchor = clampPointToValidLeaf(slateEditor, insertionPoint.slateSelection.anchor);
      var safeFocus = clampPointToValidLeaf(slateEditor, insertionPoint.slateSelection.focus);
      if (safeAnchor && safeFocus) {
        slateEditor.apply({
          type: 'set_selection',
          properties: slateEditor.selection,
          newProperties: { anchor: safeAnchor, focus: safeFocus },
        });
        return;
      }
    }

    if (selection) {
      var hasTargetRange = selection.rangeCount > 0 && isRangeConnectedInTarget(target, selection.getRangeAt(0));
      if (!hasTargetRange) {
        var endRange = createEndRange(target);
        if (endRange) {
          selection.removeAllRanges();
          selection.addRange(endRange);
        }
      }
    }
  }

  function ensureSlateSelection(target) {
    var slateEditor = getSlateEditor(target);
    if (!slateEditor) return null;
    if (!slateEditor.selection || !isValidSlatePoint(slateEditor, slateEditor.selection.anchor)) {
      var fallbackPoint = findLastLeafPoint(slateEditor, []);
      if (fallbackPoint) {
        slateEditor.apply({
          type: 'set_selection',
          properties: slateEditor.selection,
          newProperties: { anchor: fallbackPoint, focus: fallbackPoint },
        });
      }
    }
    return slateEditor;
  }

  function insertTextIntoSlateTarget(target, text, insertionPoint) {
    target.focus();
    restoreInsertionPoint(target, insertionPoint);
    document.dispatchEvent(new Event('selectionchange'));

    if (typeof DataTransfer === 'function') {
      var dataTransfer = new DataTransfer();
      dataTransfer.setData('text/plain', text);

      if (typeof InputEvent === 'function') {
        try {
          var beforeInput = new InputEvent('beforeinput', {
            bubbles: true,
            cancelable: true,
            inputType: 'insertFromPaste',
            dataTransfer: dataTransfer,
          });
          if (beforeInput.dataTransfer && beforeInput.dataTransfer.getData('text/plain') === text) {
            target.dispatchEvent(beforeInput);
            if (beforeInput.defaultPrevented) {
              return true;
            }
          }
        } catch (_error) {}
      }

      ensureSlateSelection(target);

      if (typeof ClipboardEvent === 'function') {
        try {
          var pasteEvent = new ClipboardEvent('paste', {
            bubbles: true,
            cancelable: true,
            clipboardData: dataTransfer,
          });
          target.dispatchEvent(pasteEvent);
          if (pasteEvent.defaultPrevented) {
            return true;
          }
        } catch (_error) {}
      }
    }

    var slateEditor = ensureSlateSelection(target);
    if (slateEditor && typeof slateEditor.insertTextData === 'function') {
      return Boolean(slateEditor.insertTextData({
        getData: function (type) {
          return type === 'text/plain' ? text : '';
        },
      }));
    }

    return false;
  }

  function insertTextAtTarget(target, text, insertionPoint) {
    if (!target) return false;

    if (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT') {
      target.focus();
      restoreInsertionPoint(target, insertionPoint);
      var start = target.selectionStart || 0;
      var end = target.selectionEnd || start;
      var value = target.value || '';
      target.value = value.slice(0, start) + text + value.slice(end);
      target.selectionStart = target.selectionEnd = start + text.length;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    if (isSlateEditable(target)) {
      return insertTextIntoSlateTarget(target, text, insertionPoint);
    }

    target.focus();
    restoreInsertionPoint(target, insertionPoint);
    if (document.execCommand) {
      return document.execCommand('insertText', false, text);
    }

    return false;
  }

  async function uploadFilesForRawEditor(root, files, dropEvent) {
    var editable = getEditableTarget(root);
    if (!editable || !files.length) return;
    var insertionPoint = captureInsertionPoint(editable, dropEvent);

    for (var index = 0; index < files.length; index += 1) {
      var file = files[index];
      var kind = media.getMediaKind(file);

      try {
        setRawEditorStatus(root, 'Uploading ' + file.name + '...', false);
        var asset = await media.uploadFileToAsset(file, function (progress) {
          setRawEditorStatus(root, 'Uploading ' + file.name + ' (' + progress + '%)...', false);
        });
        insertTextAtTarget(editable, media.withBlockSpacing(media.makeMdcBlock(asset, kind)), insertionPoint);
        await nextFrame();
        insertionPoint = captureInsertionPoint(editable);
        setRawEditorStatus(root, 'Inserted ' + file.name + '.', false);
      } catch (error) {
        setRawEditorStatus(
          root,
          error && error.message ? error.message : String(error),
          true
        );
      }
    }
  }

  function registerRawMarkdownUploadHandlers() {
    document.addEventListener('paste', function (event) {
      var root = getRawEditorRoot(event.target);
      if (!root) return;

      var files = media.getTransferMediaFiles(event.clipboardData);
      if (!files.length) return;

      event.preventDefault();
      event.stopPropagation();
      uploadFilesForRawEditor(root, files);
    }, true);

    document.addEventListener('dragover', function (event) {
      var root = getRawEditorRoot(event.target);
      if (!root || !media.getTransferMediaFiles(event.dataTransfer).length) return;

      event.preventDefault();
      root.dataset.draggingMedia = 'true';
    }, true);

    document.addEventListener('dragleave', function (event) {
      var root = getRawEditorRoot(event.target);
      if (!root) return;
      root.dataset.draggingMedia = 'false';
    }, true);

    document.addEventListener('drop', function (event) {
      var root = getRawEditorRoot(event.target);
      if (!root) return;

      var files = media.getTransferMediaFiles(event.dataTransfer);
      if (!files.length) return;

      event.preventDefault();
      event.stopPropagation();
      root.dataset.draggingMedia = 'false';
      uploadFilesForRawEditor(root, files, event);
    }, true);
  }

  media.slate = {
    findReactFiber: findReactFiber,
    getSlateEditor: getSlateEditor,
    getNodeAtPath: getNodeAtPath,
    isValidSlatePoint: isValidSlatePoint,
    findFirstLeafPoint: findFirstLeafPoint,
    findLastLeafPoint: findLastLeafPoint,
    clampPointToValidLeaf: clampPointToValidLeaf,
    isCollapsedSelection: isCollapsedSelection,
  };
  media.insertTextAtTarget = insertTextAtTarget;
  media.registerRawMarkdownUploadHandlers = registerRawMarkdownUploadHandlers;
})();
