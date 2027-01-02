/**
 * 原地更新（GitHub Release zip → 授权目录覆盖 → reload）
 *
 * 保证：版本 / 扩展 ID 校验不过一律中止；路径穿越拒绝；嵌套目录能正确写入；
 * 只覆盖文件、不改扩展目录结构，所以扩展 ID 不变、本地数据保留。
 */
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import JSZip from 'jszip'
import {
  extractUpdateZip,
  inspectUpdatePackage,
  validateExtensionDirectory,
  writeEntriesToDirectory,
  type DirHandleLike,
  type FileHandleLike,
  type WritableLike,
} from '../src/lib/updater'

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

const KEY = 'MIIB-TEST-KEY'

async function buildZip(files: Record<string, string>): Promise<Uint8Array> {
  const zip = new JSZip()
  for (const [path, content] of Object.entries(files)) zip.file(path, content)
  return zip.generateAsync({ type: 'uint8array' })
}

function manifest(version: string, key = KEY): string {
  return JSON.stringify({ manifest_version: 3, name: 'UG·AEO', version, key })
}

function makeFakeDir(initial: Record<string, string> = {}): {
  dir: DirHandleLike
  files: Record<string, string>
} {
  const files: Record<string, string> = { ...initial }
  const makeDirHandle = (prefix: string): DirHandleLike => ({
    name: prefix || 'ugaeo',
    async getFileHandle(name) {
      const path = prefix ? `${prefix}/${name}` : name
      const handle: FileHandleLike = {
        async getFile() {
          const content = files[path]
          if (content === undefined) throw new Error('not found')
          return { text: async () => content } as unknown as File
        },
        async createWritable(): Promise<WritableLike> {
          let buffer = ''
          return {
            async write(data) {
              if (typeof data === 'string') buffer += data
              else if (data instanceof Blob) buffer += await data.text()
              else buffer += new TextDecoder().decode(data as Uint8Array)
            },
            async close() {
              files[path] = buffer
            },
          }
        },
      }
      return handle
    },
    async getDirectoryHandle(name) {
      const path = prefix ? `${prefix}/${name}` : name
      return makeDirHandle(path)
    },
  })
  return { dir: makeDirHandle(''), files }
}

describe('更新包解析与校验', () => {
  it('解压 zip 并校验版本 / key 一致后通过', async () => {
    const bytes = await buildZip({
      'manifest.json': manifest('2.19.0'),
      'assets/app.js': 'console.log(1)',
      'src/popup/index.html': '<html></html>',
    })
    const entries = await extractUpdateZip(bytes)
    expect(entries.map(e => e.path).sort()).toEqual(['assets/app.js', 'manifest.json', 'src/popup/index.html'])
    const pkg = inspectUpdatePackage(entries, KEY, '2.19.0')
    expect(pkg).toEqual({ version: '2.19.0', name: 'UG·AEO' })
  })

  it('扩展 ID（manifest.key）不一致时中止', async () => {
    const entries = await extractUpdateZip(await buildZip({ 'manifest.json': manifest('2.19.0', 'OTHER-KEY') }))
    expect(() => inspectUpdatePackage(entries, KEY, '2.19.0')).toThrow('manifest.key 不一致')
  })

  it('更新包版本与 Release 标注不一致时中止', async () => {
    const entries = await extractUpdateZip(await buildZip({ 'manifest.json': manifest('2.18.0') }))
    expect(() => inspectUpdatePackage(entries, KEY, '2.19.0')).toThrow('版本（v2.18.0）与 Release 标注（v2.19.0）不一致')
  })

  it('缺少根目录 manifest.json 时中止', async () => {
    const entries = await extractUpdateZip(await buildZip({ 'readme.txt': 'hi' }))
    expect(() => inspectUpdatePackage(entries, KEY, '2.19.0')).toThrow('没有根目录 manifest.json')
  })

  it('路径穿越被拦截或归一化为安全相对路径', async () => {
    let bytes: Uint8Array
    try {
      bytes = await buildZip({ '../evil.txt': 'x' })
    } catch {
      // JSZip 直接拒绝 .. 路径，同样安全
      return
    }
    try {
      const entries = await extractUpdateZip(bytes)
      for (const entry of entries) {
        expect(entry.path.includes('..')).toBe(false)
        expect(entry.path.startsWith('/')).toBe(false)
      }
    } catch (error) {
      expect((error as Error).message).toContain('非法路径')
    }
  })

  it('目录校验只接受本扩展安装目录', async () => {
    const good = makeFakeDir({ 'manifest.json': manifest('2.18.0') })
    await expect(validateExtensionDirectory(good.dir, KEY)).resolves.toEqual({ name: 'UG·AEO', version: '2.18.0' })

    const wrong = makeFakeDir({ 'manifest.json': manifest('2.18.0', 'OTHER') })
    await expect(validateExtensionDirectory(wrong.dir, KEY)).rejects.toThrow('不是本扩展的安装目录')

    const empty = makeFakeDir({})
    await expect(validateExtensionDirectory(empty.dir, KEY)).rejects.toThrow('没有 manifest.json')
  })
})

describe('覆盖写入目录', () => {
  it('按相对路径创建子目录并覆盖同名文件，保留目录里其它旧文件', async () => {
    const { dir, files } = makeFakeDir({ 'manifest.json': manifest('2.18.0'), 'old.txt': 'keep' })
    const entries = [
      { path: 'manifest.json', data: new TextEncoder().encode(manifest('2.19.0')) },
      { path: 'assets/app.js', data: new TextEncoder().encode('new-js') },
      { path: 'src/popup/index.html', data: new TextEncoder().encode('<html>new</html>') },
    ]
    const progress: Array<[number, number]> = []
    await writeEntriesToDirectory(dir, entries, (done, total) => progress.push([done, total]))
    expect(files['manifest.json']).toContain('2.19.0')
    expect(files['assets/app.js']).toBe('new-js')
    expect(files['src/popup/index.html']).toBe('<html>new</html>')
    expect(files['old.txt']).toBe('keep')
    expect(progress).toEqual([[1, 3], [2, 3], [3, 3]])
  })
})

describe('更新面板接线（静态守卫）', () => {
  it('设置页有「版本更新」标签与 UpdatePanel，更新提示可直达', () => {
    const settings = read('../src/console/pages/Settings.tsx')
    const notice = read('../src/console/components/UpdateNotice.tsx')
    const panel = read('../src/console/components/UpdatePanel.tsx')
    expect(settings).toContain("id: 'update', label: '版本更新'")
    expect(settings).toContain("tab === 'update' && <UpdatePanel />")
    expect(notice).toContain('/settings?tab=update')
    expect(panel).toContain('一键原地更新')
    expect(panel).toContain('选择扩展安装目录')
    expect(panel).toContain('chrome.runtime.reload()')
    expect(panel).toContain('所有本地内容、知识库、AI Key 与操作暂存都会保留')
  })

  it('更新设置支持 autoUpdate，且更新服务说明与实现一致', () => {
    const service = read('../src/background/update-service.ts')
    const index = read('../src/background/index.ts')
    expect(service).toContain('autoUpdate?: boolean')
    expect(index).toContain('autoUpdate?: boolean')
    expect(service).toContain('设置 → 版本更新')
  })

  it('本机版本高于最新 Release 时明确提示（不误报「已是最新」），并保留发版脚本', () => {
    const panel = read('../src/console/components/UpdatePanel.tsx')
    const pkg = read('../../../package.json')
    const script = read('../../../scripts/release-gh.mjs')
    expect(panel).toContain('isNewerVersion(current, latest)')
    expect(panel).toContain('本机版本高于 GitHub 最新 Release')
    expect(pkg).toContain('"release": "node scripts/release-gh.mjs"')
    expect(script).toContain('/releases/tags/')
    expect(script).toContain('uploads.github.com')
  })
})
