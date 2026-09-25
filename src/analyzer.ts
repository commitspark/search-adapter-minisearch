/**
 * Turns a single word into the terms to index and search for. Returning no terms drops the word (e.g. a stopword),
 * returning multiple terms allows e.g. splitting compound words.
 */
export type WordAnalyzer = (word: string) => string[]

export interface AnalyzedWord {
  terms: string[]
  // offsets of the word in the analyzed text
  start: number
  end: number
}

// sequences of letters (including combining marks, e.g. of decomposed umlauts) and digits
const WORD_PATTERN = /[\p{L}\p{M}\p{N}]+/gu

/**
 * Lowercases a word and removes diacritics, so that e.g. "Café" and "cafe" match.
 */
export const foldWord: WordAnalyzer = (word) => [
  word.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase(),
]

export const analyzeText = (
  text: string,
  analyzeWord: WordAnalyzer,
): AnalyzedWord[] => {
  const analyzedWords: AnalyzedWord[] = []
  for (const match of text.matchAll(WORD_PATTERN)) {
    const terms = analyzeWord(match[0]).filter((term) => term !== '')
    if (terms.length > 0) {
      analyzedWords.push({
        terms: terms,
        start: match.index,
        end: match.index + match[0].length,
      })
    }
  }
  return analyzedWords
}

export const tokenize = (text: string): string[] =>
  text.match(WORD_PATTERN) ?? []

export const analyzeQuery = (
  query: string,
  analyzeWord: WordAnalyzer,
): string[] => [
  ...new Set(analyzeText(query, analyzeWord).flatMap((word) => word.terms)),
]
