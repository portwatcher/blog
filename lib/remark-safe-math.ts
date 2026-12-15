import remarkMath, { type Options } from 'remark-math'

const DOLLAR_CODE = 36
const SPACE_CODE = 32
const DIGIT_ZERO = 48
const DIGIT_NINE = 57

const CURRENCY_PREFIX_RE =
  /^\d[\d,]*(?:\.\d+)?(?:[kKmMbB](?![A-Za-z0-9_]))?(?=$|[\s,.;:!?)\]}"'”’—–\u3000-\u303f\uff00-\uffef])/
const PROSE_WORD_RE = /(?:^|[\s([{"'“‘—–])([A-Za-z]{2,})/
const CJK_RE = /[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/

type Code = number | null
type State = (code: Code) => State | undefined
type Token = { type: string }
type Effects = {
  enter: (type: string) => Token
  exit: (type: string) => Token
  consume: (code: Code) => void
}
type Tokenizer = (effects: Effects, ok: State, nok: State) => State
type Construct = {
  name?: string
  tokenize: Tokenizer
  resolve?: unknown
  previous?: unknown
}
type MicromarkExtension = {
  text?: Record<number, Construct | Construct[]>
}

const isMarkdownLineEnding = (code: Code): boolean => code !== null && code < -2

const isAsciiDigit = (code: Code): boolean => code !== null && code >= DIGIT_ZERO && code <= DIGIT_NINE

/**
 * Detect single-dollar spans that start with a currency amount and bleed into
 * surrounding prose before another `$` in the same paragraph.
 */
export const isLikelyCurrencySpan = (content: string): boolean => {
  const prefixMatch = content.match(CURRENCY_PREFIX_RE)
  if (!prefixMatch) {
    return false
  }

  const remainder = content.slice(prefixMatch[0].length)
  if (!remainder) {
    return false
  }

  if (/\s$/.test(content)) {
    return true
  }

  if (CJK_RE.test(remainder)) {
    return true
  }

  return PROSE_WORD_RE.test(remainder)
}

const createSafeMathTextTokenizer = (single: boolean): Tokenizer => {
  return function tokenizeSafeMathText(effects, ok, nok) {
    let sizeOpen = 0
    let size = 0
    let token: Token
    const codes: number[] = []

    const pushCode = (code: Code) => {
      if (isMarkdownLineEnding(code)) {
        codes.push(SPACE_CODE)
        return
      }
      if (code !== null && code >= 0) {
        codes.push(code)
      }
    }

    const start: State = (code) => {
      effects.enter('mathText')
      effects.enter('mathTextSequence')
      return sequenceOpen(code)
    }

    const sequenceOpen: State = (code) => {
      if (code === DOLLAR_CODE) {
        effects.consume(code)
        sizeOpen++
        return sequenceOpen
      }

      if (sizeOpen < 2 && !single) {
        return nok(code)
      }

      effects.exit('mathTextSequence')
      return between(code)
    }

    const between: State = (code) => {
      if (code === null) {
        return nok(code)
      }

      if (code === DOLLAR_CODE) {
        token = effects.enter('mathTextSequence')
        size = 0
        return sequenceClose(code)
      }

      if (code === SPACE_CODE) {
        effects.enter('space')
        effects.consume(code)
        effects.exit('space')
        pushCode(code)
        return between
      }

      if (isMarkdownLineEnding(code)) {
        effects.enter('lineEnding')
        effects.consume(code)
        effects.exit('lineEnding')
        pushCode(code)
        return between
      }

      effects.enter('mathTextData')
      return data(code)
    }

    const data: State = (code) => {
      if (code === null || code === SPACE_CODE || code === DOLLAR_CODE || isMarkdownLineEnding(code)) {
        effects.exit('mathTextData')
        return between(code)
      }

      effects.consume(code)
      pushCode(code)
      return data
    }

    const sequenceClose: State = (code) => {
      if (code === DOLLAR_CODE) {
        effects.consume(code)
        size++
        return sequenceClose
      }

      if (size === sizeOpen) {
        if (sizeOpen === 1) {
          if (isAsciiDigit(code)) {
            return nok(code)
          }

          const content = String.fromCodePoint(...codes)
          if (isLikelyCurrencySpan(content)) {
            return nok(code)
          }
        }

        effects.exit('mathTextSequence')
        effects.exit('mathText')
        return ok(code)
      }

      for (let index = 0; index < size; index++) {
        codes.push(DOLLAR_CODE)
      }
      token.type = 'mathTextData'
      return data(code)
    }

    return start
  }
}

type ProcessorData = {
  micromarkExtensions?: MicromarkExtension[]
}

type ProcessorWithData = {
  data: () => ProcessorData
}

const hasProcessorData = (value: unknown): value is ProcessorWithData => {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    'data' in value &&
    typeof value.data === 'function'
  )
}

const remarkSafeMath: typeof remarkMath = function remarkSafeMath(
  this: ThisParameterType<typeof remarkMath>,
  options?: Options | null,
) {
  const settings = options || {}
  const single = settings.singleDollarTextMath ?? true

  remarkMath.call(this, settings)

  if (!hasProcessorData(this)) {
    return
  }

  const data = this.data()
  const micromarkExtensions = data.micromarkExtensions
  if (!Array.isArray(micromarkExtensions) || micromarkExtensions.length === 0) {
    return
  }

  const mathExtension = micromarkExtensions[micromarkExtensions.length - 1]
  const textConstructs = mathExtension?.text
  const textConstruct = textConstructs?.[DOLLAR_CODE]
  if (!textConstructs || !textConstruct || Array.isArray(textConstruct)) {
    return
  }

  textConstructs[DOLLAR_CODE] = {
    ...textConstruct,
    tokenize: createSafeMathTextTokenizer(single),
  }
}

export default remarkSafeMath
