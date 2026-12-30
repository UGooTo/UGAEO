/**
 * `.ugaeo` 包加密：PBKDF2-SHA256（默认 15 万次）+ AES-GCM 256
 * 只依赖 WebCrypto（浏览器与 Node 20 都内置）。
 */
import { PackageError } from './types'

const DEFAULT_ITERATIONS = 150_000

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i])
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) throw new PackageError('bad_format', '当前环境不支持 WebCrypto，无法加密/解密')
  const baseKey = await subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey'])
  return subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as unknown as BufferSource, iterations },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  )
}

export interface EncryptedPayload {
  cipher: Uint8Array
  kdf: { salt: string; iterations: number; iv: string }
}

export async function encryptText(plain: string, password: string, iterations = DEFAULT_ITERATIONS): Promise<EncryptedPayload> {
  const subtle = globalThis.crypto.subtle
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16))
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, iterations)
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    new TextEncoder().encode(plain)
  )
  return {
    cipher: new Uint8Array(cipherBuffer),
    kdf: { salt: bytesToBase64(salt), iterations, iv: bytesToBase64(iv) },
  }
}

export async function decryptText(cipher: Uint8Array, password: string, kdf: { salt: string; iterations: number; iv: string }): Promise<string> {
  try {
    const subtle = globalThis.crypto.subtle
    const key = await deriveKey(password, base64ToBytes(kdf.salt), kdf.iterations)
    const plainBuffer = await subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(kdf.iv) as unknown as BufferSource },
      key,
      cipher as unknown as BufferSource
    )
    return new TextDecoder().decode(plainBuffer)
  } catch {
    throw new PackageError('bad_password', '口令不正确，无法解密这个包')
  }
}
