import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { config, requestCompletion } from './translation-client.mjs'
import { hideTranslationSecrets, listSecretTokens } from './translation-private-text.mjs'
import { rootDir, sha256, walkMarkdownFiles } from './translation-files.mjs'
import {
  countLanguageSignals,
  getLanguageName,
  languagesAlign,
  normalizeLanguage,
  stripMarkdownNoise,
} from './translation-language.mjs'
import {
  matchesTargetPaths,
  mergeTranslatedBodyChunks,
  normalizeTranslationNotes,
  parseFrontmatterString,
  serializeMarkdownDocument,
  splitBodyChunks,
  splitFrontmatter,
  upsertFrontmatterValue,
} from './translation-markdown.mjs'

const careerDir = 'career'
const profileFile = `${careerDir}/profile.md`
const experiencesDir = `${careerDir}/experiences`
const translationsDir = `${careerDir}/translations`

const profileFields = ['heading']
const experienceFields = ['organization', 'location', 'position']

const toRelativePath = (path) => relative(rootDir, path).replaceAll('\\', '/')

/** Every career file somebody wrote, as a path from the root of the repository. */
export const listCareerFiles = async () => {
  const files = (await walkMarkdownFiles(join(rootDir, careerDir))).map(toRelativePath)
  return files.filter((path) => path === profileFile || path.startsWith(`${experiencesDir}/`))
}

const readCareerFile = async (path) => {
  const content = await readFile(join(rootDir, path), 'utf8')
  // The editor leaves the frontmatter out when every field is empty.
  const { frontmatter, body } = /^---\r?\n/.test(content)
    ? splitFrontmatter(content, path)
    : { frontmatter: '', body: content }
  const names = path === profileFile ? profileFields : experienceFields
  const fields = Object.fromEntries(
    names
      .map((name) => [name, parseFrontmatterString(frontmatter, name).trim()])
      .filter(([, value]) => value),
  )

  return {
    path,
    fields,
    body: body.trim(),
    translationNotes: normalizeTranslationNotes(parseFrontmatterString(frontmatter, 'translationNotes')),
    declaredLang: parseFrontmatterString(frontmatter, 'lang').trim(),
    isPrivate: /^true\b/i.test(parseFrontmatterString(frontmatter, 'private').trim()),
  }
}

/**
 * A résumé in Chinese or Japanese is full of Latin names and terms, so unlike an
 * article it only counts as English when hardly anything else is in it.
 */
export const detectCareerLanguage = (documents) => {
  const text = documents
    .flatMap(({ fields, body }) => [...Object.values(fields), body])
    .map(stripMarkdownNoise)
    .join('\n')
  const { kana, han, latin } = countLanguageSignals(text)
  const cjk = kana + han

  if (cjk === 0 && latin === 0) {
    return ''
  }
  if (cjk < latin * 0.05) {
    return 'en'
  }
  return kana >= cjk * 0.15 ? 'ja' : 'zh'
}

export const buildCareerTranslationMessages = ({
  lang,
  sourceLanguage,
  fields,
  body,
  translationNotes = '',
}) => {
  const content = { ...fields, body }
  const rules = [
    'You translate a personal career page, like a résumé, into the target language while preserving Markdown, MDC, HTML, math, code fences, inline code, URLs, image links, video tags, and component syntax.',
    '',
    'Rules:',
    '- Translate faithfully into concise, natural prose of the kind people write about their own career in the target language. Never embellish, add, or leave out facts.',
    '- Translate prose only. Do not translate code identifiers, URLs, file paths, or product and technology names that are normally left as they are.',
    '- For companies, schools, and other organizations use the name they officially or commonly go by in the target language. When there is none, keep the name exactly as written; never invent one.',
    '- For the names of people keep the spelling as written unless the notes below say otherwise.',
    '- For positions and degrees use the customary title, and for locations the customary place name, in the target language.',
    '- Return text that is already in the target language unchanged.',
    '- Do not insert footnotes, explanations, parenthetical glosses, phonetic readings, or source-language wording that the source text does not have.',
    `- Return only strict JSON with string fields: ${Object.keys(content).join(', ')}.`,
  ]

  if (listSecretTokens(body).length > 0) {
    rules.push('- Tokens like ^^1^^ stand for text that is withheld from you. Keep each one exactly as it is, once, where it belongs in the sentence.')
  }

  if (translationNotes) {
    rules.push(
      '',
      'Author translation notes (supplemental to all rules above; never copy them into the output):',
      translationNotes,
    )
  }

  return [
    { role: 'system', content: rules.join('\n') },
    {
      role: 'user',
      content: JSON.stringify({
        sourceLanguage,
        targetLanguage: getLanguageName(lang),
        targetLanguageCode: lang,
        ...content,
      }),
    },
  ]
}

/** Asks again when a token for withheld text got lost, and rather leaves the text untranslated than without it. */
const translateChunk = async (request) => {
  const tokens = listSecretTokens(request.body).join()
  for (let attempt = 1; ; attempt += 1) {
    const answer = await requestCompletion(buildCareerTranslationMessages(request))
    const body = String(answer.body || request.body)
    if (listSecretTokens(body).join() === tokens) {
      return { ...answer, body }
    }
    if (attempt === config.maxRetries) {
      console.warn('Kept a passage in the original language: its private text did not survive translation.')
      return { ...answer, body: request.body }
    }
  }
}

const translateDocument = async ({ fields, body, translationNotes }, lang, sourceLang) => {
  const { text, restore } = hideTranslationSecrets(body)
  const answers = []
  for (const chunk of splitBodyChunks(text, config.bodyChunkChars)) {
    answers.push(await translateChunk({
      lang,
      sourceLanguage: getLanguageName(sourceLang),
      fields,
      body: chunk,
      translationNotes,
    }))
  }

  return {
    fields: Object.fromEntries(
      Object.entries(fields).map(([name, value]) => [name, String(answers[0][name] || value).trim()]),
    ),
    body: restore(mergeTranslatedBodyChunks(answers.map((answer) => answer.body))),
  }
}

const getSourceHash = ({ fields, body, translationNotes }, sourceLang) =>
  sha256(JSON.stringify([sourceLang, fields, body, translationNotes]))

const getTranslationPath = (path, lang) =>
  `${translationsDir}/${lang}/${path.slice(careerDir.length + 1)}`

const writeTranslation = async (outputPath, document, lang, sourceLang) => {
  const translated = await translateDocument(document, lang, sourceLang)
  const values = {
    ...translated.fields,
    lang,
    sourceLang,
    sourcePath: document.path,
    sourceHash: getSourceHash(document, sourceLang),
  }
  const frontmatter = Object.entries(values).reduce(
    (current, [name, value]) => upsertFrontmatterValue(current, name, value),
    '',
  )

  const absolutePath = join(rootDir, outputPath)
  await mkdir(dirname(absolutePath), { recursive: true })
  await writeFile(absolutePath, serializeMarkdownDocument(frontmatter, `\n${translated.body}\n`), 'utf8')
}

const readSourceHash = async (outputPath) => {
  const content = await readFile(join(rootDir, outputPath), 'utf8').catch(() => '')
  return content ? parseFrontmatterString(splitFrontmatter(content, outputPath).frontmatter, 'sourceHash') : ''
}

/** Drops translations of entries that are gone or private, or that repeat the original language. */
const removeStaleTranslations = async (documents, sourceLang) => {
  const sources = new Set(documents.map(({ path }) => path))
  const outputPaths = (await walkMarkdownFiles(join(rootDir, translationsDir))).map(toRelativePath)
  let changed = false

  for (const outputPath of outputPaths) {
    const [lang, ...rest] = outputPath.slice(translationsDir.length + 1).split('/')
    if (sources.has(`${careerDir}/${rest.join('/')}`) && !languagesAlign(lang, sourceLang)) {
      continue
    }
    await rm(join(rootDir, outputPath))
    console.log(`Removed stale career translation: ${outputPath}`)
    changed = true
  }

  return changed
}

/**
 * Translates the page at /cv. All of it counts as written in one language,
 * so readers can be told which version is the original.
 */
export const translateCareer = async (targetPaths = []) => {
  const files = await Promise.all((await listCareerFiles()).map(readCareerFile))
  // Private entries are blacked out on the page, so their text never has to leave this repository.
  const documents = files.filter(({ isPrivate, fields, body }) =>
    !isPrivate && (body || Object.keys(fields).length > 0))
  const declaredLang = files.find(({ path }) => path === profileFile)?.declaredLang
  const sourceLang = normalizeLanguage(
    declaredLang || detectCareerLanguage(documents) || config.sourceLangCode || 'zh',
  )
  let changed = await removeStaleTranslations(documents, sourceLang)

  if (!config.apiKey) {
    return changed
  }

  const languages = config.languages.filter((lang) => !languagesAlign(lang, sourceLang))
  for (const document of documents) {
    if (!matchesTargetPaths(document.path, document.path, targetPaths)) {
      continue
    }

    for (const lang of languages) {
      const outputPath = getTranslationPath(document.path, lang)
      if (!config.force && await readSourceHash(outputPath) === getSourceHash(document, sourceLang)) {
        console.log(`Current: ${outputPath}`)
        continue
      }

      console.log(`Translating ${document.path} -> ${lang}`)
      await writeTranslation(outputPath, document, lang, sourceLang)
      changed = true
    }
  }

  return changed
}
