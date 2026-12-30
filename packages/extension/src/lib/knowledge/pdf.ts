/**
 * PDF 文本层提取（P1）
 *
 * 只在控制台页面按需加载 pdfjs-dist（动态 import，不占首屏包体）；
 * 扫描件 / 加密 PDF 没有文本层或无法读取时给出可读中文提示。
 */
export async function extractPdfText(bytes: Uint8Array): Promise<string> {
  try {
    const pdfjs = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as unknown as {
      GlobalWorkerOptions?: { workerSrc: string }
      getDocument: (options: Record<string, unknown>) => { promise: Promise<{ numPages: number; getPage: (n: number) => Promise<{ getTextContent: () => Promise<{ items?: unknown[] }> }>; destroy?: () => Promise<void> }> }
    }
    try {
      const worker = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')) as unknown as { default: string }
      if (pdfjs.GlobalWorkerOptions && worker?.default) pdfjs.GlobalWorkerOptions.workerSrc = worker.default
    } catch {
      // 没有 worker 时退回同线程模式
    }
    const doc = await pdfjs.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true }).promise
    const pages: string[] = []
    const total = Math.min(doc.numPages, 200)
    for (let pageNumber = 1; pageNumber <= total; pageNumber++) {
      const page = await doc.getPage(pageNumber)
      const content = await page.getTextContent()
      const text = (content.items || [])
        .map(item => {
          const record = item as { str?: string; hasEOL?: boolean }
          return typeof record.str === 'string' ? record.str + (record.hasEOL ? '\n' : '') : ''
        })
        .join('')
        .replace(/[ \t]+\n/g, '\n')
        .trim()
      if (text) pages.push(text)
    }
    await doc.destroy?.().catch(() => undefined)
    const result = pages.join('\n\n').trim()
    if (!result) throw new Error('这个 PDF 没有可提取的文字层（可能是扫描件图片），请改用文字版或直接粘贴文本')
    return result
  } catch (error) {
    const message = (error as Error).message || ''
    if (message.includes('没有可提取的文字层')) throw error
    if (/password|encrypted/i.test(message)) throw new Error('PDF 已加密，无法读取文本，请先解除密码保护')
    throw new Error(`PDF 解析失败：${message || '文件可能损坏'}`)
  }
}
