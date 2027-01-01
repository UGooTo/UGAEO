/**
 * API Key 保险箱
 *
 * 要保证四件事：
 * 1. 密文里不出现明文 Key，口令不对解不开；
 * 2. 重装（local + session 被清空、sync 保留）后，输入口令能把 Key 恢复回来；
 * 3. 解锁状态下改 Key，sync 里的密文跟着更新；锁定状态下不覆盖旧密文；
 * 4. 备份文件只有密文，导入后仍需口令。
 */
import { beforeEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  VAULT_FILE_FORMAT,
  VAULT_STORAGE_KEY,
  createVault,
  decryptVaultEnvelope,
  encryptApiKey,
  getVaultStatus,
  hasVault,
  importVaultEnvelope,
  lockVault,
  parseVaultFile,
  readVaultEnvelope,
  removeVault,
  serializeVaultFile,
  syncVaultIfUnlocked,
  unlockVault,
} from '../src/lib/key-vault'
import { getAISettings, saveAISettings } from '../src/lib/ai-settings'
import { flushVaultSync } from '../src/lib/key-vault'
import { mockSessionStorage, mockStorage, mockSyncStorage } from '../vitest.setup'

const FAST = { iterations: 1000 }
const KEY = 'sk-test-1234567890abcdef'
const PASS = 'vault-pass-2027'

beforeEach(() => {
  mockStorage.aiSettings = undefined
  delete mockStorage.aiSettings
  Object.keys(mockSyncStorage).forEach(key => delete mockSyncStorage[key])
  Object.keys(mockSessionStorage).forEach(key => delete mockSessionStorage[key])
})

describe('加解密', () => {
  it('同一口令能解回原文，密文与文件里都不含明文 Key', async () => {
    const envelope = await encryptApiKey(KEY, PASS, FAST.iterations)
    expect(await decryptVaultEnvelope(envelope, PASS)).toBe(KEY)
    const serialized = JSON.stringify(envelope)
    expect(serialized).not.toContain(KEY)
    expect(envelope.preview).toBe('sk-t••••cdef')
    expect(envelope.kdf).toBe('PBKDF2-SHA256')
    expect(envelope.v).toBe(1)
  })

  it('口令不对时明确报错，不会返回半个 Key', async () => {
    const envelope = await encryptApiKey(KEY, PASS, FAST.iterations)
    await expect(decryptVaultEnvelope(envelope, 'wrong-pass')).rejects.toThrow('口令不正确')
  })
})

describe('创建 / 解锁 / 状态', () => {
  it('没填 Key 或口令太短不能创建', async () => {
    expect((await createVault('', PASS, FAST)).ok).toBe(false)
    const short = await createVault(KEY, '123', FAST)
    expect(short.ok).toBe(false)
    expect(short.ok === false && short.error).toContain('至少 6 位')
    expect(await hasVault()).toBe(false)
  })

  it('创建后 sync 里只有密文，会话处于已解锁', async () => {
    const created = await createVault(KEY, PASS, FAST)
    expect(created.ok).toBe(true)
    const stored = mockSyncStorage[VAULT_STORAGE_KEY] as Record<string, unknown>
    expect(stored).toBeTruthy()
    expect(JSON.stringify(stored)).not.toContain(KEY)
    const status = await getVaultStatus()
    expect(status).toEqual({ exists: true, unlocked: true, preview: 'sk-t••••cdef', updatedAt: expect.any(Number) })
  })

  it('锁定后解锁：口令错不解锁，口令对返回原 Key 并恢复已解锁状态', async () => {
    await createVault(KEY, PASS, FAST)
    await lockVault()
    expect((await getVaultStatus()).unlocked).toBe(false)

    const wrong = await unlockVault('not-the-pass')
    expect(wrong.ok).toBe(false)
    expect((await getVaultStatus()).unlocked).toBe(false)

    const right = await unlockVault(PASS)
    expect(right).toEqual({ ok: true, apiKey: KEY })
    expect((await getVaultStatus()).unlocked).toBe(true)
  })

  it('关闭保险箱会清掉密文与会话口令，但不碰本机 aiSettings', async () => {
    await saveAISettings({ apiKey: KEY, enabled: true })
    await createVault(KEY, PASS, FAST)
    expect(await removeVault()).toBe(true)
    expect(await hasVault()).toBe(false)
    expect(mockSyncStorage[VAULT_STORAGE_KEY]).toBeUndefined()
    expect((await getAISettings()).apiKey).toBe(KEY)
  })
})

describe('重装 / 升级场景', () => {
  it('模拟重装：local 与 session 被清空、sync 保留，输入口令即可恢复 Key', async () => {
    await saveAISettings({ apiKey: KEY, enabled: true })
    await createVault(KEY, PASS, FAST)

    // 模拟「移除扩展后重装」：local 与 session（内存）全部丢失，只有 sync 里的密文还在
    Object.keys(mockStorage).forEach(key => delete mockStorage[key])
    Object.keys(mockSessionStorage).forEach(key => delete mockSessionStorage[key])

    expect((await getAISettings()).apiKey).toBe('')
    expect(await hasVault()).toBe(true)
    expect((await getVaultStatus()).unlocked).toBe(false)

    const unlocked = await unlockVault(PASS)
    expect(unlocked).toEqual({ ok: true, apiKey: KEY })
    if (unlocked.ok) await saveAISettings({ apiKey: unlocked.apiKey, enabled: true })
    expect((await getAISettings()).apiKey).toBe(KEY)
    expect((await getAISettings()).enabled).toBe(true)
  })

  it('模拟覆盖升级：local、session、sync 都还在，什么都不用做', async () => {
    await saveAISettings({ apiKey: KEY, enabled: true })
    await createVault(KEY, PASS, FAST)
    // 升级（重新加载）不会清 storage：这里只确认 Key 与保险箱都在
    expect((await getAISettings()).apiKey).toBe(KEY)
    expect(await hasVault()).toBe(true)
    expect((await getVaultStatus()).unlocked).toBe(true)
  })

  it('解锁状态下改 Key，密文同步更新；锁定状态下改 Key 不会覆盖密文', async () => {
    await createVault(KEY, PASS, FAST)

    const synced = await syncVaultIfUnlocked('sk-new-key-000000000000')
    expect(synced).toBe('synced')
    const envelope = await readVaultEnvelope()
    expect(envelope && (await decryptVaultEnvelope(envelope, PASS))).toBe('sk-new-key-000000000000')

    // 同一把 Key 不重复写
    expect(await syncVaultIfUnlocked('sk-new-key-000000000000')).toBe('same')

    // 锁定后改 Key 不覆盖
    await lockVault()
    const before = JSON.stringify(await readVaultEnvelope())
    expect(await syncVaultIfUnlocked('sk-another-key-999999999')).toBe('locked')
    expect(JSON.stringify(await readVaultEnvelope())).toBe(before)
  })

  it('保存 aiSettings 里的 Key 会触发防抖同步，flush 后密文就是新 Key', async () => {
    await createVault(KEY, PASS, FAST)
    await saveAISettings({ apiKey: 'sk-updated-key-1234567890' })
    await flushVaultSync()
    const envelope = await readVaultEnvelope()
    expect(envelope && (await decryptVaultEnvelope(envelope, PASS))).toBe('sk-updated-key-1234567890')
  })
})

describe('备份文件', () => {
  it('导出文件只含密文；导入到空设备后仍需口令解锁', async () => {
    await createVault(KEY, PASS, FAST)
    const envelope = await readVaultEnvelope()
    expect(envelope).toBeTruthy()
    const text = serializeVaultFile(envelope!)
    expect(text).not.toContain(KEY)
    expect(JSON.parse(text).format).toBe(VAULT_FILE_FORMAT)
    expect(parseVaultFile(text)?.cipher).toBe(envelope!.cipher)

    // 换一台设备：清空 sync / local / session
    Object.keys(mockSyncStorage).forEach(key => delete mockSyncStorage[key])
    Object.keys(mockStorage).forEach(key => delete mockStorage[key])
    Object.keys(mockSessionStorage).forEach(key => delete mockSessionStorage[key])
    expect(await hasVault()).toBe(false)

    const imported = await importVaultEnvelope(text)
    expect(imported.ok).toBe(true)
    expect((await getVaultStatus()).unlocked).toBe(false)
    const unlocked = await unlockVault(PASS)
    expect(unlocked).toEqual({ ok: true, apiKey: KEY })
  })

  it('非保险箱文件会被拒绝', async () => {
    expect(parseVaultFile('{"format":"something-else"}')).toBeNull()
    expect(parseVaultFile('not json')).toBeNull()
    const result = await importVaultEnvelope('{"hello":"world"}')
    expect(result.ok).toBe(false)
  })
})

describe('扩展 ID 固定（升级不换身份，本地数据才能留住）', () => {
  it('manifest.key 推导出的扩展 ID 始终是 eejeckifacnncahjnbhnnpgmhcpbgdlb', () => {
    const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8')) as {
      key?: string
    }
    expect(typeof manifest.key).toBe('string')
    const digest = createHash('sha256').update(Buffer.from(manifest.key!, 'base64')).digest().subarray(0, 16)
    const alphabet = 'abcdefghijklmnop'
    let id = ''
    for (const byte of digest) id += alphabet[byte >> 4] + alphabet[byte & 0x0f]
    expect(id).toBe('eejeckifacnncahjnbhnnpgmhcpbgdlb')
  })
})
