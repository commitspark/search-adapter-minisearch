type CommitHash = string

export interface IndexCache<Index> {
  getIndex: (
    commitHash: CommitHash,
    buildIndex: () => Promise<Index>,
  ) => Promise<Index>
}

// Keeps the indexes of the most recently used commits. Concurrent requests for a commit without index share a single
// index build.
export const createIndexCache = <Index>(
  maxIndexes: number,
): IndexCache<Index> => {
  const indexes = new Map<CommitHash, Index>()
  const inflightIndexes = new Map<CommitHash, Promise<Index>>()

  // intentionally not async so that the same in-flight promise is returned to all callers
  const getIndex = (
    commitHash: CommitHash,
    buildIndex: () => Promise<Index>,
  ): Promise<Index> => {
    const index = indexes.get(commitHash)
    if (index !== undefined) {
      // move map key back to end of list (newest)
      indexes.delete(commitHash)
      indexes.set(commitHash, index)
      return Promise.resolve(index)
    }

    const inflightIndex = inflightIndexes.get(commitHash)
    if (inflightIndex !== undefined) {
      return inflightIndex
    }

    const indexPromise = buildIndex()
      .then((builtIndex) => {
        indexes.set(commitHash, builtIndex)
        if (indexes.size > maxIndexes) {
          // get first map key (oldest)
          const oldestKey = indexes.keys().next().value as CommitHash
          indexes.delete(oldestKey)
        }
        return builtIndex
      })
      .finally(() => inflightIndexes.delete(commitHash))
    inflightIndexes.set(commitHash, indexPromise)

    return indexPromise
  }

  return { getIndex }
}
