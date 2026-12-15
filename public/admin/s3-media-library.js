(function () {
  var media = window.BlogCmsMedia;
  var CMS = window.CMS;

  if (!media || !CMS) {
    console.error('s3-media-core.js and Decap CMS globals must load before s3-media-library.js.');
    return;
  }

  var activeMediaDialogHide = null;

  function injectAdminMediaStyles() {
    if (document.getElementById('blog-cms-media-styles')) return;

    var style = document.createElement('style');
    style.id = 'blog-cms-media-styles';
    style.textContent = [
      '.blog-cms-upload-status{position:absolute;right:12px;bottom:12px;z-index:10;max-width:min(420px,calc(100% - 24px));padding:8px 10px;border:1px solid #d9dee7;border-radius:6px;background:#f8fafc;color:#2f3b3f;font:12px/1.4 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 4px 12px rgba(15,23,42,.12);opacity:0;transform:translateY(4px);pointer-events:none;transition:opacity .16s ease,transform .16s ease;}',
      '.blog-cms-upload-status[data-visible="true"]{opacity:1;transform:translateY(0);}',
      '.blog-cms-upload-status[data-error="true"]{border-color:#f2b8b5;background:#fff1f0;color:#9f1d1d;}',
      '.cms-editor-raw[data-dragging-media="true"] [contenteditable="true"],.cms-editor-raw[data-dragging-media="true"] textarea{outline:2px solid #3a6ea5;outline-offset:-2px;background:#f7fbff;}',
      '.blog-cms-media-library{position:fixed;inset:0;z-index:99999;background:rgba(12,17,19,.58);display:flex;align-items:center;justify-content:center;padding:32px;}',
      '.blog-cms-media-dialog{width:min(1280px,calc(100vw - 64px));height:min(820px,calc(100vh - 64px));background:#fdfdfb;color:#2f3b3f;border-radius:6px;box-shadow:0 24px 80px rgba(0,0,0,.34);display:grid;grid-template-rows:auto auto 1fr;}',
      '.blog-cms-media-header,.blog-cms-media-tools{display:flex;align-items:center;gap:12px;padding:18px 22px;}',
      '.blog-cms-media-header{justify-content:space-between;border-bottom:1px solid #e7e9ed;}',
      '.blog-cms-media-header h2{margin:0;font:700 22px/1.2 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}',
      '.blog-cms-media-close{border:0;background:transparent;font-size:30px;line-height:1;cursor:pointer;color:#1f2a2d;padding:4px 8px;}',
      '.blog-cms-media-tools{border-bottom:1px solid #eceef2;flex-wrap:wrap;}',
      '.blog-cms-media-search{flex:1 1 280px;min-width:220px;border:1px solid #dce1e8;border-radius:6px;padding:11px 12px;font:15px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}',
      '.blog-cms-media-button{border:0;border-radius:5px;padding:11px 14px;background:#2f3b3f;color:#fff;font:700 14px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;}',
      '.blog-cms-media-button.secondary{background:#eef1f6;color:#657080;}',
      '.blog-cms-media-button:disabled{opacity:.5;cursor:not-allowed;}',
      '.blog-cms-media-body{overflow:auto;padding:18px 22px;}',
      '.blog-cms-media-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:14px;}',
      '.blog-cms-asset-card{border:1px solid #e2e6ec;background:#fff;border-radius:6px;padding:0;text-align:left;cursor:pointer;overflow:hidden;min-width:0;}',
      '.blog-cms-asset-card[data-selected="true"]{border-color:#2f6fad;box-shadow:0 0 0 2px rgba(47,111,173,.24);}',
      '.blog-cms-asset-preview{position:relative;aspect-ratio:16/10;background:#f1f3f6;display:flex;align-items:center;justify-content:center;color:#697483;font:700 13px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;overflow:hidden;}',
      '.blog-cms-asset-preview img,.blog-cms-asset-preview video{width:100%;height:100%;object-fit:cover;display:block;}',
      '.blog-cms-image-preview,.blog-cms-video-preview{position:relative;display:block;width:100%;height:100%;background:#edf1f5;}',
      '.blog-cms-image-preview[data-broken="true"] img,.blog-cms-video-preview[data-broken="true"] video{display:none;}',
      '.blog-cms-image-preview[data-broken="true"]::before,.blog-cms-video-preview[data-broken="true"]::before{content:attr(data-label);position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#647181;font:800 13px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}',
      '.blog-cms-video-preview::after{content:"";position:absolute;left:50%;top:50%;width:44px;height:44px;border-radius:999px;background:rgba(20,28,33,.72);transform:translate(-50%,-50%);box-shadow:0 8px 24px rgba(15,23,42,.18);}',
      '.blog-cms-video-preview[data-broken="true"]::after{display:none;}',
      '.blog-cms-video-play{position:absolute;left:50%;top:50%;z-index:1;width:0;height:0;border-top:10px solid transparent;border-bottom:10px solid transparent;border-left:15px solid #fff;transform:translate(-38%,-50%);pointer-events:none;}',
      '.blog-cms-video-badge{position:absolute;right:8px;bottom:8px;z-index:1;border-radius:4px;background:rgba(20,28,33,.82);color:#fff;padding:3px 6px;font:800 10px/1 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}',
      '.blog-cms-asset-meta{padding:10px 11px;display:grid;gap:5px;}',
      '.blog-cms-asset-name{font:700 13px/1.25 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#2f3b3f;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.blog-cms-asset-source{font:12px/1.3 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#6f7987;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}',
      '.blog-cms-media-empty{height:100%;min-height:320px;display:flex;align-items:center;justify-content:center;text-align:center;color:#5f6975;font:700 18px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}',
      '.blog-cms-media-error{color:#9f1d1d;font:14px/1.4 system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}',
      '@media (max-width:700px){.blog-cms-media-library{padding:12px}.blog-cms-media-dialog{width:100%;height:100%;}.blog-cms-media-header,.blog-cms-media-tools{padding:14px}.blog-cms-media-body{padding:14px}.blog-cms-media-grid{grid-template-columns:repeat(auto-fill,minmax(140px,1fr));}}',
    ].join('\n');
    document.head.appendChild(style);
  }

  function openMediaAssetsDialog(dialogOptions) {
    if (activeMediaDialogHide) activeMediaDialogHide();

    var options = dialogOptions || {};
    var handleInsert = options.handleInsert;
    var onSelect = options.onSelect;
    var state = {
      assets: [],
      error: '',
      kind: options.kind || (options.imagesOnly ? 'image' : ''),
      insertMode: !!options.insertMode,
      loading: false,
      query: '',
      selectedId: '',
      uploading: false,
      uploadProgress: 0,
    };
    var overlay;
    var fileInput;

    injectAdminMediaStyles();

    function selectedAsset() {
      return state.assets.find(function (asset) {
        return asset.id === state.selectedId;
      });
    }

    function filteredAssets() {
      var query = state.query.trim().toLowerCase();
      var assets = state.assets.filter(function (asset) {
        if (state.kind && asset.kind !== state.kind) return false;
        return media.assetMatchesQuery(asset, query);
      });

      if (query) {
        assets.sort(function (left, right) {
          return media.assetSearchRank(left, query) - media.assetSearchRank(right, query) ||
            media.getAssetDisplayName(left).localeCompare(media.getAssetDisplayName(right));
        });
      }

      return assets;
    }

    function renderPreview(asset) {
      var url = media.escapeAttr(media.getAssetPreviewUrl(asset));
      if (asset.kind === 'image' && url) {
        return '<span class="blog-cms-image-preview" data-label="' + media.escapeAttr(media.getAssetExtension(asset, 'IMAGE')) + '"><img src="' + url + '" alt="" loading="lazy" onload="this.parentNode.dataset.broken=&quot;false&quot;" onerror="this.parentNode.dataset.broken=&quot;true&quot;"></span>';
      }
      if (asset.kind === 'video' && url) {
        var extension = media.getAssetExtension(asset, 'VIDEO');
        return '<span class="blog-cms-video-preview" data-label="' + media.escapeAttr(extension) + '"><video src="' + url + '" muted playsinline preload="metadata" onerror="this.parentNode.dataset.broken=&quot;true&quot;"></video><span class="blog-cms-video-play"></span><span class="blog-cms-video-badge">' + media.escapeHtml(extension) + '</span></span>';
      }
      return media.escapeHtml((asset.kind || 'file').toUpperCase());
    }

    function emptyMessage() {
      if (state.kind === 'image') return 'No images found. Upload an image here or paste/drop one in a post.';
      if (state.kind === 'video') return 'No videos found. Upload a video here or paste/drop one in a post.';
      return 'No media assets found. Paste, drop, or upload an image/video in a post to add one.';
    }

    function renderGrid() {
      if (state.loading) {
        return '<div class="blog-cms-media-empty">Loading media assets...</div>';
      }
      if (state.error) {
        return '<div class="blog-cms-media-empty"><span class="blog-cms-media-error">' + media.escapeHtml(state.error) + '</span></div>';
      }

      var assets = filteredAssets();
      if (!assets.length) {
        return '<div class="blog-cms-media-empty">' + media.escapeHtml(emptyMessage()) + '</div>';
      }

      return '<div class="blog-cms-media-grid">' + assets.map(function (asset) {
        var displayName = media.getAssetDisplayName(asset);
        var source = asset.postTitle
          ? asset.source + ': ' + asset.postTitle
          : asset.source || asset.path || asset.url || '';
        return [
          '<button type="button" class="blog-cms-asset-card" data-asset-id="' + media.escapeAttr(asset.id) + '" data-selected="' + String(asset.id === state.selectedId) + '">',
          '<span class="blog-cms-asset-preview">' + renderPreview(asset) + '</span>',
          '<span class="blog-cms-asset-meta">',
          '<span class="blog-cms-asset-name" title="' + media.escapeAttr(displayName || asset.path || asset.url || '') + '">' + media.escapeHtml(displayName || asset.path || asset.url || 'Media asset') + '</span>',
          '<span class="blog-cms-asset-source" title="' + media.escapeAttr(source) + '">' + media.escapeHtml(source) + '</span>',
          '</span>',
          '</button>',
        ].join('');
      }).join('') + '</div>';
    }

    function uploadAccept() {
      if (state.kind === 'image') return 'image/*';
      if (state.kind === 'video') return 'video/*';
      return 'image/*,video/*';
    }

    function render() {
      if (!overlay) return;

      var selected = selectedAsset();
      var canUseSelected = !!selected;
      var canInsert = canUseSelected && (!!onSelect || (state.insertMode && !!handleInsert));
      var uploadLabel = state.uploading
        ? 'Uploading ' + state.uploadProgress + '%'
        : 'Upload';
      var selectLabel = options.selectLabel || 'Insert selected';
      var previousSearch = overlay.querySelector('.blog-cms-media-search');
      var restoreSearchFocus = previousSearch && document.activeElement === previousSearch;
      var selectionStart = restoreSearchFocus ? previousSearch.selectionStart : null;
      var selectionEnd = restoreSearchFocus ? previousSearch.selectionEnd : null;
      var selectionDirection = restoreSearchFocus ? previousSearch.selectionDirection : 'none';

      overlay.innerHTML = [
        '<div class="blog-cms-media-dialog" role="dialog" aria-modal="true" aria-label="Media assets">',
        '<div class="blog-cms-media-header">',
        '<h2>Media assets</h2>',
        '<button type="button" class="blog-cms-media-close" data-action="close" aria-label="Close">×</button>',
        '</div>',
        '<div class="blog-cms-media-tools">',
        '<input class="blog-cms-media-search" type="search" placeholder="Search by file, path, or post..." value="' + media.escapeAttr(state.query) + '">',
        '<button type="button" class="blog-cms-media-button secondary" data-action="copy" ' + (canUseSelected ? '' : 'disabled') + '>Copy URL</button>',
        '<button type="button" class="blog-cms-media-button secondary" data-action="download" ' + (canUseSelected ? '' : 'disabled') + '>Download</button>',
        '<button type="button" class="blog-cms-media-button" data-action="insert" ' + (canInsert ? '' : 'disabled') + '>' + media.escapeHtml(selectLabel) + '</button>',
        '<button type="button" class="blog-cms-media-button" data-action="upload" ' + (state.uploading ? 'disabled' : '') + '>' + media.escapeHtml(uploadLabel) + '</button>',
        '</div>',
        '<div class="blog-cms-media-body">' + renderGrid() + '</div>',
        '<input class="blog-cms-media-file" type="file" accept="' + media.escapeAttr(uploadAccept()) + '" multiple hidden>',
        '</div>',
      ].join('');

      fileInput = overlay.querySelector('.blog-cms-media-file');
      var searchInput = overlay.querySelector('.blog-cms-media-search');
      if (searchInput && restoreSearchFocus) {
        searchInput.focus();
        if (selectionStart !== null && searchInput.setSelectionRange) {
          searchInput.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
        }
      } else if (searchInput && !previousSearch) {
        searchInput.focus();
      }
    }

    async function loadAssets() {
      state.loading = true;
      state.error = '';
      render();

      try {
        var url = '/api/cms/media/assets' + (state.kind ? '?kind=' + encodeURIComponent(state.kind) : '');
        var payload = await media.cmsGetJson(url);
        state.assets = Array.isArray(payload.assets) ? payload.assets : [];
        state.selectedId = state.assets[0] ? state.assets[0].id : '';
      } catch (error) {
        state.error = error && error.message ? error.message : String(error);
      } finally {
        state.loading = false;
        render();
      }
    }

    function hide() {
      if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
      overlay = null;
      if (activeMediaDialogHide === hide) activeMediaDialogHide = null;
    }

    async function copySelected() {
      var asset = selectedAsset();
      if (!asset) return;

      var url = media.getAssetCopyUrl(asset);
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        window.prompt('Copy media URL', url);
      }
    }

    function downloadSelected() {
      var asset = selectedAsset();
      var url = asset && (media.getAssetPreviewUrl(asset) || media.getAssetPublicUrl(asset));
      if (!asset || !url) return;

      var link = document.createElement('a');
      link.href = url;
      link.download = asset.name || '';
      link.target = '_blank';
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    }

    function insertSelected() {
      var asset = selectedAsset();
      if (!asset) return;

      if (onSelect) {
        onSelect(asset);
      } else if (handleInsert) {
        handleInsert(asset.kind === 'video' && asset.key
          ? media.withBlockSpacing(media.makeMdcBlock(media.assetToWidgetValue(asset, 'video'), 'video'))
          : media.getAssetInsertUrl(asset));
      }

      hide();
    }

    async function uploadLibraryFiles(files) {
      var mediaFiles = media.fileListToArray(files).filter(function (file) {
        var kind = media.getMediaKind(file);
        return kind !== 'file' && (!state.kind || kind === state.kind);
      });
      if (!mediaFiles.length) return;

      state.uploading = true;
      state.uploadProgress = 0;
      render();

      try {
        for (var index = 0; index < mediaFiles.length; index += 1) {
          var asset = await media.uploadFileToAsset(mediaFiles[index], function (progress) {
            state.uploadProgress = progress;
            render();
          });
          state.assets.unshift(Object.assign({}, asset, {
            id: 's3:' + asset.key,
            path: asset.key,
            source: 'Uploaded this session',
          }));
          state.selectedId = 's3:' + asset.key;
        }
      } catch (error) {
        state.error = error && error.message ? error.message : String(error);
      } finally {
        state.uploading = false;
        state.uploadProgress = 0;
        render();
      }
    }

    overlay = document.createElement('div');
    overlay.className = 'blog-cms-media-library';
    document.body.appendChild(overlay);
    activeMediaDialogHide = hide;
    render();
    loadAssets();

    overlay.addEventListener('click', function (event) {
      var actionTarget = event.target.closest && event.target.closest('[data-action]');
      var assetTarget = event.target.closest && event.target.closest('[data-asset-id]');

      if (event.target === overlay || (actionTarget && actionTarget.dataset.action === 'close')) {
        hide();
        return;
      }
      if (assetTarget) {
        state.selectedId = assetTarget.dataset.assetId;
        render();
        return;
      }
      if (!actionTarget) return;

      if (actionTarget.dataset.action === 'copy') copySelected();
      if (actionTarget.dataset.action === 'download') downloadSelected();
      if (actionTarget.dataset.action === 'insert') insertSelected();
      if (actionTarget.dataset.action === 'upload') fileInput.click();
    });

    overlay.addEventListener('input', function (event) {
      if (event.target.classList.contains('blog-cms-media-search')) {
        state.query = event.target.value;
        render();
      }
    });

    overlay.addEventListener('change', function (event) {
      if (event.target.classList.contains('blog-cms-media-file')) {
        uploadLibraryFiles(event.target.files).finally(function () {
          event.target.value = '';
        });
      }
    });

    return hide;
  }

  function registerPostMediaLibrary() {
    if (!CMS.registerMediaLibrary) return;

    CMS.registerMediaLibrary({
      name: 'blog-media-assets',
      init: async function (options) {
        var handleInsert = options && options.handleInsert;
        var hideDialog = null;

        return {
          show: function (showOptions) {
            if (hideDialog) hideDialog();
            hideDialog = openMediaAssetsDialog({
              handleInsert: handleInsert,
              imagesOnly: !!(showOptions && showOptions.imagesOnly),
              insertMode: !!(showOptions && showOptions.id),
            });
          },
          hide: function () {
            if (hideDialog) hideDialog();
            hideDialog = null;
          },
          enableStandalone: function () {
            return true;
          },
        };
      },
    });
  }

  media.injectAdminMediaStyles = injectAdminMediaStyles;
  media.openMediaAssetsDialog = openMediaAssetsDialog;
  media.registerPostMediaLibrary = registerPostMediaLibrary;
})();
