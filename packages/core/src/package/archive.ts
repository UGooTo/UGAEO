/**
 * `.ugaeo` 包构建与解析（纯函数，core 可单测）
 *
 * checksum 定义：把 data/ 下所有明文 JSON 按路径字典序排序，
 * 依次拼接 `path + "\n" + 内容 + "\n"`，对 UTF-8 字节做 sha256（十六进制）。
 * 加密包的 checksum 仍按明文算，便于解密后再校验完整性。
 */
import JSZip from 'jszip'
import { z } from 'zod'
import { PackageError, type InspectedPackage, type PackageManifest, type PackageSections } from './types'
import { decryptText, encryptText } from './crypto'

const SECTION_FILES: Array<{ file: string; key: keyof PackageSections }> = [
  { file: 'data/playbook.json', key: 'playbook' },
  { file: 'data/knowledge.json', key: 'knowledge' },
  { file: 'data/presets.json', key: 'presets' },
  { file: 'data/projects.json', key: 'projects' },
  { file: 'data/leads.json', key: 'leads' },
  { file: 'data/topics.json', key: 'topics' },
]

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes as unknown as BufferSource)
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

export async function computeChecksum(files: Record<string, string>): Promise<string> {
  const encoder = new TextEncoder()
  const keys = Object.keys(files).sort()
  let joined = ''
  for (const key of keys) joined += `${key}\n${files[key]}\n`
  return sha256HexBytes(encoder.encode(joined))
}

const manifestSchema = z.object({
  schema: z.literal('ugaeo.package'),
  schemaVersion: z.number().int().positive(),
  exportedAt: z.number(),
  appVersion: z.string(),
  encrypted: z.boolean(),
  checksum: z.string(),
  sections: z.object({
    playbook: z.number(),
    knowledgeDocs: z.number(),
    brandProfile: z.boolean(),
    presets: z.number(),
    projects: z.number(),
    leads: z.number(),
    topics: z.number().optional(),
  }),
  excludes: z.array(z.string()),
  kdf: z.object({ salt: z.string(), iterations: z.number(), iv: z.string() }).optional(),
})

export interface BuildPackageInput {
  sections: PackageSections
  appVersion: string
  now?: number
  /** 传口令则加密整个数据段（AES-GCM 256） */
  password?: string
  /** 测试可降低迭代次数；默认 15 万次 */
  iterations?: number
  excludes?: string[]
}

function sectionCounts(sections: PackageSections): PackageManifest['sections'] {
  const playbook = sections.playbook
  const knowledge = sections.knowledge
  const presets = sections.presets
  const projects = sections.projects
  const leads = sections.leads
  const topics = sections.topics
  return {
    playbook: playbook?.items?.length || 0,
    knowledgeDocs: knowledge?.docs?.length || 0,
    brandProfile: !!knowledge?.brandProfile,
    presets: presets?.presets?.length || 0,
    projects: projects?.projects?.length || 0,
    leads: leads?.leads?.length || 0,
    topics: (topics?.ideas?.length || 0) + (topics?.templates?.length || 0),
  }
}

export async function buildPackage(input: BuildPackageInput): Promise<{ bytes: Uint8Array; manifest: PackageManifest }> {
  const now = input.now ?? Date.now()
  const files: Record<string, string> = {}
  for (const { file, key } of SECTION_FILES) {
    const section = input.sections[key] as Record<string, unknown> | undefined
    if (!section) continue
    // knowledge / presets / projects / leads 为空时不写入；playbook 总是写入
    if (key !== 'playbook') {
      const has = (field: string) => Array.isArray(section[field]) && (section[field] as unknown[]).length > 0
      const hasContent =
        key === 'knowledge'
          ? has('docs') || !!section.brandProfile
          : key === 'presets'
            ? has('presets') || !!section.prefs
            : key === 'projects'
              ? has('projects')
              : key === 'topics'
                ? has('ideas') || has('templates')
                : has('leads') || has('reviews')
      if (!hasContent) continue
    }
    files[file] = JSON.stringify(section)
  }
  if (!files['data/playbook.json']) files['data/playbook.json'] = JSON.stringify({ items: [], policies: [] })
  const checksum = await computeChecksum(files)
  const encrypted = !!input.password

  const manifest: PackageManifest = {
    schema: 'ugaeo.package',
    schemaVersion: 1,
    exportedAt: now,
    appVersion: input.appVersion,
    encrypted,
    checksum,
    sections: sectionCounts(input.sections),
    excludes: input.excludes || ['apiKey', 'accountSession', 'cookies', 'attributionToken'],
  }

  const zip = new JSZip()
  if (encrypted && input.password) {
    const payload = await encryptText(JSON.stringify(files), input.password, input.iterations)
    manifest.kdf = payload.kdf
    zip.file('data/payload.enc', payload.cipher)
  } else {
    for (const [path, content] of Object.entries(files)) zip.file(path, content)
  }
  zip.file('manifest.json', JSON.stringify(manifest, null, 2))
  const bytes = await zip.generateAsync({ type: 'uint8array' })
  return { bytes, manifest }
}

export interface InspectOptions {
  password?: string
}

export async function inspectPackage(bytes: Uint8Array, options: InspectOptions = {}): Promise<InspectedPackage> {
  let zip: JSZip
  try {
    zip = await JSZip.loadAsync(bytes)
  } catch {
    throw new PackageError('bad_format', '不是有效的 .ugaeo 文件（无法解压）')
  }
  const manifestFile = zip.file('manifest.json')
  if (!manifestFile) throw new PackageError('bad_schema', '压缩包里缺少 manifest.json')
  let rawManifest: unknown
  try {
    rawManifest = JSON.parse(await manifestFile.async('string'))
  } catch {
    throw new PackageError('bad_schema', 'manifest.json 不是合法 JSON')
  }
  const parsed = manifestSchema.safeParse(rawManifest)
  if (!parsed.success) throw new PackageError('bad_schema', 'manifest.json 结构不符合 .ugaeo 规范')
  const manifest = parsed.data as PackageManifest
  if (manifest.schemaVersion > 1) {
    throw new PackageError('version_too_new', `这个包来自更新的版本（schemaVersion ${manifest.schemaVersion}），请先升级扩展`)
  }

  let files: Record<string, string>
  if (manifest.encrypted) {
    if (!options.password) throw new PackageError('encrypted_required', '这个包已加密，请输入导出时设置的口令')
    if (!manifest.kdf) throw new PackageError('bad_schema', '加密包缺少 kdf 参数')
    const cipherFile = zip.file('data/payload.enc')
    if (!cipherFile) throw new PackageError('bad_format', '加密包缺少数据段 data/payload.enc')
    const cipher = await cipherFile.async('uint8array')
    const plain = await decryptText(cipher, options.password, manifest.kdf)
    try {
      files = JSON.parse(plain) as Record<string, string>
    } catch {
      throw new PackageError('bad_schema', '解密后的数据不是合法 JSON')
    }
  } else {
    files = {}
    for (const { file } of SECTION_FILES) {
      const entry = zip.file(file)
      if (entry) files[file] = await entry.async('string')
    }
  }

  const checksum = await computeChecksum(files)
  if (checksum !== manifest.checksum) {
    throw new PackageError('bad_checksum', '数据校验失败：文件内容与 manifest 不一致（可能被修改或损坏）')
  }

  const sections: PackageSections = {}
  for (const { file, key } of SECTION_FILES) {
    const content = files[file]
    if (!content) continue
    try {
      ;(sections as Record<string, unknown>)[key] = JSON.parse(content)
    } catch {
      throw new PackageError('bad_schema', `${file} 不是合法 JSON`)
    }
  }
  return { manifest, sections }
}
