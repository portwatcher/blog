import type { CareerEntry } from '~/lib/career'

const releaseDelayMs = 160

/**
 * Pointing at a column previews it; clicking pins it until it is clicked again.
 * Previews need the side panel, so narrow screens and fingers only pin.
 */
export const useCareerSelection = (entries: MaybeRefOrGetter<CareerEntry[]>) => {
  const pinnedId = ref('')
  const previewId = ref('')
  let releaseTimer: ReturnType<typeof setTimeout> | undefined

  const activeEntry = computed(() => {
    const id = pinnedId.value || previewId.value
    return toValue(entries).find((entry) => entry.id === id)
  })

  const hold = () => {
    clearTimeout(releaseTimer)
  }

  const release = () => {
    hold()
    releaseTimer = setTimeout(() => {
      previewId.value = ''
    }, releaseDelayMs)
  }

  const preview = (id: string) => {
    if (!window.matchMedia('(min-width: 60rem)').matches) {
      return
    }
    hold()
    previewId.value = id
  }

  const dismiss = () => {
    hold()
    pinnedId.value = ''
    previewId.value = ''
  }

  const toggle = (id: string) => {
    if (pinnedId.value === id) {
      dismiss()
      return
    }
    hold()
    pinnedId.value = id
  }

  const onKeydown = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      dismiss()
    }
  }

  onMounted(() => window.addEventListener('keydown', onKeydown))
  onBeforeUnmount(() => {
    hold()
    window.removeEventListener('keydown', onKeydown)
  })

  return { activeEntry, pinnedId, preview, hold, release, toggle, dismiss }
}
