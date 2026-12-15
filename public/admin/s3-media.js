(function () {
  var CMS = window.CMS;
  var createClass = window.createClass;
  var h = window.h;
  var media = window.BlogCmsMedia;

  if (!CMS || !createClass || !h || !media) {
    console.error('Decap CMS globals and s3-media submodules were not found before s3-media.js loaded.');
    return;
  }

  function makeMediaControl(kind) {
    return createClass({
      getInitialState: function () {
        return {
          error: '',
          progress: 0,
          uploading: false,
        };
      },

      componentDidMount: function () {
        var component = this;
        var shouldOpenPicker = media.fieldGet(this.props.field, 'openPickerOnMount', false)
          || (this.props.isEditorComponent && this.props.isNewEditorComponent);
        if (kind !== 'video' || !shouldOpenPicker) return;
        if (media.valueToJS(this.props.value).key) return;

        window.setTimeout(function () {
          if (!media.valueToJS(component.props.value).key) component.handleChooseExisting();
        }, 0);
      },

      handleUpload: async function (event) {
        var file = event.target.files && event.target.files[0];
        if (!file) return;

        this.setState({ error: '', progress: 0, uploading: true });

        try {
          var result = await media.uploadMultipart(file, (progress) => {
            this.setState({ progress: progress });
          });
          var existing = media.valueToJS(this.props.value);
          var dimensions = kind === 'image'
            ? await media.readImageDimensions(file)
            : await media.readVideoDimensions(file);

          this.props.onChange(media.toDecapControlValue(this.props.value, Object.assign({}, existing, dimensions, {
            provider: 's3',
            key: result.key,
            url: result.publicUrl || media.getAssetUrl({ key: result.key }),
            previewUrl: result.previewUrl || result.publicUrl || media.getAssetUrl({ key: result.key }),
            filename: file.name,
            name: file.name,
            contentType: file.type || '',
            size: file.size,
            kind: kind,
          }, media.backupFields(result.backup))));
          this.setState({
            progress: 100,
            uploading: false,
            error: result.backup && result.backup.status === 'failed'
              ? 'Uploaded to S3, but Git LFS backup failed: ' + (result.backup.error || 'unknown error')
              : '',
          });
        } catch (error) {
          this.setState({
            error: error && error.message ? error.message : String(error),
            uploading: false,
          });
        } finally {
          event.target.value = '';
        }
      },

      handleAltChange: function (event) {
        var existing = media.valueToJS(this.props.value);
        this.props.onChange(media.toDecapControlValue(this.props.value, Object.assign({}, existing, { alt: event.target.value })));
      },

      handleClear: function () {
        this.props.onChange(media.emptyDecapControlValue(this.props.value));
      },

      handleChooseExisting: function () {
        var component = this;

        media.openMediaAssetsDialog({
          kind: kind,
          selectLabel: kind === 'image' ? 'Use image' : 'Use video',
          onSelect: function (asset) {
            if (!asset.key) {
              component.setState({ error: 'Selected asset is not an S3 object.' });
              return;
            }

            var existing = media.valueToJS(component.props.value);
            var nextAsset = media.assetToWidgetValue(asset, kind);

            component.props.onChange(media.toDecapControlValue(
              component.props.value,
              Object.assign({}, existing, nextAsset, {
                alt: existing.alt || nextAsset.alt || '',
              })
            ));
            component.setState({ error: '' });
          },
        });
      },

      handleRetryBackup: async function () {
        var asset = media.valueToJS(this.props.value);
        if (!asset.key) return;

        this.setState({ error: '', progress: 0, uploading: true });

        try {
          var backup = await media.cmsJson('/api/cms/media/backup', {
            key: asset.key,
            filename: asset.filename || '',
          });

          this.props.onChange(media.toDecapControlValue(this.props.value, Object.assign({}, asset, media.backupFields(backup))));
          this.setState({
            progress: backup.status === 'failed' ? 0 : 100,
            uploading: false,
            error: backup.status === 'failed'
              ? 'Git LFS backup failed: ' + (backup.error || 'unknown error')
              : '',
          });
        } catch (error) {
          this.setState({
            error: error && error.message ? error.message : String(error),
            uploading: false,
          });
        }
      },

      isValid: function () {
        var value = media.valueToJS(this.props.value);
        var required = media.fieldGet(this.props.field, 'required', true);
        if (required && !value.key) {
          return { error: { message: 'Upload a file.' } };
        }
        return true;
      },

      renderPreview: function (asset) {
        var url = media.getAssetPreviewUrl(asset);
        if (!url) return null;

        if (kind === 'image') {
          return h('img', {
            src: url,
            alt: asset.alt || '',
            style: {
              display: 'block',
              maxWidth: '100%',
              maxHeight: '220px',
              marginTop: '12px',
              border: '1px solid #ddd',
            },
          });
        }

        return h('video', {
          src: url,
          controls: true,
          style: {
            display: 'block',
            maxWidth: '100%',
            maxHeight: '260px',
            marginTop: '12px',
            border: '1px solid #ddd',
          },
        });
      },

      render: function () {
        var asset = media.valueToJS(this.props.value);
        var accept = media.fieldGet(this.props.field, 'accept', kind === 'image' ? 'image/*' : 'video/*');
        var label = asset.key ? asset.key : 'No S3 object selected';
        var backupLabel = asset.lfsPath
          ? (asset.backupStatus === 'failed' ? 'Git LFS backup failed: ' : 'Git LFS backup: ') + asset.lfsPath
          : '';

        return h('div', { className: this.props.classNameWrapper },
          h('input', {
            id: this.props.forID,
            type: 'file',
            accept: accept,
            disabled: this.state.uploading,
            onChange: this.handleUpload,
          }),
          h('button', {
            type: 'button',
            disabled: this.state.uploading,
            onClick: this.handleChooseExisting,
            style: { marginLeft: '8px' },
          }, kind === 'image' ? 'Choose existing image' : 'Choose existing video'),
          h('div', { style: { marginTop: '8px', fontSize: '12px', color: '#555', wordBreak: 'break-all' } }, label),
          backupLabel
            ? h('div', {
                style: {
                  marginTop: '4px',
                  fontSize: '12px',
                  color: asset.backupStatus === 'failed' ? '#b00020' : '#555',
                  wordBreak: 'break-all',
                },
              }, backupLabel)
            : null,
          this.state.uploading
            ? h('progress', { value: this.state.progress, max: 100, style: { width: '100%', marginTop: '8px' } })
            : null,
          asset.key
            ? h('input', {
                type: 'text',
                value: asset.alt || '',
                placeholder: kind === 'image' ? 'Alt text' : 'Description',
                onChange: this.handleAltChange,
                style: { width: '100%', marginTop: '8px' },
              })
            : null,
          this.renderPreview(asset),
          asset.key
            ? h('button', { type: 'button', onClick: this.handleClear, style: { marginTop: '8px' } }, 'Clear')
            : null,
          asset.key && asset.backupStatus === 'failed'
            ? h('button', {
                type: 'button',
                disabled: this.state.uploading,
                onClick: this.handleRetryBackup,
                style: { marginTop: '8px', marginLeft: '8px' },
              }, 'Retry Git LFS backup')
            : null,
          this.state.error
            ? h('div', { style: { marginTop: '8px', color: '#b00020' } }, this.state.error)
            : null
        );
      },
    });
  }

  var MediaPreview = createClass({
    render: function () {
      var asset = media.valueToJS(this.props.value);
      var url = media.getAssetPreviewUrl(asset);
      if (!url) return h('span', {}, asset.key || '');
      if (media.getMediaKind(asset) === 'video') {
        return h('video', { src: url, controls: true, style: { maxWidth: '100%' } });
      }
      return h('img', { src: url, alt: asset.alt || '', style: { maxWidth: '100%' } });
    },
  });

  CMS.registerWidget('s3-image', makeMediaControl('image'), MediaPreview);
  CMS.registerWidget('s3-video', makeMediaControl('video'), MediaPreview);
  media.registerPostMediaLibrary();
  media.injectAdminMediaStyles();
  media.registerRawMarkdownUploadHandlers();
  media.registerVisualEditorSafetyHandlers();
  media.registerRecoveryRaceGuard();

  CMS.registerEditorComponent({
    id: 's3-image',
    label: 'Media Image',
    fields: [
      { name: 'asset', label: 'Image', widget: 's3-image' },
    ],
    pattern: /^::s3-image\{objectKey="([^"]+)"(?: alt="([^"]*)")?(?: width="([^"]*)")?(?: height="([^"]*)")?\}\r?\n::$/,
    fromBlock: function (match) {
      return {
        asset: {
          provider: 's3',
          key: match[1],
          alt: match[2] || '',
          width: match[3] ? Number(match[3]) : undefined,
          height: match[4] ? Number(match[4]) : undefined,
        },
      };
    },
    toBlock: function (data) {
      var asset = media.valueToJS(data.asset);
      if (!asset.key) return '';
      var attrs = 'objectKey="' + media.escapeAttr(asset.key) + '"';
      if (asset.alt) attrs += ' alt="' + media.escapeAttr(asset.alt) + '"';
      if (asset.width) attrs += ' width="' + media.escapeAttr(asset.width) + '"';
      if (asset.height) attrs += ' height="' + media.escapeAttr(asset.height) + '"';
      return '::s3-image{' + attrs + '}\n::';
    },
    toPreview: function (data) {
      var asset = media.valueToJS(data.asset);
      var url = media.getAssetPreviewUrl(asset);
      return url
        ? '<img src="' + media.escapeAttr(url) + '" alt="' + media.escapeAttr(asset.alt || '') + '" style="max-width:100%;">'
        : '<code>' + media.escapeHtml(asset.key || '') + '</code>';
    },
  });

  CMS.registerEditorComponent({
    id: 's3-video',
    label: 'Video',
    fields: [
      { name: 'asset', label: 'Video', widget: 's3-video', openPickerOnMount: true },
      { name: 'posterKey', label: 'Poster object key', widget: 'string', required: false },
    ],
    pattern: /^::s3-video\{objectKey="([^"]+)"(?: posterKey="([^"]*)")?(?: description="([^"]*)")?\}\r?\n::$/,
    fromBlock: function (match) {
      return {
        asset: {
          provider: 's3',
          key: match[1],
          alt: match[3] || '',
          kind: 'video',
          posterKey: match[2] || '',
        },
        posterKey: match[2] || '',
      };
    },
    toBlock: function (data) {
      var dataValue = media.valueToJS(data);
      var asset = media.valueToJS(dataValue.asset || dataValue);
      if (!asset.key) return '';
      var attrs = 'objectKey="' + media.escapeAttr(asset.key) + '"';
      if (dataValue.posterKey || asset.posterKey) attrs += ' posterKey="' + media.escapeAttr(dataValue.posterKey || asset.posterKey) + '"';
      if (asset.alt) attrs += ' description="' + media.escapeAttr(asset.alt) + '"';
      return '::s3-video{' + attrs + '}\n::';
    },
    toPreview: function (data) {
      var dataValue = media.valueToJS(data);
      var asset = media.valueToJS(dataValue.asset || dataValue);
      var url = media.getAssetPreviewUrl(asset);
      return url
        ? '<video src="' + media.escapeAttr(url) + '" controls style="max-width:100%;"></video>'
        : '<code>' + media.escapeHtml(asset.key || '') + '</code>';
    },
  });
})();
