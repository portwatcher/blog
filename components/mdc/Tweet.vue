<template>
  <div
    v-if="reference"
    ref="root"
    class="tweet"
  >
    <figure
      v-if="!embedded"
      class="tweet-card"
    >
      <template v-if="tweet">
        <figcaption class="tweet-author">
          <span class="tweet-name">{{ tweet.authorName }}</span>
          <span
            v-if="tweet.authorHandle"
            class="tweet-handle"
          >@{{ tweet.authorHandle }}</span>
        </figcaption>
        <div
          class="tweet-text"
          :lang="tweet.lang || undefined"
          :dir="tweet.dir"
        >
          <template
            v-for="(part, index) in tweet.text"
            :key="index"
          >
            <br v-if="part.type === 'break'">
            <a
              v-else-if="part.type === 'link'"
              :href="part.href"
              target="_blank"
              rel="noopener noreferrer nofollow"
            >{{ part.value }}</a>
            <template v-else>{{ part.value }}</template>
          </template>
        </div>
      </template>
      <div class="tweet-meta">
        <time
          v-if="tweet?.date"
          :datetime="tweet.date"
        >{{ formattedDate }}</time>
        <a
          :href="tweet?.url || getTweetUrl(reference)"
          target="_blank"
          rel="noopener noreferrer"
        >{{ $t('tweet.view') }}</a>
      </div>
    </figure>
    <div
      ref="embedTarget"
      class="tweet-embed"
      :class="{ 'tweet-embed--ready': embedded }"
      :inert="!embedded"
    ></div>
  </div>
  <code
    v-else-if="url"
    class="tweet-invalid"
  >{{ url }}</code>
</template>

<script setup lang="ts">
import { getTweetUrl, parseTweetUrl, type TweetSummary } from '~/lib/tweet'

const props = withDefaults(defineProps<{
  url?: string
}>(), {
  url: '',
})

const { locale } = useI18n()
const root = ref<HTMLElement | null>(null)
const embedTarget = ref<HTMLElement | null>(null)
const embedded = ref(false)
const reference = computed(() => parseTweetUrl(props.url))
const tweetId = reference.value?.id ?? ''

// The card is rendered from our own server, so the quote stays readable where X
// is blocked or slow. The official embed takes its place once it has loaded.
const { data: tweet } = useFetch<TweetSummary>(`/api/tweets/${tweetId}`, {
  key: `tweet:${tweetId}`,
  immediate: Boolean(tweetId),
})

const formattedDate = computed(() => {
  if (!tweet.value?.date) {
    return ''
  }
  return new Intl.DateTimeFormat(locale.value, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(tweet.value.date))
})

let observer: IntersectionObserver | undefined

const embedTweet = async () => {
  try {
    const widgets = await loadTwitterWidgets()
    if (!embedTarget.value) {
      return
    }
    const element = await widgets.createTweet(tweetId, embedTarget.value, {
      align: 'center',
      dnt: true,
      lang: locale.value === 'zh' ? 'zh-cn' : locale.value,
    })
    embedded.value = Boolean(element)
  } catch (_error) {
    // The card already shows the post.
  }
}

onMounted(() => {
  if (!root.value) {
    return
  }
  observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) {
      return
    }
    observer?.disconnect()
    void embedTweet()
  }, { rootMargin: '600px 0px' })
  observer.observe(root.value)
})

onBeforeUnmount(() => {
  observer?.disconnect()
})
</script>

<style scoped>
.tweet {
  position: relative;
  margin: 2rem 0;
}

.tweet-card {
  box-sizing: border-box;
  max-width: 550px;
  margin: 0 auto;
  padding: 1.1rem 1.25rem;
  border: 1px solid var(--color-border);
  border-radius: 0.75rem;
  font-size: 1rem;
  line-height: 1.65;
}

.tweet-author {
  display: flex;
  flex-wrap: wrap;
  gap: 0 0.5rem;
  margin-bottom: 0.5rem;
}

.tweet-name {
  color: var(--color-heading);
  font-weight: 650;
}

.tweet-handle,
.tweet-meta {
  color: var(--color-muted);
}

.tweet-text {
  overflow-wrap: anywhere;
}

.tweet-text a {
  color: var(--color-link);
}

.tweet-meta {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 0.25rem 1rem;
  font-size: 0.875rem;
}

.tweet-text + .tweet-meta,
.tweet-author ~ .tweet-meta {
  margin-top: 0.75rem;
}

.tweet-meta a {
  text-decoration: underline;
  text-underline-offset: 0.18em;
}

/* Transparent rather than hidden while loading: the embed needs a real width to
   measure itself, and browsers suspend frames that are not visible. */
.tweet-embed {
  position: absolute;
  inset: 0 0 auto;
  opacity: 0;
  pointer-events: none;
}

.tweet-embed--ready {
  position: static;
  opacity: 1;
  pointer-events: auto;
}

.tweet-embed :deep(.twitter-tweet) {
  margin: 0 auto !important;
}

.tweet-embed :deep(iframe) {
  aspect-ratio: auto;
  margin: 0;
}

.tweet-invalid {
  display: block;
  margin: 1rem 0;
  overflow-wrap: anywhere;
}
</style>
