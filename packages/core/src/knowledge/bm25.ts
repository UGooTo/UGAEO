/**
 * 轻量中文 BM25（零依赖）
 *
 * 中文按字符二元组（bigram）切，英文/数字按词切；不引入分词词典，
 * 对产品名、品牌名这类短词召回稳定，也不增加扩展包体。
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = []
  const matches = (text || '').toLowerCase().match(/[\u4e00-\u9fff]+|[a-z0-9]+/g) || []
  for (const part of matches) {
    if (/^[\u4e00-\u9fff]+$/.test(part)) {
      if (part.length === 1) tokens.push(part)
      else for (let i = 0; i < part.length - 1; i++) tokens.push(part.slice(i, i + 2))
    } else {
      tokens.push(part)
    }
  }
  return tokens
}

export interface Bm25Doc {
  id: string
  text: string
}

export interface Bm25Hit {
  id: string
  score: number
  rank: number
}

export function bm25Rank(query: string, docs: Bm25Doc[]): Bm25Hit[] {
  const queryTokens = tokenize(query)
  if (!queryTokens.length || !docs.length) return []

  const k1 = 1.2
  const b = 0.75
  const analyzed = docs.map(doc => {
    const tokens = tokenize(doc.text)
    const tf = new Map<string, number>()
    for (const token of tokens) tf.set(token, (tf.get(token) || 0) + 1)
    return { id: doc.id, tf, length: tokens.length }
  })
  const avgLen = analyzed.reduce((sum, d) => sum + d.length, 0) / analyzed.length || 1
  const df = new Map<string, number>()
  for (const doc of analyzed) {
    for (const token of new Set(doc.tf.keys())) df.set(token, (df.get(token) || 0) + 1)
  }
  const N = analyzed.length

  const scored = analyzed
    .map(doc => {
      let score = 0
      for (const token of queryTokens) {
        const f = doc.tf.get(token) || 0
        if (!f) continue
        const freq = df.get(token) || 0
        const idf = Math.log(1 + (N - freq + 0.5) / (freq + 0.5))
        score += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + (b * doc.length) / avgLen)))
      }
      return { id: doc.id, score }
    })
    .filter(hit => hit.score > 0)
    .sort((a, b2) => b2.score - a.score)

  return scored.map((hit, index) => ({ ...hit, rank: index + 1 }))
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a?.length || !b?.length || a.length !== b.length) return 0
  let dot = 0
  let na = 0
  let nb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (!na || !nb) return 0
  return dot / (Math.sqrt(na) * Math.sqrt(nb))
}
