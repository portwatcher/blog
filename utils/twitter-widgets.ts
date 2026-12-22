interface TwitterWidgets {
  createTweet: (
    id: string,
    container: HTMLElement,
    options: Record<string, string | boolean>,
  ) => Promise<HTMLElement | undefined>
}

interface TwitterGlobal {
  widgets?: TwitterWidgets
}

declare global {
  interface Window {
    twttr?: TwitterGlobal
  }
}

let pendingWidgets: Promise<TwitterWidgets> | undefined

/** Loads X's official embed script once, however many posts a page quotes. */
export const loadTwitterWidgets = () => {
  if (window.twttr?.widgets) {
    return Promise.resolve(window.twttr.widgets)
  }

  pendingWidgets ??= new Promise<TwitterWidgets>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = 'https://platform.twitter.com/widgets.js'
    script.async = true
    script.onload = () => {
      if (window.twttr?.widgets) {
        resolve(window.twttr.widgets)
        return
      }
      reject(new Error('X widgets are unavailable'))
    }
    script.onerror = () => {
      script.remove()
      reject(new Error('X widgets could not be loaded'))
    }
    document.head.append(script)
  }).catch((error) => {
    pendingWidgets = undefined
    throw error
  })
  return pendingWidgets
}
