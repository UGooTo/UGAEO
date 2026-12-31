import { describe, expect, it } from 'vitest'
import JSZip from 'jszip'
import { buildPackage, computeChecksum, inspectPackage } from '../archive'
import { PackageError } from '../types'

const sections = {
  playbook: {
    items: [{ id: 'pb1', kind: 'expression', text: '疑问式标题更有效', status: 'active', version: 1, evidence: { uses: 1, wins: 2, score: 3, sampleSize: 4 }, createdAt: 1, updatedAt: 2 }],
    policies: [] as never[],
  },
  knowledge: {
    docs: [{ id: 'brand:abc', namespace: 'brand', kind: 'product', title: '产品手册', sourceType: 'paste', contentHash: 'abc', status: 'ready', tags: [], meta: {}, rawText: '正文', createdAt: 1, updatedAt: 2 }],
    brandProfile: { brandName: '鱼骨科技', oneLiner: 'AI 内容获客', audience: [], offerings: [], differentiators: [], proofs: [], faq: [], cta: '', tabooClaims: [], updatedAt: 3 },
  },
  presets: {
    presets: [{ id: 'builtin:article', name: '长文主力', platformIds: ['zhihu'], contentTypes: ['article'], builtin: true, order: 0 }],
    prefs: { hiddenPlatformIds: [], recommendedPresetId: 'builtin:article' },
  },
  projects: {
    projects: [{ id: 'p1', schemaVersion: 1, type: 'article', version: 1, title: '文章一', tags: [], master: { markdown: '正文' }, knowledgeRefs: [], status: 'draft', variants: {}, createdAt: 1, updatedAt: 2 }],
    jobs: [] as never[],
    snapshots: [] as never[],
  },
  leads: { leads: [], reviews: [] as never[] },
}

describe('.ugaeo 包构建与解析', () => {
  it('明文包往返一致，manifest 记 sections 与 excludes', async () => {
    const { bytes, manifest } = await buildPackage({ sections, appVersion: '3.0.0', now: 1234 })
    expect(manifest).toMatchObject({ schema: 'ugaeo.package', schemaVersion: 1, encrypted: false, exportedAt: 1234 })
    expect(manifest.sections).toEqual({ playbook: 1, knowledgeDocs: 1, brandProfile: true, presets: 1, projects: 1, leads: 0, topics: 0 })
    expect(manifest.excludes).toContain('apiKey')
    const inspected = await inspectPackage(bytes)
    expect(inspected.sections.playbook?.items).toHaveLength(1)
    expect(inspected.sections.knowledge?.brandProfile?.brandName).toBe('鱼骨科技')
    expect(inspected.sections.projects?.projects?.[0].title).toBe('文章一')
    expect(inspected.manifest.checksum).toBe(manifest.checksum)
  })

  it('checksum 与文件顺序无关且对内容敏感', async () => {
    const a = await computeChecksum({ 'data/b.json': '{"x":1}', 'data/a.json': '{}' })
    const b = await computeChecksum({ 'data/a.json': '{}', 'data/b.json': '{"x":1}' })
    const c = await computeChecksum({ 'data/a.json': '{}', 'data/b.json': '{"x":2}' })
    expect(a).toBe(b)
    expect(a).not.toBe(c)
  })

  it('内容被改动时校验失败', async () => {
    const { bytes } = await buildPackage({ sections, appVersion: '3.0.0' })
    const zip = await JSZip.loadAsync(bytes)
    zip.file('data/playbook.json', '{"items":[]}')
    const tampered = await zip.generateAsync({ type: 'uint8array' })
    await expect(inspectPackage(tampered)).rejects.toMatchObject({ code: 'bad_checksum' })
  })

  it('加密包：正确口令可解开，错口令与缺口令被拒绝', async () => {
    const { bytes, manifest } = await buildPackage({ sections, appVersion: '3.0.0', password: 'secret-123', iterations: 1000 })
    expect(manifest.encrypted).toBe(true)
    expect(manifest.kdf?.iterations).toBe(1000)
    const zip = await JSZip.loadAsync(bytes)
    expect(zip.file('data/payload.enc')).toBeTruthy()
    expect(zip.file('data/playbook.json')).toBeNull()

    const ok = await inspectPackage(bytes, { password: 'secret-123' })
    expect(ok.sections.projects?.projects).toHaveLength(1)
    await expect(inspectPackage(bytes, { password: 'wrong' })).rejects.toMatchObject({ code: 'bad_password' })
    await expect(inspectPackage(bytes)).rejects.toMatchObject({ code: 'encrypted_required' })
  })

  it('版本过新、坏文件、缺 manifest 给明确错误', async () => {
    const { bytes } = await buildPackage({ sections, appVersion: '3.0.0' })
    const zip = await JSZip.loadAsync(bytes)
    const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'))
    manifest.schemaVersion = 2
    zip.file('manifest.json', JSON.stringify(manifest))
    await expect(inspectPackage(await zip.generateAsync({ type: 'uint8array' }))).rejects.toMatchObject({ code: 'version_too_new' })

    await expect(inspectPackage(new Uint8Array([9, 9, 9]))).rejects.toBeInstanceOf(PackageError)
    const emptyZip = new JSZip()
    emptyZip.file('a.txt', 'x')
    await expect(inspectPackage(await emptyZip.generateAsync({ type: 'uint8array' }))).rejects.toMatchObject({ code: 'bad_schema' })
  })
})
