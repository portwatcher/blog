<template>
  <div
    v-if="article"
    class="post"
    :lang="languageBase(activeLang)"
  >
    <header class="article-header">
      <h1
        ref="articleTitle"
        class="title"
        tabindex="-1"
      >
        <span
          ref="articleTitleText"
          class="article-title-text"
          :class="{ 'article-title-text--transition-owned': titleOwnedByTransition }"
        >
          {{ article.title }}
        </span>
      </h1>

      <nav
        v-if="languageTabs.length > 1"
        class="language-tabs"
        aria-label="Article language"
        role="tablist"
      >
        <NuxtLink
          v-for="tab in languageTabs"
          :key="tab.lang"
          class="language-tab"
          :to="tab.to"
          replace
          :class="{ active: tab.active }"
          :aria-selected="tab.active"
          role="tab"
        >
          {{ tab.label }}
        </NuxtLink>
      </nav>
    </header>

    <ContentRenderer
      v-if="article.status === 'public' || article.authenticated"
      class="markdown"
      :value="article"
    />
    <div
      v-else
      class="password-form"
    >
      <input
        v-model="password"
        type="text"
        placeholder="input password"
      >
      <button @click="unlock">unlock</button>
    </div>

    <div class="date">
      @{{ article.date }}
    </div>

    <Comment
      :key="commentDiscussionTerm"
      :discussion-term="commentDiscussionTerm"
    ></Comment>
  </div>
  <NotFound v-else></NotFound>
</template>

<script setup lang="ts">
import '~/assets/css/article-markdown.css'

// Key by decoded article title and language query so in-page hash jumps
// and percent-encoding differences from browser popstate never remount the page.
definePageMeta({
  key: (route) => {
    const title = Array.isArray(route.params.title)
      ? route.params.title[0] || ''
      : String(route.params.title || '')
    const lang = Array.isArray(route.query.lang)
      ? route.query.lang[0] || ''
      : String(route.query.lang || '')

    return `${title}::${lang}`
  },
})

const route = useRoute()
const config = useRuntimeConfig()
const archiveTransition = useArchiveTransition()
const password = ref<string | null>(null)
const article = ref<Article | null>(null)
const articleTitle = ref<HTMLElement | null>(null)
const articleTitleText = ref<HTMLElement | null>(null)
const titleOwnedByTransition = ref(false)
const languageLabels: Record<string, string> = {
  zh: '中文',
  en: 'English',
  ja: '日本語',
}

const getRouteTitle = (value: unknown) =>
  String(Array.isArray(value) ? value[0] || '' : value || '')
const archivePath = '/archive'
const isArchiveHistoryPath = (value: unknown) => {
  if (!value || !import.meta.client) return false

  try {
    return new URL(String(value), window.location.origin).pathname === archivePath
  } catch {
    return false
  }
}
let openedFromArchive = Boolean(
  archiveTransition.state.value.record?.routeTitle === getRouteTitle(route.params.title),
)

const ensureArchiveReturnEntry = () => {
  if (!import.meta.client || !openedFromArchive) return

  const currentState = window.history.state || {}
  if (isArchiveHistoryPath(currentState.back)) return

  const currentPath = route.fullPath
  const currentPosition = Number.isFinite(Number(currentState.position))
    ? Number(currentState.position)
    : Math.max(0, window.history.length - 1)
  const archiveState: Record<string, unknown> = {
    ...currentState,
    back: currentState.back ?? null,
    current: archivePath,
    forward: currentPath,
    replaced: true,
    position: currentPosition,
    scroll: currentState.scroll ?? null,
  }
  delete archiveState.archiveOrigin

  window.history.replaceState(archiveState, '', archivePath)
  window.history.pushState({
    ...currentState,
    back: archivePath,
    current: currentPath,
    forward: null,
    replaced: false,
    position: currentPosition + 1,
    scroll: null,
    archiveOrigin: archivePath,
  }, '', currentPath)
}

titleOwnedByTransition.value = Boolean(
  archiveTransition.state.value.record?.routeTitle === getRouteTitle(route.params.title)
  && ['opening', 'covered'].includes(archiveTransition.state.value.phase),
)

const configuredTranslationLanguages = computed(() =>
  String(config.public.translationLanguages || 'zh,en,ja')
    .split(',')
    .map((lang) => lang.trim())
    .filter(Boolean),
)

const currentLang = computed(() =>
  Array.isArray(route.query.lang)
    ? String(route.query.lang[0] || '')
    : String(route.query.lang || ''),
)
const sourceLang = computed(() => String(article.value?.sourceLang || config.public.originalLanguage || 'zh'))
const availableTranslations = computed(() => article.value?.availableTranslations ?? [])
const commentDiscussionTerm = computed(() =>
  String(article.value?.originalTitle || route.params.title || article.value?.title || '').trim(),
)

const getArticleQuery = () => ({
  title: route.params.title,
  lang: currentLang.value || undefined,
  password: password.value || undefined,
})

const normalizeLanguage = (lang: string) => String(lang || '').trim().toLowerCase()
const languageBase = (lang: string) => normalizeLanguage(lang).split('-')[0]
const languagesAlign = (left: string, right: string) => {
  const normalizedLeft = normalizeLanguage(left)
  const normalizedRight = normalizeLanguage(right)

  return normalizedLeft === normalizedRight || languageBase(normalizedLeft) === languageBase(normalizedRight)
}

const getLanguageLabel = (lang: string) => {
  const label = languageLabels[lang] || languageLabels[languageBase(lang)] || lang.toUpperCase()

  return languagesAlign(lang, sourceLang.value) ? `${label}(original)` : label
}

const availableLanguageCodes = computed(() => {
  const codes = [sourceLang.value]

  for (const lang of configuredTranslationLanguages.value) {
    if (languagesAlign(lang, sourceLang.value)) continue
    if (!availableTranslations.value.some((translationLang) => languagesAlign(translationLang, lang))) continue
    if (codes.some((code) => languagesAlign(code, lang))) continue

    codes.push(lang)
  }

  return codes
})

const activeLang = computed(() => {
  const routeLang = currentLang.value
  if (routeLang && availableLanguageCodes.value.some((lang) => languagesAlign(lang, routeLang))) {
    return availableLanguageCodes.value.find((lang) => languagesAlign(lang, routeLang)) || sourceLang.value
  }

  const articleLang = article.value?.lang
  if (articleLang && availableLanguageCodes.value.some((lang) => languagesAlign(lang, articleLang))) {
    return availableLanguageCodes.value.find((lang) => languagesAlign(lang, articleLang)) || sourceLang.value
  }

  return sourceLang.value
})

const languageRoute = (lang: string) => {
  const query = { ...route.query }

  if (languagesAlign(lang, sourceLang.value)) {
    delete query.lang
  } else {
    query.lang = lang
  }

  const title = getRouteTitle(route.params.title)
  if (title) {
    return {
      name: 'articles-title',
      params: { title },
      query,
    }
  }

  return {
    path: route.path,
    query,
  }
}

const applyMarkdownEmbedLayout = async () => {
  if (!import.meta.client) {
    return
  }

  await nextTick()

  document.querySelectorAll<HTMLIFrameElement>('.markdown iframe').forEach((iframe) => {
    const width = Number.parseFloat(iframe.getAttribute('width') || '')
    const height = Number.parseFloat(iframe.getAttribute('height') || '')

    if (Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0) {
      iframe.style.setProperty('--markdown-embed-ratio', `${width} / ${height}`)
    }
  })
}

const loadArticle = async () => {
  const articles = await $fetch<Article[]>('/api/articles', {
    method: 'GET',
    query: getArticleQuery(),
  })

  article.value = articles[0] as Article | null
}

const articleRequestKey = `article:${String(route.params.title)}:${currentLang.value || 'original'}`
const { data: initialArticle } = await useAsyncData<Article | null>(articleRequestKey, async () => {
  if (import.meta.client) {
    const primed = await takePrimedArchiveArticle(
      String(route.params.title),
      currentLang.value || undefined,
    )
    if (primed) return primed
  }

  const articles = await $fetch<Article[]>('/api/articles', {
    method: 'GET',
    query: getArticleQuery(),
  })
  return articles[0] || null
})
watch(initialArticle, (value) => {
  article.value = value ?? null
}, { immediate: true })

const languageTabs = computed(() =>
  availableLanguageCodes.value.map((lang) => ({
    lang,
    label: getLanguageLabel(lang),
    active: languagesAlign(activeLang.value, lang),
    to: languageRoute(lang),
  })),
)

onMounted(async () => {
  const historyState = window.history.state || {}
  openedFromArchive = openedFromArchive || Boolean(
    historyState.archiveOrigin === archivePath
    || isArchiveHistoryPath(historyState.back),
  )
  ensureArchiveReturnEntry()
  void applyMarkdownEmbedLayout()
  await nextTick()
  const routeTitle = getRouteTitle(route.params.title)
  if (document.fonts?.status !== 'loaded') {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => window.setTimeout(resolve, 160)),
    ])
  }
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
  const titleRect = articleTitleText.value?.getBoundingClientRect()
    || articleTitle.value?.getBoundingClientRect()
    || new DOMRect()
  const revealed = await archiveTransition.revealArticle(
    routeTitle,
    titleRect,
    article.value?.title || '',
    () => {
      titleOwnedByTransition.value = false
    },
  )
  if (
    revealed
    && getRouteTitle(route.params.title) === routeTitle
    && archiveTransition.state.value.phase === 'article'
  ) {
    articleTitle.value?.focus({ preventScroll: true })
  }
})

onBeforeRouteLeave((to) => {
  const routeTitle = getRouteTitle(route.params.title)
  if (to.path === archivePath) {
    const titleRect = articleTitleText.value?.getBoundingClientRect()
      || articleTitle.value?.getBoundingClientRect()
      || new DOMRect()
    void archiveTransition.coverArticleForReturn(
      routeTitle,
      titleRect,
      article.value?.title || '',
      () => {
        titleOwnedByTransition.value = true
      },
    ).catch(async (error) => {
      console.error('[archive] return transition failed', error)
      titleOwnedByTransition.value = false
      await archiveTransition.cancel()
    })
    return
  }

  const destinationTitle = getRouteTitle(to.params.title)
  if (!destinationTitle || destinationTitle !== routeTitle) {
    void archiveTransition.cancel()
  }
})

onBeforeRouteUpdate(async (to) => {
  if (getRouteTitle(to.params.title) !== getRouteTitle(route.params.title)) {
    await archiveTransition.cancel()
  }
})

useSeoMeta({
  title: () => article.value?.title,
  description: () => article.value?.description,
  ogDescription: () => article.value?.description,
  ogUrl: () => `${config.public.host}/articles/${route.params.title}`,
  ogTitle: () => article.value?.title,
  twitterCard: 'summary',
})

const unlock = async function () {
  await loadArticle()
}
</script>

<style scoped>
.article-header {
  text-align: center;
  border-bottom: 1px solid var(--color-border);
  margin: 0 0 2.5rem;
  padding-top: 1.25rem;
}

.language-tabs {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 0.25rem;
  margin: 0 0 -1px;
  padding: 0 0.25rem;
  font-size: 0.9rem;
  line-height: 1;
}

.language-tab {
  display: inline-flex;
  align-items: center;
  min-height: 2.75rem;
  padding: 0 0.95rem;
  border-bottom: 2px solid transparent;
  color: var(--color-muted);
  text-decoration: none;
}

.language-tab:hover,
.language-tab.active {
  color: var(--color-heading);
}

.language-tab.active {
  border-bottom-color: var(--color-heading);
}

.date {
  color: var(--color-muted);
  font-size: 0.875rem;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  border-top: 1px solid var(--color-border);
  border-bottom: 1px solid var(--color-border);
  padding: 1rem 0;
  margin: 3rem 0;
}

@media (max-width: 640px) {
  .article-header {
    text-align: left;
  }

  .language-tabs {
    justify-content: flex-start;
    padding-left: 0;
  }
}
</style>
