import MiniSearch from 'minisearch'
import {
  ErrorCode,
  SearchableFieldValue,
  SearchAdapter,
  SearchAdapterError,
  SearchHit,
  SearchRequest,
} from '@commitspark/search-adapter'
import { analyzeQuery, foldWord, tokenize, WordAnalyzer } from './analyzer.ts'
import { createIndexCache } from './index-cache.ts'
import { createSnippet } from './snippet.ts'

export interface MiniSearchAdapterOptions {
  /**
   * Number of commits whose index is kept in memory. Default: 10
   */
  maxIndexes?: number
  /**
   * Turns a single word into terms. Default: lowercase with diacritics removed. Replace to add e.g. stemming,
   * stopwords or compound word splitting for the language of your content.
   */
  analyzeWord?: WordAnalyzer
  /**
   * Whether query terms also match terms they are a prefix of, e.g. "launc" matches "launch". Default: true
   */
  prefix?: boolean
  /**
   * Maximum edit distance for query terms to match similar terms, e.g. to match misspellings. Values below 1 are
   * relative to the length of each query term, values of 1 or more are absolute. Default: 0.2
   */
  fuzzy?: false | number
  /**
   * Maximum length of snippets in characters, excluding ellipses. Default: 200
   */
  snippetLength?: number
}

interface IndexedValue {
  id: number
  value: string
}

interface ValueIndex {
  values: SearchableFieldValue[]
  miniSearch: MiniSearch<IndexedValue>
}

export const createAdapter = (
  options: MiniSearchAdapterOptions = {},
): SearchAdapter => {
  const maxIndexes = options.maxIndexes ?? 10
  const analyzeWord = options.analyzeWord ?? foldWord
  const prefix = options.prefix ?? true
  const fuzzy = options.fuzzy ?? 0.2
  const snippetLength = options.snippetLength ?? 200

  assertOption(
    'maxIndexes',
    Number.isInteger(maxIndexes) && maxIndexes >= 1,
    'an integer of at least 1',
  )
  assertOption(
    'fuzzy',
    fuzzy === false || fuzzy >= 0,
    'false or a number of at least 0',
  )
  assertOption(
    'snippetLength',
    Number.isInteger(snippetLength) && snippetLength >= 1,
    'an integer of at least 1',
  )

  const indexCache = createIndexCache<ValueIndex>(maxIndexes)

  const buildIndex = (values: SearchableFieldValue[]): ValueIndex => {
    const miniSearch = new MiniSearch<IndexedValue>({
      fields: ['value'],
      tokenize: tokenize,
      processTerm: analyzeWord,
    })
    miniSearch.addAll(
      values.map((value, index) => ({ id: index, value: value.value })),
    )
    return { values, miniSearch }
  }

  return {
    async search(request: SearchRequest): Promise<SearchHit[]> {
      if (
        analyzeQuery(request.query, analyzeWord).length === 0 ||
        request.limit < 1
      ) {
        return []
      }

      const index = await indexCache.getIndex(request.commitHash, async () =>
        buildIndex(await request.getSearchableFieldValues()),
      )

      const entryTypes =
        request.entryTypes !== undefined
          ? new Set(request.entryTypes)
          : undefined

      return index.miniSearch
        .search(request.query, {
          prefix: prefix,
          fuzzy: fuzzy,
          filter:
            entryTypes !== undefined
              ? (result) => entryTypes.has(index.values[result.id].entryType)
              : undefined,
        })
        .map((result) => ({
          searchableFieldValue: index.values[result.id],
          score: result.score,
          matchedTerms: result.terms,
        }))
        .sort(
          (a, b) =>
            b.score - a.score ||
            compareValues(a.searchableFieldValue, b.searchableFieldValue),
        )
        .slice(0, request.limit)
        .map(({ searchableFieldValue, score, matchedTerms }): SearchHit => ({
          entryId: searchableFieldValue.entryId,
          entryType: searchableFieldValue.entryType,
          fieldPath: searchableFieldValue.fieldPath,
          score: score,
          snippet: createSnippet(
            searchableFieldValue.value,
            matchedTerms,
            analyzeWord,
            snippetLength,
          ),
        }))
    },
  }
}

// orders hits with equal score deterministically, independent of runtime locale
const compareValues = (
  a: SearchableFieldValue,
  b: SearchableFieldValue,
): number =>
  compareStrings(a.entryId, b.entryId) ||
  compareStrings(a.fieldPath, b.fieldPath)

const compareStrings = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0

const assertOption = (
  name: string,
  isValid: boolean,
  requirement: string,
): void => {
  if (!isValid) {
    throw new SearchAdapterError(
      ErrorCode.BAD_REQUEST,
      `Option "${name}" must be ${requirement}.`,
    )
  }
}
