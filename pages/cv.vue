<template>
  <section
    class="career"
    :class="{ 'career--open': activeEntry }"
    :lang="languageBase(data?.lang || locale)"
  >
    <header class="career-intro">
      <h1>{{ heading }}</h1>
      <LanguageTabs
        class="career-languages"
        :tabs="languageTabs"
        :label="text('language')"
      />
      <CareerBody
        v-if="data?.profile.children.length"
        class="career-profile"
        :body="data.profile"
      />
    </header>

    <div
      v-if="entries.length"
      class="career-chart"
    >
      <div class="career-legend">
        <template v-if="hasBothKinds">
          <span class="legend-item"><i class="legend-mark"></i>{{ text('work') }}</span>
          <span class="legend-item"><i class="legend-mark legend-mark--education"></i>{{ text('education') }}</span>
        </template>
        <span class="career-tap-hint">{{ text('tapHint') }}</span>
      </div>

      <CareerTimeline
        :entries="entries"
        :today="data?.today ?? ''"
        :active-id="activeEntry?.id ?? ''"
        :pinned-id="pinnedId"
        :panel-id="panelId"
        @preview="preview"
        @leave="release"
        @toggle="toggle"
      />

      <aside
        :id="panelId"
        ref="panel"
        class="career-panel"
        :style="{ '--panel-top': `${panelTop}px` }"
        :aria-label="text('details')"
        @pointerenter="hold"
        @pointerleave="release"
        @focusin="hold"
      >
        <Transition name="career-panel">
          <div
            v-if="activeEntry"
            ref="sheet"
            class="career-sheet"
            tabindex="-1"
          >
            <CareerDetail
              :key="activeEntry.id"
              :entry="activeEntry"
              :pinned="activeEntry.id === pinnedId"
              @close="dismiss"
            />
          </div>
          <p
            v-else
            class="career-hover-hint"
          >
            {{ text('hoverHint') }}
          </p>
        </Transition>
      </aside>
    </div>

    <p
      v-else
      class="career-empty"
    >
      {{ text('empty') }}
    </p>
  </section>
</template>

<script setup lang="ts">
import '~/assets/css/career.css'
import type { CareerResponse } from '~/lib/career'
import { getLanguageLabel, languageBase } from '~/lib/content-language'

const panelId = 'career-details'

const config = useRuntimeConfig()
const route = useRoute()
const { locale: uiLocale } = useI18n()
// Without a language in the address the page follows the interface language.
const requestedLang = computed(() => String([route.query.lang].flat()[0] || uiLocale.value))
const { data } = await useAsyncData(
  'career',
  () => $fetch<CareerResponse>('/api/career', { query: { lang: requestedLang.value } }),
  { watch: [requestedLang] },
)
const { locale, text } = provideCareerText(() => data.value?.lang ?? '')

const languageTabs = computed(() => {
  const { lang: activeLang = '', languages = [] } = data.value ?? {}
  const [originalLang = ''] = languages
  return languages.map((lang) => ({
    lang,
    label: getLanguageLabel(lang, originalLang),
    active: lang === activeLang,
    to: { path: route.path, query: { ...route.query, lang } },
  }))
})

const entries = computed(() => data.value?.entries ?? [])
const heading = computed(() => data.value?.heading || text('title'))
const hasBothKinds = computed(() => new Set(entries.value.map(({ kind }) => kind)).size > 1)

const { activeEntry, pinnedId, preview, hold, release, toggle, dismiss } = useCareerSelection(entries)

const sheet = ref<HTMLElement | null>(null)
watch(() => activeEntry.value?.id, () => {
  sheet.value?.scrollTo(0, 0)
})

// Until the page is scrolled the panel starts well below the top of the window,
// so its height follows its position to keep its last lines on screen.
const panel = ref<HTMLElement | null>(null)
const panelTop = ref(0)
const measurePanel = () => {
  panelTop.value = Math.max(0, Math.round(panel.value?.getBoundingClientRect().top ?? 0))
}
watch(activeEntry, measurePanel, { flush: 'post' })
onMounted(() => {
  measurePanel()
  window.addEventListener('scroll', measurePanel, { passive: true })
  window.addEventListener('resize', measurePanel)
})
onBeforeUnmount(() => {
  window.removeEventListener('scroll', measurePanel)
  window.removeEventListener('resize', measurePanel)
})

useSeoMeta({
  title: () => `${heading.value} - ${config.public.title}`,
  // Only for people who were given the address.
  robots: 'noindex, nofollow',
})
</script>

<style scoped>
.career {
  padding: 2rem 0;
}

.career-intro {
  max-width: 44rem;
  margin-bottom: 3.5rem;
}

.career-intro h1 {
  margin: 0;
  color: var(--color-heading);
  font-size: 1.6rem;
  font-weight: normal;
}

.career-languages {
  justify-content: flex-start;
  gap: 0 1.5rem;
  padding: 0;
  margin: 0.5rem 0 0;
}

/* Lines the marks up with the heading and the text below. */
.career-languages :deep(.language-tab) {
  padding: 0;
}

.career-profile.post {
  margin: 1.25rem 0 0;
  font-size: 1.0625rem;
  line-height: 1.85;
}

.career-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.25rem;
  margin-bottom: 1rem;
  color: var(--color-muted);
  font-size: 0.75rem;
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 0.4rem;
}

.legend-mark {
  width: 0.7rem;
  height: 0.7rem;
  border-radius: 0.1rem;
  background: color-mix(in oklch, var(--color-heading) 17%, var(--color-surface));
}

.legend-mark--education {
  box-shadow: inset 0 0 0 1px color-mix(in oklch, var(--color-heading) 40%, var(--color-surface));
  background: none;
}

.career-hover-hint,
.career-empty {
  margin: 0;
  color: var(--color-muted);
  font-size: 0.875rem;
  line-height: 1.7;
}

@media (min-width: 60rem) {
  .career-chart {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 22rem;
    column-gap: 3rem;
  }

  .career-legend {
    grid-column: 1 / -1;
    min-height: 1rem;
  }

  .career-tap-hint {
    display: none;
  }

  .career-sheet,
  .career-hover-hint {
    position: sticky;
    top: 1.5rem;
  }

  .career-sheet {
    box-sizing: border-box;
    /*
     * Ends above the bottom of the window, and is short enough to stay whole
     * beside the end of the chart, above the page's bottom margin.
     */
    max-height: max(12rem, min(100vh - 11.5rem, 100vh - var(--panel-top) - 0.75rem));
    padding: 0.75rem;
    margin: -0.75rem;
    overflow-y: auto;
  }

  .career-panel-enter-active {
    transition: opacity 140ms ease;
  }

  .career-panel-enter-from {
    opacity: 0;
  }

  .career-panel-leave-active {
    display: none;
  }
}

@media (max-width: 59.99rem) {
  .career-hover-hint {
    display: none;
  }

  /* Leaves room to scroll the end of the chart clear of the sheet. */
  .career--open {
    padding-bottom: 60vh;
  }

  .career-sheet {
    position: fixed;
    right: 0;
    bottom: 0;
    left: 0;
    z-index: 30;
    box-sizing: border-box;
    max-height: 60vh;
    padding: 1.5rem max(1.25rem, env(safe-area-inset-right)) calc(1.5rem + env(safe-area-inset-bottom)) max(1.25rem, env(safe-area-inset-left));
    overflow-y: auto;
    overscroll-behavior: contain;
    border-top: 1px solid var(--color-border);
    background: var(--color-surface);
    box-shadow: 0 -0.5rem 2rem rgba(0, 0, 0, 0.06);
  }

  .career-panel-enter-active,
  .career-panel-leave-active {
    transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1);
  }

  .career-panel-enter-from,
  .career-panel-leave-to {
    transform: translateY(100%);
  }
}

.career-sheet:focus {
  outline: none;
}

@media (prefers-reduced-motion: reduce) {
  .career-panel-enter-active,
  .career-panel-leave-active {
    transition: none;
  }
}
</style>
