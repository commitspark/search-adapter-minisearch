import {
  SearchableFieldValue,
  SearchAdapterError,
  SearchRequest,
} from '@commitspark/search-adapter'
import { createAdapter } from '../../src/minisearch-adapter.ts'

const createValue = (
  entryId: string,
  value: string,
  entryType: string = 'Article',
  fieldPath: string = 'title',
): SearchableFieldValue => ({
  entryId: entryId,
  entryType: entryType,
  fieldPath: fieldPath,
  value: value,
})

const createRequest = (
  query: string,
  values: SearchableFieldValue[],
  overrides: Partial<SearchRequest> = {},
): SearchRequest => ({
  commitHash: 'commit-1',
  query: query,
  limit: 10,
  getSearchableFieldValues: jest.fn(async () => values),
  ...overrides,
})

describe('MiniSearch search adapter', () => {
  it('should return hits for values containing any query term', async () => {
    const values = [
      createValue('a1', 'Rocket launch'),
      createValue('a2', 'Satellite deployment'),
      createValue('a3', 'Launch window'),
    ]

    const hits = await createAdapter().search(createRequest('launch', values))

    expect(hits.map((hit) => hit.entryId).sort()).toEqual(['a1', 'a3'])
    expect(hits[0]).toEqual(
      expect.objectContaining({
        entryType: 'Article',
        fieldPath: 'title',
      }),
    )
  })

  it('should rank values matching more query terms higher', async () => {
    const values = [
      createValue('a1', 'Rocket'),
      createValue('a2', 'Rocket launch'),
      createValue('a3', 'Something else'),
    ]

    const hits = await createAdapter().search(
      createRequest('rocket launch', values),
    )

    expect(hits.map((hit) => hit.entryId)).toEqual(['a2', 'a1'])
  })

  it('should rank rare terms higher than common terms', async () => {
    const values = [
      createValue('a1', 'Rocket orbit'),
      createValue('a2', 'Rocket apogee'),
      createValue('a3', 'Rocket orbit'),
      createValue('a4', 'Rocket orbit'),
    ]

    const hits = await createAdapter().search(
      createRequest('orbit apogee', values),
    )

    expect(hits[0].entryId).toBe('a2')
  })

  it('should rank shorter values higher for equal term frequency', async () => {
    const values = [
      createValue('a1', 'Launch of a rocket from the coast at dawn'),
      createValue('a2', 'Rocket launch'),
    ]

    const hits = await createAdapter().search(createRequest('rocket', values))

    expect(hits.map((hit) => hit.entryId)).toEqual(['a2', 'a1'])
    expect(hits[0].score).toBeGreaterThan(hits[1].score)
  })

  it('should order hits with equal score by entry ID and field path', async () => {
    const values = [
      createValue('b', 'Rocket', 'Article', 'title'),
      createValue('a', 'Rocket', 'Article', 'subtitle'),
      createValue('a', 'Rocket', 'Article', 'title'),
    ]

    const hits = await createAdapter().search(createRequest('rocket', values))

    expect(hits.map((hit) => `${hit.entryId}/${hit.fieldPath}`)).toEqual([
      'a/subtitle',
      'a/title',
      'b/title',
    ])
  })

  it('should match regardless of case and diacritics', async () => {
    const values = [createValue('a1', 'Café Übersicht')]

    const hits = await createAdapter().search(
      createRequest('CAFE ubersicht', values),
    )

    expect(hits).toHaveLength(1)
  })

  it('should only return hits of requested entry types', async () => {
    const values = [
      createValue('a1', 'Rocket', 'Article'),
      createValue('au1', 'Rocket', 'Author', 'name'),
    ]

    const hits = await createAdapter().search(
      createRequest('rocket', values, { entryTypes: ['Author'] }),
    )

    expect(hits.map((hit) => hit.entryId)).toEqual(['au1'])
  })

  it('should limit the number of hits', async () => {
    const values = ['a1', 'a2', 'a3'].map((id) => createValue(id, 'Rocket'))

    const hits = await createAdapter().search(
      createRequest('rocket', values, { limit: 2 }),
    )

    expect(hits).toHaveLength(2)
  })

  it('should return the same top hits as ranking all matches', async () => {
    const words = ['rocket', 'launch', 'orbit', 'pad', 'crew']
    const values = Array.from({ length: 300 }, (_, i) =>
      createValue(
        `e${i % 97}`,
        // few distinct values, so that many hits have equal scores
        words.slice(0, 1 + (i % words.length)).join(' '),
        'Article',
        `f${i}`,
      ),
    )
    const adapter = createAdapter()

    const allHits = await adapter.search(
      createRequest('rocket crew', values, { limit: values.length }),
    )
    const topHits = await adapter.search(
      createRequest('rocket crew', values, { limit: 7 }),
    )

    expect(allHits).toHaveLength(values.length)
    expect(topHits).toEqual(allHits.slice(0, 7))
  })

  it('should return no hits for a limit below 1', async () => {
    const hits = await createAdapter().search(
      createRequest('rocket', [createValue('a1', 'Rocket')], { limit: 0 }),
    )

    expect(hits).toEqual([])
  })

  it('should return no hits for queries without terms', async () => {
    const request = createRequest('?!', [createValue('a1', 'Rocket')])

    const hits = await createAdapter().search(request)

    expect(hits).toEqual([])
    expect(request.getSearchableFieldValues).not.toHaveBeenCalled()
  })

  it('should retrieve values only once per commit', async () => {
    const adapter = createAdapter()
    const request = createRequest('rocket', [createValue('a1', 'Rocket')])

    await adapter.search(request)
    await adapter.search(request)
    await adapter.search({ ...request, query: 'launch' })

    expect(request.getSearchableFieldValues).toHaveBeenCalledTimes(1)
  })

  it('should retrieve values only once for concurrent requests of a commit', async () => {
    const adapter = createAdapter()
    const request = createRequest('rocket', [createValue('a1', 'Rocket')])

    const results = await Promise.all([
      adapter.search(request),
      adapter.search(request),
    ])

    expect(request.getSearchableFieldValues).toHaveBeenCalledTimes(1)
    expect(results[0]).toEqual(results[1])
  })

  it('should search the values of the requested commit', async () => {
    const adapter = createAdapter()

    await adapter.search(createRequest('rocket', [createValue('a1', 'Rocket')]))
    const hits = await adapter.search(
      createRequest('rocket', [createValue('a2', 'Rocket')], {
        commitHash: 'commit-2',
      }),
    )

    expect(hits.map((hit) => hit.entryId)).toEqual(['a2'])
  })

  it('should evict the index of the least recently used commit', async () => {
    const adapter = createAdapter({ maxIndexes: 2 })
    const values = [createValue('a1', 'Rocket')]
    const requests = ['c1', 'c2', 'c3'].map((commitHash) =>
      createRequest('rocket', values, { commitHash }),
    )

    await adapter.search(requests[0])
    await adapter.search(requests[1])
    // makes c1 most recently used, so that c2 is evicted next
    await adapter.search(requests[0])
    await adapter.search(requests[2])
    await adapter.search(requests[0])
    await adapter.search(requests[1])

    expect(requests[0].getSearchableFieldValues).toHaveBeenCalledTimes(1)
    expect(requests[1].getSearchableFieldValues).toHaveBeenCalledTimes(2)
  })

  it('should retry building an index after a failed retrieval', async () => {
    const adapter = createAdapter()
    const request = createRequest('rocket', [createValue('a1', 'Rocket')])
    ;(request.getSearchableFieldValues as jest.Mock).mockRejectedValueOnce(
      new Error('Unavailable'),
    )

    await expect(adapter.search(request)).rejects.toThrow('Unavailable')
    const hits = await adapter.search(request)

    expect(hits).toHaveLength(1)
  })

  it('should use a custom word analyzer for values and queries', async () => {
    const analyzeWord = (word: string): string[] => [
      word.toLowerCase().replace(/s$/, ''),
    ]
    const values = [createValue('a1', 'Rockets')]

    const hits = await createAdapter({
      analyzeWord,
      prefix: false,
      fuzzy: false,
    }).search(createRequest('rocket', values))

    expect(hits).toHaveLength(1)
  })

  it('should match terms by prefix', async () => {
    const values = [createValue('a1', 'Rocket launch')]

    const hits = await createAdapter().search(createRequest('launc', values))
    // fuzzy matching is disabled as it would also match "launc" to "launch"
    const hitsWithoutPrefix = await createAdapter({
      prefix: false,
      fuzzy: false,
    }).search(createRequest('launc', values))

    expect(hits).toHaveLength(1)
    expect(hitsWithoutPrefix).toEqual([])
  })

  it('should match misspelled terms', async () => {
    const values = [createValue('a1', 'Rocket launch')]

    const hits = await createAdapter().search(createRequest('rockat', values))
    const hitsWithoutFuzzy = await createAdapter({ fuzzy: false }).search(
      createRequest('rockat', values),
    )

    expect(hits).toHaveLength(1)
    expect(hitsWithoutFuzzy).toEqual([])
  })

  it('should rank exact matches higher than prefix matches', async () => {
    const values = [createValue('a1', 'Launcher'), createValue('a2', 'Launch')]

    const hits = await createAdapter().search(createRequest('launch', values))

    expect(hits.map((hit) => hit.entryId)).toEqual(['a2', 'a1'])
  })

  it('should create snippets around prefix matches', async () => {
    const value =
      'Preparations took several weeks. ' +
      'Engineers checked every system twice before the rocket was moved to the pad. ' +
      'The weather was calm and clear on launch day.'

    const hits = await createAdapter({ snippetLength: 40 }).search(
      createRequest('launc', [createValue('a1', value)]),
    )

    expect(hits[0].snippet).toContain('launch')
  })

  it('should return short values as snippet', async () => {
    const hits = await createAdapter().search(
      createRequest('rocket', [createValue('a1', 'Rocket launch')]),
    )

    expect(hits[0].snippet).toBe('Rocket launch')
  })

  it('should return an excerpt around the first match of long values', async () => {
    const value =
      'Preparations took several weeks. ' +
      'Engineers checked every system twice before the rocket was moved to the pad. ' +
      'The weather was calm and clear on launch day.'

    const hits = await createAdapter({ snippetLength: 60 }).search(
      createRequest('rocket', [createValue('a1', value)]),
    )

    const snippet = hits[0].snippet
    expect(snippet).toContain('rocket')
    expect(snippet.startsWith('…')).toBe(true)
    expect(snippet.endsWith('…')).toBe(true)
    // no partial words at excerpt boundaries
    const words = snippet.replace(/…/g, '').split(' ')
    for (const word of words) {
      expect(value.split(/\s/)).toContain(word)
    }
    expect(snippet.replace(/…/g, '').length).toBeLessThanOrEqual(60)
  })

  it.each([
    [{ maxIndexes: 0 }, 'maxIndexes'],
    [{ fuzzy: -1 }, 'fuzzy'],
    [{ snippetLength: 0 }, 'snippetLength'],
  ])('should reject invalid option %j', (options, name) => {
    expect(() => createAdapter(options)).toThrow(SearchAdapterError)
    expect(() => createAdapter(options)).toThrow(`Option "${name}"`)
  })
})
