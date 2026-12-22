(function () {
  var CMS = window.CMS;
  var createClass = window.createClass;
  var h = window.h;
  var media = window.BlogCmsMedia;

  if (!CMS || !createClass || !h || !media) {
    console.error('Decap CMS globals and s3-media-core.js were not found before tweet.js loaded.');
    return;
  }

  // Keep in step with `parseTweetUrl` in lib/tweet.ts.
  var TWEET_URL = /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:twitter|x)\.com\/(?:i\/web|i|(\w{1,15}))\/status(?:es)?\/(\d{1,20})(?:[/?#].*)?$/i;
  var INVALID_MESSAGE = 'Paste a link to a post, such as https://x.com/user/status/123.';

  function parseTweetUrl(value) {
    var match = TWEET_URL.exec(String(value || '').trim());
    return match ? { id: match[2], handle: match[1] || '' } : null;
  }

  function toStoredUrl(value) {
    var tweet = parseTweetUrl(value);
    if (tweet) return 'https://x.com/' + (tweet.handle || 'i') + '/status/' + tweet.id;
    // Kept as typed, minus what would break out of the attribute, so that an
    // unfinished link is not lost.
    return String(value || '').trim().replace(/["{}\r\n]/g, '');
  }

  function tweetText(tweet) {
    return tweet.text.map(function (part) {
      return part.type === 'break' ? '\n' : part.value;
    }).join('');
  }

  var TweetControl = createClass({
    getInitialState: function () {
      return { tweet: null, message: '' };
    },

    componentDidMount: function () {
      this.lookUp(this.props.value);
    },

    componentDidUpdate: function (previousProps) {
      if (previousProps.value !== this.props.value) this.lookUp(this.props.value);
    },

    componentWillUnmount: function () {
      window.clearTimeout(this.timer);
      this.requestedId = null;
    },

    lookUp: function (value) {
      var component = this;
      var parsed = parseTweetUrl(value);
      var id = parsed ? parsed.id : '';
      if (id && id === this.requestedId) return;

      window.clearTimeout(this.timer);
      this.requestedId = id;
      if (!id) {
        this.setState({ tweet: null, message: value ? INVALID_MESSAGE : '' });
        return;
      }

      this.setState({ tweet: null, message: 'Loading post…' });
      this.timer = window.setTimeout(async function () {
        var tweet = null;
        try {
          var response = await fetch('/api/tweets/' + id);
          if (response.ok) tweet = await response.json();
        } catch (_error) {
          tweet = null;
        }
        if (component.requestedId !== id) return;
        component.setState({
          tweet: tweet,
          message: tweet ? '' : 'Could not load this post. It may be deleted or private, or X may be unreachable.',
        });
      }, 400);
    },

    handleChange: function (event) {
      this.props.onChange(event.target.value);
    },

    isValid: function () {
      return parseTweetUrl(this.props.value) ? true : { error: { message: INVALID_MESSAGE } };
    },

    render: function () {
      var tweet = this.state.tweet;

      return h('div', { className: this.props.classNameWrapper },
        h('input', {
          id: this.props.forID,
          type: 'url',
          value: this.props.value || '',
          placeholder: 'https://x.com/user/status/123',
          onChange: this.handleChange,
          style: { width: '100%' },
        }),
        this.state.message
          ? h('div', { style: { marginTop: '8px', fontSize: '12px', color: '#555' } }, this.state.message)
          : null,
        tweet
          ? h('div', { style: { marginTop: '12px', padding: '12px', border: '1px solid #ddd', borderRadius: '8px' } },
              h('strong', {}, tweet.authorName),
              ' @' + tweet.authorHandle,
              h('div', {
                dir: tweet.dir,
                style: { marginTop: '6px', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
              }, tweetText(tweet)))
          : null
      );
    },
  });

  CMS.registerWidget('tweet-url', TweetControl);

  CMS.registerEditorComponent({
    id: 'tweet',
    label: 'Tweet',
    fields: [
      { name: 'url', label: 'Post URL', widget: 'tweet-url' },
    ],
    pattern: /^::tweet\{url="([^"]*)"\}\r?\n::$/,
    fromBlock: function (match) {
      return { url: match[1] };
    },
    toBlock: function (data) {
      return '::tweet{url="' + toStoredUrl(media.valueToJS(data).url) + '"}\n::';
    },
    toPreview: function (data) {
      var url = toStoredUrl(media.valueToJS(data).url);
      var tweet = parseTweetUrl(url);
      var label = tweet
        ? 'Post on X' + (tweet.handle ? ' by @' + tweet.handle : '')
        : 'Post on X (no valid link yet)';
      return '<blockquote style="margin:1em 0;padding:12px 16px;border:1px solid #ddd;border-radius:8px;">'
        + '<strong>' + media.escapeHtml(label) + '</strong><br>'
        + (tweet
          ? '<a href="' + media.escapeAttr(url) + '" target="_blank" rel="noopener noreferrer">' + media.escapeHtml(url) + '</a>'
          : media.escapeHtml(url))
        + '</blockquote>';
    },
  });
})();
