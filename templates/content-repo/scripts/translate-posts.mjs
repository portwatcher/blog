import { realpathSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { listCareerFiles, translateCareer } from './translate-career.mjs'
import { config, requestCompletion } from './translation-client.mjs'
import { rootDir, sha256, walkMarkdownFiles } from './translation-files.mjs'
import {
  detectArticleLanguage,
  getLanguageName,
  languagesAlign,
  normalizeLanguage,
} from './translation-language.mjs'
import {
  buildTranslationMessages,
  buildTranslationSystemPrompt,
  matchesTargetPaths,
  mergeTranslatedBodyChunks,
  normalizeTranslationNotes,
  parseFrontmatterString,
  removeFrontmatterValue,
  serializeMarkdownDocument,
  splitBodyChunks,
  splitFrontmatter,
  upsertFrontmatterValue,
} from './translation-markdown.mjs'

export {
  buildTranslationMessages,
  buildTranslationSystemPrompt,
  matchesTargetPaths,
  mergeTranslatedBodyChunks,
  normalizeTranslationNotes,
  parseFrontmatterString,
  removeFrontmatterValue,
  serializeMarkdownDocument,
  splitFrontmatter,
  upsertFrontmatterValue,
}

const getDefaultSourceLang = () => normalizeLanguage(config.sourceLangCode || 'zh')

const requestTranslation = async (
  { lang, sourceLanguage = config.sourceLanguage, title, description, body, translationNotes = '' },
) => {
  const translated = await requestCompletion(buildTranslationMessages({
    lang,
    targetLanguage: getLanguageName(lang) || lang,
    sourceLanguage,
    title,
    description,
    body,
    translationNotes,
  }))

  return {
    title: String(translated.title || title),
    description: String(translated.description || description || ''),
    body: String(translated.body || body || ''),
  }
}

export const translateArticle = async (
  { lang, sourceLanguage, title, description, body, translationNotes = '' },
  translate = requestTranslation,
  bodyChunkChars = config.bodyChunkChars,
) => {
  const bodyChunks = splitBodyChunks(body, bodyChunkChars)
  if (bodyChunks.length === 1) {
    const translated = await translate({
      lang,
      sourceLanguage,
      title,
      description,
      body,
      translationNotes,
    })
    return {
      ...translated,
      body: mergeTranslatedBodyChunks([translated.body]),
    }
  }

  console.log(`Chunking body into ${bodyChunks.length} requests`)
  const metadata = await translate({
    lang,
    sourceLanguage,
    title,
    description,
    body: '',
    translationNotes,
  })
  const translatedChunks = []

  for (let index = 0; index < bodyChunks.length; index += 1) {
    console.log(`Translating body chunk ${index + 1}/${bodyChunks.length}`)
    const translated = await translate({
      lang,
      sourceLanguage,
      title,
      description: '',
      body: bodyChunks[index],
      translationNotes,
    })
    translatedChunks.push(translated.body)
  }

  return {
    title: metadata.title,
    description: metadata.description,
    body: mergeTranslatedBodyChunks(translatedChunks),
  }
}

const translateFile = async (sourcePath) => {
  let sourceContent = await readFile(sourcePath, 'utf8')
  const sourceRelativePath = relative(rootDir, sourcePath).replaceAll('\\', '/')
  const postRelativePath = relative(join(rootDir, config.postsDir), sourcePath).replaceAll('\\', '/')
  let { frontmatter, body } = splitFrontmatter(sourceContent, sourceRelativePath)
  const title = parseFrontmatterString(frontmatter, 'title')
  const description = parseFrontmatterString(frontmatter, 'description')
  const translationNotes = normalizeTranslationNotes(
    parseFrontmatterString(frontmatter, 'translationNotes'),
  )
  const declaredSourceLang = parseFrontmatterString(frontmatter, 'lang')
  const detectedSourceLang = detectArticleLanguage({ title, description, body })
  const sourceLang = detectedSourceLang || declaredSourceLang || config.sourceLangCode
  const sourceLanguage = sourceLang ? getLanguageName(sourceLang) : config.sourceLanguage
  let changed = false

  if (!title) {
    console.log(`Skipping ${sourceRelativePath}: missing title`)
    return false
  }

  if (
    detectedSourceLang &&
    !languagesAlign(declaredSourceLang, detectedSourceLang) &&
    (declaredSourceLang || !languagesAlign(detectedSourceLang, getDefaultSourceLang()))
  ) {
    frontmatter = upsertFrontmatterValue(frontmatter, 'lang', detectedSourceLang)
    sourceContent = serializeMarkdownDocument(frontmatter, body)
    await writeFile(sourcePath, sourceContent, 'utf8')
    console.log(`Detected source language ${detectedSourceLang}: ${sourceRelativePath}`)
    changed = true
  }

  const sourceHash = sha256(sourceContent)

  for (const lang of config.languages) {
    const outputPath = join(rootDir, config.outputDir, lang, postRelativePath)
    const existing = await readFile(outputPath, 'utf8').catch(() => '')

    if (sourceLang && languagesAlign(lang, sourceLang)) {
      if (existing) {
        await rm(outputPath)
        console.log(`Removed same-language translation: ${relative(rootDir, outputPath)}`)
        changed = true
      } else {
        console.log(`Skipping ${sourceRelativePath} -> ${lang}: source language is ${sourceLang}`)
      }
      continue
    }

    if (!config.apiKey) {
      continue
    }

    if (existing && !config.force) {
      const existingFrontmatter = splitFrontmatter(existing, outputPath).frontmatter
      if (parseFrontmatterString(existingFrontmatter, 'sourceHash') === sourceHash) {
        console.log(`Current: ${relative(rootDir, outputPath)}`)
        continue
      }
    }

    console.log(
      translationNotes
        ? `Translating ${sourceRelativePath} -> ${lang} (with translation notes)`
        : `Translating ${sourceRelativePath} -> ${lang}`,
    )
    const translated = await translateArticle({
      lang,
      sourceLanguage,
      title,
      description,
      body,
      translationNotes,
    })
    let outputFrontmatter = removeFrontmatterValue(frontmatter, 'translationNotes')
    outputFrontmatter = upsertFrontmatterValue(outputFrontmatter, 'title', translated.title)
    outputFrontmatter = upsertFrontmatterValue(outputFrontmatter, 'description', translated.description)
    outputFrontmatter = upsertFrontmatterValue(outputFrontmatter, 'lang', lang)
    outputFrontmatter = upsertFrontmatterValue(outputFrontmatter, 'sourcePath', sourceRelativePath)
    outputFrontmatter = upsertFrontmatterValue(outputFrontmatter, 'sourceHash', sourceHash)
    outputFrontmatter = upsertFrontmatterValue(outputFrontmatter, 'originalTitle', title)

    await mkdir(dirname(outputPath), { recursive: true })
    await writeFile(outputPath, `---\n${outputFrontmatter.trim()}\n---\n\n${translated.body.trim()}\n`, 'utf8')
    changed = true
  }

  return changed
}

const main = async () => {
  if (!config.apiKey) {
    console.log('Skipping generated translations: TRANSLATION_OPENAI_API_KEY is not configured.')
  }

  if (config.languages.length === 0) {
    console.log('Skipping generated translations: TRANSLATION_LANGUAGES did not include any languages.')
  }

  const postFiles = await walkMarkdownFiles(join(rootDir, config.postsDir))
  const matchedPostFiles = config.targetPaths.length > 0
    ? postFiles.filter((postFile) => {
        const sourceRelativePath = relative(rootDir, postFile).replaceAll('\\', '/')
        const postRelativePath = relative(join(rootDir, config.postsDir), postFile).replaceAll('\\', '/')
        return matchesTargetPaths(sourceRelativePath, postRelativePath, config.targetPaths)
      })
    : postFiles

  const matchedCareerFiles = (await listCareerFiles())
    .filter((path) => matchesTargetPaths(path, path, config.targetPaths))

  if (config.targetPaths.length > 0 && matchedPostFiles.length + matchedCareerFiles.length === 0) {
    throw new Error(`No posts or career files matched target paths: ${config.targetPaths.join(', ')}`)
  }

  const limitedPostFiles = config.maxArticles > 0 ? matchedPostFiles.slice(0, config.maxArticles) : matchedPostFiles
  let changed = false

  for (const postFile of limitedPostFiles) {
    changed = await translateFile(postFile) || changed
  }
  changed = await translateCareer(config.targetPaths) || changed

  console.log(changed ? 'Content language metadata or translations updated.' : 'Content language metadata and translations already current.')
}

const resolveRealPath = (filePath) => {
  try {
    return realpathSync(filePath)
  } catch {
    return resolve(filePath)
  }
}

const isEntryPoint =
  Boolean(process.argv[1]) &&
  resolveRealPath(fileURLToPath(import.meta.url)) === resolveRealPath(process.argv[1])

if (isEntryPoint) {
  main().catch((error) => {
    console.error(error)
    process.exit(1)
  })
}
