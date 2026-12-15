(function () {
  var cachedConfig = null;
  var uploadTokenPrompt = null;

  function valueToJS(value) {
    if (!value) return {};
    if (typeof value.toJS === 'function') return value.toJS();
    return value;
  }

  function toDecapControlValue(currentValue, nextValue) {
    if (currentValue && typeof currentValue.merge === 'function') {
      return currentValue.merge(nextValue);
    }
    return nextValue;
  }

  function emptyDecapControlValue(currentValue) {
    if (currentValue && typeof currentValue.clear === 'function') {
      return currentValue.clear();
    }
    return null;
  }

  function fieldGet(field, key, fallback) {
    if (!field) return fallback;
    if (typeof field.get === 'function') {
      var value = field.get(key);
      return value === undefined ? fallback : value;
    }
    return field[key] === undefined ? fallback : field[key];
  }

  function getAssetUrl(asset) {
    var value = valueToJS(asset);
    if (!value.key) return '';
    var baseUrl = window.BLOG_CMS_MEDIA_BASE_URL || '';
    if (!baseUrl) return '';
    return baseUrl.replace(/\/+$/, '') + '/' + String(value.key).split('/').map(encodeURIComponent).join('/');
  }

  function getAssetProxyUrl(asset) {
    var value = valueToJS(asset);
    if (!value.key) return '';
    return '/api/cms/media/object?key=' + encodeURIComponent(value.key);
  }

  function isRenderableUrl(value) {
    return /^(?:https?:|blob:|data:)/i.test(value) || value.indexOf('/') === 0;
  }

  function getAssetPublicUrl(asset) {
    var value = valueToJS(asset);
    if (value.key) return getAssetProxyUrl(value) || value.url || value.publicUrl || getAssetUrl(value);
    return value.url || value.publicUrl || getAssetUrl(value);
  }

  function getAssetPreviewUrl(asset) {
    var value = valueToJS(asset);
    var previewUrl = value.previewUrl || getAssetPublicUrl(value);
    if (previewUrl && isRenderableUrl(previewUrl)) return previewUrl;
    if (value.path && isRenderableUrl(value.path)) return value.path;
    return '';
  }

  function getAssetCopyUrl(asset) {
    var value = valueToJS(asset);
    return getAssetPublicUrl(value) || getAssetPreviewUrl(value) || value.key || value.path || '';
  }

  function getAssetInsertUrl(asset) {
    var value = valueToJS(asset);
    return getAssetPublicUrl(value) || value.path || value.key || '';
  }

  function getMediaKind(fileOrAsset, fallback) {
    var value = fileOrAsset || {};
    var contentType = value.type || value.contentType || '';
    var name = value.name || value.filename || value.key || value.path || value.url || '';

    if (contentType.indexOf('image/') === 0) return 'image';
    if (contentType.indexOf('video/') === 0) return 'video';
    if (/\.(avif|bmp|gif|jpe?g|png|svg|tiff?|webp)$/i.test(name)) return 'image';
    if (/\.(m4v|mov|mp4|mpeg|mpg|ogg|ogv|webm)$/i.test(name)) return 'video';

    return fallback || 'file';
  }

  function basenameFromPath(value) {
    var clean = String(value || '').split(/[?#]/)[0];
    var parts = clean.split('/');
    var name = parts[parts.length - 1] || clean;

    try {
      return decodeURIComponent(name);
    } catch (_error) {
      return name;
    }
  }

  function stripManagedUploadPrefix(value) {
    return String(value || '').replace(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}-(.+)$/i, '$1');
  }

  function getAssetDisplayName(asset) {
    var value = valueToJS(asset);
    return value.name || value.filename || stripManagedUploadPrefix(basenameFromPath(value.key || value.path || value.url || ''));
  }

  function getAssetExtension(asset, fallback) {
    var name = getAssetDisplayName(asset) || basenameFromPath(valueToJS(asset).key || '');
    var match = String(name).match(/\.([a-z0-9]{1,12})$/i);
    return match ? match[1].toUpperCase() : fallback;
  }

  function assetToWidgetValue(asset, fallbackKind) {
    var value = valueToJS(asset);
    var kind = getMediaKind(value, fallbackKind);
    var displayName = getAssetDisplayName(value);
    return {
      provider: 's3',
      key: value.key || value.objectKey || '',
      url: getAssetPublicUrl(value) || value.url || '',
      previewUrl: value.previewUrl || '',
      filename: value.filename || displayName,
      name: displayName,
      contentType: value.contentType || '',
      size: value.size,
      width: value.width,
      height: value.height,
      kind: kind,
      alt: value.alt || '',
    };
  }

  function isExactFilenameQuery(query) {
    return /^[^/\\]+\.[a-z0-9]{1,12}$/i.test(query);
  }

  function getAssetSearchValues(asset) {
    var value = valueToJS(asset);
    var values = [
      getAssetDisplayName(value),
      value.filename,
      stripManagedUploadPrefix(basenameFromPath(value.key || '')),
      value.path,
      value.url,
      value.key,
      value.source,
      value.postTitle,
    ];

    return values
      .map(function (item) { return String(item || '').toLowerCase(); })
      .filter(Boolean)
      .filter(function (item, index, list) { return list.indexOf(item) === index; });
  }

  function assetMatchesQuery(asset, query) {
    if (!query) return true;

    var search = query.trim().toLowerCase();
    var values = getAssetSearchValues(asset);

    if (!isExactFilenameQuery(search)) {
      return values.some(function (value) {
        return value.indexOf(search) !== -1;
      });
    }

    return values.some(function (value) {
      var basename = stripManagedUploadPrefix(basenameFromPath(value));
      return value === search || basename === search || value.endsWith('/' + search);
    });
  }

  function assetSearchRank(asset, query) {
    if (!query) return 0;

    var search = query.trim().toLowerCase();
    var value = valueToJS(asset);
    var name = String(getAssetDisplayName(value) || '').toLowerCase();
    var keyName = stripManagedUploadPrefix(basenameFromPath(value.key || '').toLowerCase());
    var values = getAssetSearchValues(value);

    if (name === search) return 0;
    if (keyName === search) return 1;
    if (name.indexOf(search) === 0) return 2;
    if (values.some(function (item) { return item.indexOf(search) !== -1; })) return 3;
    return 4;
  }

  function escapeHtml(value) {
    return String(value || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/\n/g, ' ');
  }

  function fileListToArray(fileList) {
    return Array.prototype.slice.call(fileList || []);
  }

  function getTransferMediaFiles(dataTransfer) {
    if (!dataTransfer) return [];

    var files = fileListToArray(dataTransfer.files).filter(function (file) {
      return getMediaKind(file) !== 'file';
    });
    if (files.length) return files;

    return fileListToArray(dataTransfer.items)
      .filter(function (item) {
        return item.kind === 'file' && getMediaKind({ type: item.type }) !== 'file';
      })
      .map(function (item) {
        return item.getAsFile();
      })
      .filter(Boolean);
  }

  async function getUploadConfig() {
    if (cachedConfig) return cachedConfig;
    var response = await fetch(window.BLOG_CMS_UPLOAD_CONFIG_URL || '/api/cms/media/config');
    if (!response.ok) throw new Error('Could not load CMS media upload configuration.');
    cachedConfig = await response.json();
    if (cachedConfig.mediaBaseUrl) {
      window.BLOG_CMS_MEDIA_BASE_URL = cachedConfig.mediaBaseUrl;
    }
    return cachedConfig;
  }

  function getUploadToken() {
    return window.sessionStorage.getItem('blogCmsUploadToken') || '';
  }

  function findToken(value, depth) {
    if (!value || depth > 4) return '';

    if (typeof value === 'string') return '';
    if (typeof value !== 'object') return '';

    var direct = value.token || value.access_token || value.accessToken || value.oauthToken;
    if (typeof direct === 'string' && direct) return direct;

    for (var key in value) {
      if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
      var nested = findToken(value[key], depth + 1);
      if (nested) return nested;
    }

    return '';
  }

  function getCmsGithubToken() {
    var keys = ['decap-cms-user', 'netlify-cms-user'];

    for (var index = 0; index < keys.length; index += 1) {
      var raw = window.localStorage.getItem(keys[index]);
      if (!raw) continue;

      try {
        var token = findToken(JSON.parse(raw), 0);
        if (token) return token;
      } catch (_error) {}
    }

    return '';
  }

  function setUploadToken(token) {
    if (token) window.sessionStorage.setItem('blogCmsUploadToken', token);
  }

  function promptForUploadToken() {
    if (uploadTokenPrompt) return uploadTokenPrompt;

    uploadTokenPrompt = Promise.resolve(window.prompt('CMS upload token'))
      .then(function (token) {
        if (token) setUploadToken(token);
        return token || '';
      })
      .finally(function () {
        uploadTokenPrompt = null;
      });

    return uploadTokenPrompt;
  }

  function getCmsAuthHeaders() {
    var headers = {};
    var token = getUploadToken();
    var githubToken = getCmsGithubToken();
    if (token) headers['x-cms-upload-token'] = token;
    if (githubToken) headers.authorization = 'Bearer ' + githubToken;
    return headers;
  }

  async function cmsFetchJson(url, options, retried) {
    var requestOptions = options || {};
    var requestUploadToken = getUploadToken();
    var headers = Object.assign({}, requestOptions.headers || {}, getCmsAuthHeaders());

    var response = await fetch(url, {
      method: requestOptions.method || 'GET',
      headers: headers,
      body: requestOptions.body,
    });

    if (response.status === 401 && !retried) {
      // Another request may have already refreshed the token while this
      // request was in flight. Reuse it instead of prompting again.
      if (getUploadToken() !== requestUploadToken) {
        return cmsFetchJson(url, options, true);
      }

      var nextToken = await promptForUploadToken();
      if (nextToken) return cmsFetchJson(url, options, true);
    }

    if (!response.ok) {
      var message = response.statusText;
      try {
        var error = await response.json();
        message = error.statusMessage || error.message || message;
      } catch (_error) {}
      throw new Error(message);
    }

    return response.json();
  }

  async function cmsJson(url, body, retried) {
    return cmsFetchJson(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }, retried);
  }

  async function cmsGetJson(url, retried) {
    return cmsFetchJson(url, { method: 'GET' }, retried);
  }

  function backupFields(backup) {
    if (!backup || backup.status === 'disabled') return {};
    return {
      lfsPath: backup.lfsPath || '',
      backupStatus: backup.status || '',
      backupError: backup.error || '',
    };
  }

  function readImageDimensions(file) {
    return new Promise(function (resolve) {
      if (!file.type || file.type.indexOf('image/') !== 0) return resolve({});

      var image = new Image();
      var url = URL.createObjectURL(file);
      image.onload = function () {
        URL.revokeObjectURL(url);
        resolve({ width: image.naturalWidth, height: image.naturalHeight });
      };
      image.onerror = function () {
        URL.revokeObjectURL(url);
        resolve({});
      };
      image.src = url;
    });
  }

  function readVideoDimensions(file) {
    return new Promise(function (resolve) {
      if (!file.type || file.type.indexOf('video/') !== 0) return resolve({});

      var video = document.createElement('video');
      var url = URL.createObjectURL(file);
      video.preload = 'metadata';
      video.onloadedmetadata = function () {
        URL.revokeObjectURL(url);
        resolve({ width: video.videoWidth, height: video.videoHeight });
      };
      video.onerror = function () {
        URL.revokeObjectURL(url);
        resolve({});
      };
      video.src = url;
    });
  }

  async function uploadMultipart(file, onProgress) {
    var config = await getUploadConfig();
    if (file.size > config.maxUploadBytes) {
      throw new Error('File exceeds configured upload size limit.');
    }

    var upload = await cmsJson('/api/cms/media/multipart/create', {
      filename: file.name,
      contentType: file.type || 'application/octet-stream',
      size: file.size,
    });

    var partSize = upload.partSize || config.partSize;
    var parts = [];
    var uploadedBytes = 0;

    try {
      for (var start = 0, partNumber = 1; start < file.size; start += partSize, partNumber++) {
        var chunk = file.slice(start, Math.min(start + partSize, file.size));
        var signed = await cmsJson('/api/cms/media/multipart/sign-part', {
          key: upload.key,
          uploadId: upload.uploadId,
          partNumber: partNumber,
        });

        var partResponse = await fetch(signed.url, {
          method: 'PUT',
          body: chunk,
        });

        if (!partResponse.ok) {
          throw new Error('S3 rejected multipart part ' + partNumber + '.');
        }

        var etag = partResponse.headers.get('ETag');
        if (!etag) {
          throw new Error('S3 CORS must expose the ETag header for multipart uploads.');
        }

        uploadedBytes += chunk.size;
        parts.push({ ETag: etag, PartNumber: partNumber });
        onProgress(Math.round((uploadedBytes / file.size) * 100));
      }

      return cmsJson('/api/cms/media/multipart/complete', {
        key: upload.key,
        uploadId: upload.uploadId,
        filename: file.name,
        parts: parts,
      });
    } catch (error) {
      await cmsJson('/api/cms/media/multipart/abort', {
        key: upload.key,
        uploadId: upload.uploadId,
      }).catch(function () {});
      throw error;
    }
  }

  function makeMdcBlock(asset, kind) {
    var attrs = 'objectKey="' + escapeAttr(asset.key) + '"';
    if (asset.alt) attrs += kind === 'video'
      ? ' description="' + escapeAttr(asset.alt) + '"'
      : ' alt="' + escapeAttr(asset.alt) + '"';
    if (kind === 'image') {
      if (asset.width) attrs += ' width="' + escapeAttr(asset.width) + '"';
      if (asset.height) attrs += ' height="' + escapeAttr(asset.height) + '"';
    }
    return '::s3-' + kind + '{' + attrs + '}\n::';
  }

  function withBlockSpacing(block) {
    return '\n\n' + block + '\n\n';
  }

  async function uploadFileToAsset(file, onProgress) {
    var kind = getMediaKind(file);
    var result = await uploadMultipart(file, onProgress || function () {});
    var dimensions = kind === 'image'
      ? await readImageDimensions(file)
      : await readVideoDimensions(file);

    var publicUrl = result.publicUrl || getAssetUrl({ key: result.key });

    return Object.assign({}, dimensions, {
      provider: 's3',
      key: result.key,
      url: publicUrl,
      previewUrl: result.previewUrl || publicUrl,
      filename: file.name,
      name: file.name,
      contentType: file.type || '',
      size: file.size,
      kind: kind,
      source: 'Uploaded this session',
    }, backupFields(result.backup));
  }

  window.BlogCmsMedia = Object.assign(window.BlogCmsMedia || {}, {
    valueToJS: valueToJS,
    toDecapControlValue: toDecapControlValue,
    emptyDecapControlValue: emptyDecapControlValue,
    fieldGet: fieldGet,
    getAssetUrl: getAssetUrl,
    getAssetProxyUrl: getAssetProxyUrl,
    isRenderableUrl: isRenderableUrl,
    getAssetPublicUrl: getAssetPublicUrl,
    getAssetPreviewUrl: getAssetPreviewUrl,
    getAssetCopyUrl: getAssetCopyUrl,
    getAssetInsertUrl: getAssetInsertUrl,
    assetToWidgetValue: assetToWidgetValue,
    getMediaKind: getMediaKind,
    basenameFromPath: basenameFromPath,
    stripManagedUploadPrefix: stripManagedUploadPrefix,
    getAssetDisplayName: getAssetDisplayName,
    getAssetExtension: getAssetExtension,
    assetMatchesQuery: assetMatchesQuery,
    assetSearchRank: assetSearchRank,
    escapeHtml: escapeHtml,
    escapeAttr: escapeAttr,
    fileListToArray: fileListToArray,
    getTransferMediaFiles: getTransferMediaFiles,
    cmsJson: cmsJson,
    cmsGetJson: cmsGetJson,
    backupFields: backupFields,
    readImageDimensions: readImageDimensions,
    readVideoDimensions: readVideoDimensions,
    uploadMultipart: uploadMultipart,
    makeMdcBlock: makeMdcBlock,
    withBlockSpacing: withBlockSpacing,
    uploadFileToAsset: uploadFileToAsset,
  });
})();
