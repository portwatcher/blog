(function () {
  var media = window.BlogCmsMedia;
  var slate = media && media.slate;
  if (!slate) {
    console.error('s3-media-raw-editor.js must be loaded before private-text.js.');
    return;
  }

  // Keep in step with server/utils/career-private-text.ts.
  var MARKER = '^^';
  // Only these pages black out marked text; anywhere else it would show in full.
  var CAREER_PAGES = /^#\/collections\/career(?:_profile)?\//;
  // What starts a heading, quote or list item in Markdown mode must stay in front.
  var LINE_PREFIX = /^\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+)*/;

  function isBefore(a, b) {
    var length = Math.min(a.path.length, b.path.length);
    for (var i = 0; i < length; i += 1) {
      if (a.path[i] !== b.path[i]) return a.path[i] < b.path[i];
    }
    return a.offset < b.offset;
  }

  function isText(node) {
    return typeof node.text === 'string';
  }

  /** Lists every block that holds text itself, with its text leaves in one line. */
  function listTextBlocks(editor) {
    var blocks = [];

    function addLeaves(block, node, path, depth) {
      if (isText(node)) {
        block.leaves.push({
          path: path,
          start: block.text.length,
          length: node.text.length,
          // Markers go outside links and bold text wherever there is a choice.
          nesting: depth * 10 + Object.keys(node).length,
        });
        block.text += node.text;
        return;
      }
      node.children.forEach(function (child, index) {
        addLeaves(block, child, path.concat(index), depth + 1);
      });
    }

    function visit(node, path) {
      if (!Array.isArray(node.children) || (path.length && editor.isVoid(node))) return;
      var holdsText = node.children.some(function (child) {
        return isText(child) || editor.isInline(child);
      });
      if (path.length && holdsText) {
        var block = { text: '', leaves: [] };
        addLeaves(block, node, path, 0);
        blocks.push(block);
        return;
      }
      node.children.forEach(function (child, index) {
        visit(child, path.concat(index));
      });
    }

    visit(editor, []);
    return blocks;
  }

  function findSelectedPart(block, start, end) {
    var from = null;
    var to = null;
    block.leaves.forEach(function (leaf) {
      var leafStart = { path: leaf.path, offset: 0 };
      var leafEnd = { path: leaf.path, offset: leaf.length };
      if (isBefore(leafEnd, start) || isBefore(end, leafStart)) return;
      var isStart = start.path.join() === leaf.path.join();
      var isEnd = end.path.join() === leaf.path.join();
      if (from === null) from = leaf.start + (isStart ? start.offset : 0);
      to = leaf.start + (isEnd ? end.offset : leaf.length);
    });
    return from === null ? null : { from: from, to: to };
  }

  /** Splits a part into lines and leaves out line prefixes and outer spaces. */
  function listLines(text, part) {
    var lines = [];
    var lineStart = 0;
    text.split('\n').forEach(function (line) {
      var from = Math.max(part.from, lineStart + LINE_PREFIX.exec(line)[0].length);
      var to = Math.min(part.to, lineStart + line.length);
      while (from < to && /\s/.test(text[from])) from += 1;
      while (from < to && /\s/.test(text[to - 1])) to -= 1;
      if (from < to) lines.push({ from: from, to: to, lineStart: lineStart, lineEnd: lineStart + line.length });
      lineStart += line.length + 1;
    });
    return lines;
  }

  /** The marked stretches of one line, markers included. */
  function listMarked(text, line) {
    var positions = [];
    var at = text.indexOf(MARKER, line.lineStart);
    while (at !== -1 && at < line.lineEnd) {
      positions.push(at);
      at = text.indexOf(MARKER, at + MARKER.length);
    }
    var pairs = [];
    for (var i = 0; i + 1 < positions.length; i += 2) {
      pairs.push({ from: positions[i], to: positions[i + 1] + MARKER.length });
    }
    return pairs;
  }

  function locate(block, offset) {
    return block.leaves
      .filter(function (leaf) {
        return offset >= leaf.start && offset <= leaf.start + leaf.length;
      })
      .sort(function (a, b) {
        return a.nesting - b.nesting;
      })[0];
  }

  function removeMarker(editor, block, offset) {
    // Highest first, as a marker may be spread over two leaves.
    for (var at = offset + MARKER.length - 1; at >= offset; at -= 1) {
      var leaf = block.leaves.find(function (candidate) {
        return at >= candidate.start && at < candidate.start + candidate.length;
      });
      editor.apply({ type: 'remove_text', path: leaf.path, offset: at - leaf.start, text: block.text[at] });
    }
  }

  function insertMarker(editor, block, offset) {
    var leaf = locate(block, offset);
    editor.apply({ type: 'insert_text', path: leaf.path, offset: offset - leaf.start, text: MARKER });
  }

  /**
   * Finds out what the button would do: take the markers away when everything
   * selected is private already, otherwise make all of it private.
   */
  function plan(editor) {
    var selection = editor && editor.selection;
    if (!selection || slate.isCollapsedSelection(selection)) return null;
    var isForward = isBefore(selection.anchor, selection.focus);
    var start = isForward ? selection.anchor : selection.focus;
    var end = isForward ? selection.focus : selection.anchor;

    var targets = [];
    listTextBlocks(editor).forEach(function (block) {
      var part = findSelectedPart(block, start, end);
      if (!part) return;
      listLines(block.text, part).forEach(function (line) {
        var touched = listMarked(block.text, line).filter(function (pair) {
          return pair.from < line.to && pair.to > line.from;
        });
        var isPrivate = touched.some(function (pair) {
          return pair.from <= line.from && pair.to >= line.to;
        });
        targets.push({ block: block, line: line, touched: touched, isPrivate: isPrivate });
      });
    });
    if (!targets.length) return null;

    return {
      targets: targets,
      isPrivate: targets.every(function (target) {
        return target.isPrivate;
      }),
    };
  }

  function togglePrivateText(editor) {
    var planned = plan(editor);
    if (!planned) return false;

    // From the last to the first, so that no change moves a place still to come.
    planned.targets.slice().reverse().forEach(function (target) {
      if (!planned.isPrivate && target.isPrivate) return;
      var edits = [];
      target.touched.forEach(function (pair) {
        edits.push({ at: pair.from, run: removeMarker }, { at: pair.to - MARKER.length, run: removeMarker });
      });
      if (!planned.isPrivate) {
        var first = target.touched[0];
        var last = target.touched[target.touched.length - 1];
        var from = first && first.from < target.line.from ? first.from : target.line.from;
        var to = last && last.to > target.line.to ? last.to : target.line.to;
        // A marker already at an edge is kept rather than removed and put back.
        edits = edits.filter(function (edit) {
          return edit.at !== from && edit.at !== to - MARKER.length;
        });
        if (!first || first.from !== from) edits.push({ at: from, run: insertMarker });
        if (!last || last.to !== to) edits.push({ at: to, run: insertMarker });
      }
      edits.sort(function (a, b) {
        return b.at - a.at;
      }).forEach(function (edit) {
        edit.run(editor, target.block, edit.at);
      });
    });
    return true;
  }

  function getActiveEditor() {
    var selection = window.getSelection && window.getSelection();
    if (!CAREER_PAGES.test(window.location.hash) || !selection || selection.isCollapsed || !selection.rangeCount) {
      return null;
    }
    var node = selection.anchorNode;
    var element = node && (node.nodeType === 1 ? node : node.parentElement);
    var editable = element && element.closest('.cms-editor-visual [data-slate-editor], .cms-editor-raw [data-slate-editor]');
    return editable ? slate.getSlateEditor(editable) : null;
  }

  function createButton() {
    var button = document.createElement('button');
    button.type = 'button';
    button.hidden = true;
    button.className = 'blog-cms-private-text';
    button.style.cssText = 'position:fixed;z-index:10000;padding:6px 12px;border:0;border-radius:4px;'
      + 'background:#1d1f21;color:#fff;font:500 13px/1.4 system-ui,sans-serif;cursor:pointer;'
      + 'box-shadow:0 2px 8px rgba(0,0,0,.25);';
    document.body.appendChild(button);
    return button;
  }

  function registerPrivateTextButton() {
    var button = createButton();

    function update() {
      var editor = getActiveEditor();
      var planned = plan(editor);
      button.hidden = !planned;
      button.style.display = planned ? 'block' : 'none';
      if (!planned) return;

      button.textContent = planned.isPrivate ? 'Make public' : 'Make private';
      var box = window.getSelection().getRangeAt(0).getBoundingClientRect();
      var top = box.top - button.offsetHeight - 8;
      button.style.top = Math.max(8, top < 60 ? Math.min(box.bottom + 8, window.innerHeight - 48) : top) + 'px';
      button.style.left = Math.max(8, Math.min(box.left, window.innerWidth - button.offsetWidth - 8)) + 'px';
    }

    var timer = 0;
    function updateSoon() {
      window.clearTimeout(timer);
      // The editor takes over the browser's selection with a short delay.
      timer = window.setTimeout(update, 150);
    }

    document.addEventListener('selectionchange', updateSoon);
    window.addEventListener('scroll', updateSoon, true);
    window.addEventListener('hashchange', updateSoon);
    // Keeps the text selected while the button is pressed.
    button.addEventListener('mousedown', function (event) {
      event.preventDefault();
    });
    button.addEventListener('click', function () {
      togglePrivateText(getActiveEditor());
      updateSoon();
    });
  }

  media.togglePrivateText = togglePrivateText;
  registerPrivateTextButton();
})();
