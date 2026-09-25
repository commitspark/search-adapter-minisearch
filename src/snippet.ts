import { analyzeText, WordAnalyzer } from './analyzer.ts'

const ELLIPSIS = '…'

/**
 * Returns the value itself if it is short enough, otherwise an excerpt around the first word containing a matched term.
 */
export const createSnippet = (
  value: string,
  matchedTerms: string[],
  analyzeWord: WordAnalyzer,
  maxLength: number,
): string => {
  if (value.length <= maxLength) {
    return value
  }

  const matchedTermSet = new Set(matchedTerms)
  const firstMatch = analyzeText(value, analyzeWord).find((word) =>
    word.terms.some((term) => matchedTermSet.has(term)),
  )
  const matchStart = firstMatch?.start ?? 0

  // place the match in the first third of the excerpt so that it is preceded by some context
  let start = Math.max(0, matchStart - Math.floor(maxLength / 3))
  const end = Math.min(value.length, start + maxLength)
  start = Math.max(0, end - maxLength)

  return (
    (start > 0 ? ELLIPSIS : '') +
    trimToWordBoundaries(value, start, end, matchStart) +
    (end < value.length ? ELLIPSIS : '')
  )
}

// avoids cutting words in half at excerpt boundaries, without cutting off the match itself
const trimToWordBoundaries = (
  value: string,
  start: number,
  end: number,
  matchStart: number,
): string => {
  let trimmedStart = start
  if (start > 0 && !/\s/.test(value[start - 1])) {
    const nextWhitespace = value.slice(start, matchStart).search(/\s/)
    if (nextWhitespace !== -1) {
      trimmedStart = start + nextWhitespace + 1
    }
  }
  let trimmedEnd = end
  if (end < value.length && !/\s/.test(value[end])) {
    const lastWhitespace = value.slice(matchStart, end).search(/\s\S*$/)
    if (lastWhitespace !== -1) {
      trimmedEnd = matchStart + lastWhitespace
    }
  }
  return value.slice(trimmedStart, trimmedEnd).trim()
}
