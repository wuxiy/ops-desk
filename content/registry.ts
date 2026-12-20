import type { Handbook, Topic } from './model.ts'

export type SearchHit = { handbook: Handbook; topic: Topic }

export function searchHandbooks(handbooks: readonly Handbook[], query: string): SearchHit[] {
  const terms = query.toLowerCase().trim().split(/\s+/)
  return handbooks.flatMap(handbook => {
    const handbookText = [
      handbook.id, handbook.version, handbook.title, handbook.family, ...handbook.keywords,
    ].join(' ').toLowerCase()
    return handbook.topics
      .filter(topic => {
        const text = [handbookText, topic.id, topic.title, ...topic.keywords, ...topic.body].join(' ').toLowerCase()
        return terms.every(term => text.includes(term))
      })
      .map(topic => ({ handbook, topic }))
  })
}
