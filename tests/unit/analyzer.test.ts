import { analyzeQuery, analyzeText, foldWord } from '../../src/analyzer.ts'

describe('Analyzer', () => {
  it('should lowercase words and remove diacritics', () => {
    expect(foldWord('Café')).toEqual(['cafe'])
    expect(foldWord('ÜBER')).toEqual(['uber'])
  })

  it('should split text into words with their offsets', () => {
    expect(analyzeText('Rocket-launch, 2026!', foldWord)).toEqual([
      { terms: ['rocket'], start: 0, end: 6 },
      { terms: ['launch'], start: 7, end: 13 },
      { terms: ['2026'], start: 15, end: 19 },
    ])
  })

  it('should keep combining marks as part of words', () => {
    const decomposed = 'Häuser'
    expect(analyzeText(decomposed, foldWord)).toEqual([
      { terms: ['hauser'], start: 0, end: 7 },
    ])
  })

  it('should drop words without terms and support multiple terms per word', () => {
    const analyzeWord = (word: string): string[] =>
      word === 'the' ? [] : word === 'moonbase' ? ['moon', 'base'] : [word]

    expect(analyzeText('the moonbase', analyzeWord)).toEqual([
      { terms: ['moon', 'base'], start: 4, end: 12 },
    ])
  })

  it('should return unique query terms', () => {
    expect(analyzeQuery('Rocket rocket ROCKET launch', foldWord)).toEqual([
      'rocket',
      'launch',
    ])
  })
})
