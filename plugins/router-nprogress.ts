import NProgress from 'nprogress'
import 'nprogress/nprogress.css'

NProgress.configure({
  easing: 'ease-in',
  speed: 250,
  showSpinner: false,
  trickleSpeed: 300,
  minimum: 0.03,
})

const normalizeRoutePath = (value: string): string => {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

const isHashOnlyNavigation = (
  to: { path: string, query: Record<string, unknown> },
  from: { path: string, query: Record<string, unknown> },
): boolean => {
  if (normalizeRoutePath(to.path) !== normalizeRoutePath(from.path)) {
    return false
  }

  const toKeys = Object.keys(to.query)
  const fromKeys = Object.keys(from.query)
  if (toKeys.length !== fromKeys.length) {
    return false
  }

  return toKeys.every((key) => JSON.stringify(to.query[key]) === JSON.stringify(from.query[key]))
}

export default defineNuxtPlugin((nuxtApp): void => {
  const router = useRouter()
  let pendingPageLoads = 0
  let hashOnlyLoads = 0
  let startTimer: number | null = null

  const clearStartTimer = (): void => {
    if (startTimer !== null) {
      window.clearTimeout(startTimer)
      startTimer = null
    }
  }

  const start = (): void => {
    pendingPageLoads++
    if (NProgress.isStarted() || startTimer !== null) {
      return
    }

    // Defer starting past the current navigation microtasks so hash-only jumps
    // can suppress the progress bar before it renders.
    startTimer = window.setTimeout(() => {
      startTimer = null
      if (pendingPageLoads > hashOnlyLoads && !NProgress.isStarted()) {
        NProgress.start()
      }
    }, 20)
  }

  const finish = (): void => {
    if (hashOnlyLoads > 0) {
      hashOnlyLoads--
    }
    pendingPageLoads = Math.max(0, pendingPageLoads - 1)
    if (pendingPageLoads <= hashOnlyLoads) {
      clearStartTimer()
      if (NProgress.isStarted()) {
        NProgress.done()
      }
    }
  }

  const abort = (): void => {
    pendingPageLoads = 0
    hashOnlyLoads = 0
    clearStartTimer()
    if (NProgress.isStarted()) {
      NProgress.done()
    }
  }

  router.beforeEach((to, from): void => {
    if (!isHashOnlyNavigation(to, from)) {
      return
    }

    hashOnlyLoads++
    if (pendingPageLoads <= hashOnlyLoads) {
      clearStartTimer()
    }
  })

  nuxtApp.hook('page:loading:start', start)
  nuxtApp.hook('page:loading:end', finish)
  nuxtApp.hook('vue:error', abort)
})
