/** Settings and requests shared by everything that is translated in this repository. */

const firstEnv = (...names) => {
  for (const name of names) {
    const value = process.env[name]
    if (value && value.trim()) {
      return value.trim()
    }
  }
  return ''
}

const parseCsv = (value, fallback = []) => {
  const items = String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)

  return items.length > 0 ? items : fallback
}

const parsePathList = (value) =>
  String(value || '')
    .split(/[\n,]/)
    .map((item) => item.trim())
    .filter(Boolean)

const parseCliTargetPaths = (argv = process.argv) => {
  const paths = []

  for (let index = 2; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--path' && argv[index + 1]) {
      paths.push(...parsePathList(argv[index + 1]))
      index += 1
    } else if (arg.startsWith('--path=')) {
      paths.push(...parsePathList(arg.slice('--path='.length)))
    }
  }

  return paths
}

const numberEnv = (name, fallback) => {
  const value = Number(process.env[name] || 0)
  return Number.isFinite(value) && value > 0 ? value : fallback
}

export const config = {
  apiKey: firstEnv('TRANSLATION_OPENAI_API_KEY', 'OPENAI_API_KEY'),
  baseUrl: firstEnv('TRANSLATION_OPENAI_BASE_URL', 'OPENAI_BASE_URL') || 'https://api.openai.com/v1',
  model: firstEnv('TRANSLATION_OPENAI_MODEL', 'OPENAI_MODEL') || 'gpt-4o-mini',
  reasoningEffort: firstEnv('TRANSLATION_REASONING_EFFORT', 'OPENAI_REASONING_EFFORT'),
  languages: parseCsv(process.env.TRANSLATION_LANGUAGES, ['zh', 'en', 'ja']),
  sourceLangCode: process.env.TRANSLATION_SOURCE_LANG || '',
  sourceLanguage: process.env.TRANSLATION_SOURCE_LANGUAGE || 'Chinese',
  postsDir: process.env.TRANSLATION_POSTS_DIR || 'posts',
  outputDir: process.env.TRANSLATION_OUTPUT_DIR || 'translations',
  force: process.env.TRANSLATION_FORCE === 'true' || process.argv.includes('--force'),
  targetPaths: [...parsePathList(process.env.TRANSLATION_PATHS), ...parseCliTargetPaths()],
  maxArticles: Number(process.env.TRANSLATION_MAX_ARTICLES || 0),
  bodyChunkChars: numberEnv('TRANSLATION_BODY_CHUNK_CHARS', 6000),
  requestTimeoutMs: numberEnv('TRANSLATION_REQUEST_TIMEOUT_MS', 180000),
  maxRetries: numberEnv('TRANSLATION_MAX_RETRIES', 3),
}

const chatCompletionsUrl = (baseUrl) => {
  const trimmed = baseUrl.replace(/\/+$/, '')
  return trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`
}

const parseJsonResponse = (content) => {
  const trimmed = String(content || '').trim()
  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim()

  return JSON.parse(withoutFence)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const isRetryableError = (error) => {
  const status = error?.status || 0
  const code = error?.cause?.code || error?.code || ''

  return (
    status === 429 ||
    status >= 500 ||
    error?.name === 'AbortError' ||
    code === 'UND_ERR_HEADERS_TIMEOUT' ||
    code === 'UND_ERR_CONNECT_TIMEOUT' ||
    code === 'UND_ERR_SOCKET' ||
    /fetch failed|timeout|terminated/i.test(String(error?.message || ''))
  )
}

const fetchChatCompletion = async (requestBody) => {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), config.requestTimeoutMs)

  try {
    return await fetch(chatCompletionsUrl(config.baseUrl), {
      method: 'POST',
      headers: {
        authorization: `Bearer ${config.apiKey}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(requestBody),
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timeout)
  }
}

const requestCompletionOnce = async (messages, useResponseFormat) => {
  const requestBody = {
    model: config.model,
    temperature: 0.2,
    messages,
  }

  if (config.reasoningEffort) {
    requestBody.reasoning_effort = config.reasoningEffort
  }

  if (useResponseFormat) {
    requestBody.response_format = { type: 'json_object' }
  }

  const response = await fetchChatCompletion(requestBody)

  if (!response.ok) {
    const errorText = await response.text()

    if (useResponseFormat && [400, 404, 422].includes(response.status)) {
      return requestCompletion(messages, false)
    }

    const error = new Error(`Translation request failed: ${response.status} ${errorText}`)
    error.status = response.status
    throw error
  }

  const payload = await response.json()
  const content = payload?.choices?.[0]?.message?.content
  if (!content) {
    throw new Error('Translation response did not include choices[0].message.content')
  }

  return parseJsonResponse(content)
}

/** Sends chat messages to the translation API and returns the JSON object it answers with. */
export const requestCompletion = async (messages, useResponseFormat = true) => {
  let lastError

  for (let attempt = 1; attempt <= config.maxRetries; attempt += 1) {
    try {
      return await requestCompletionOnce(messages, useResponseFormat)
    } catch (error) {
      lastError = error

      if (!isRetryableError(error) || attempt === config.maxRetries) {
        throw error
      }

      const delay = attempt * 2000
      console.warn(`Transient translation failure; retrying in ${delay / 1000}s (${attempt}/${config.maxRetries})`)
      await sleep(delay)
    }
  }

  throw lastError
}
