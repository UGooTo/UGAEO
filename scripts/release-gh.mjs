#!/usr/bin/env node
/**
 * 发布 GitHub Release 并上传 zip / crx
 *
 * 为什么需要它：扩展里的更新检查读的是 GitHub「最新 Release」（releases/latest），
 * 只 push commit / 打 tag 而不建 Release 的话，更新检查永远只看到旧版本，
 * 「一键更新」按钮也不会出现。发版最后一步必须跑这个脚本（或手动建 Release 并上传资产）。
 *
 * 用法：
 *   1. pnpm version:bump minor / 改好 CHANGELOG
 *   2. pnpm test && pnpm bundle && pnpm crx
 *   3. git commit && git push origin main
 *   4. pnpm release            # 自动创建 / 更新 vX.Y.Z Release 并上传 zip、crx
 *
 * Token：优先读环境变量 GITHUB_TOKEN，否则用本机 git 凭据（git credential fill，host=github.com）。
 * 仓库：默认 UGooTo/UGAEO，可用环境变量 GITHUB_REPO 覆盖。
 */
import { execSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(readFileSync(resolve(root, 'packages/extension/manifest.json'), 'utf8'))
const version = manifest.version
const tag = `v${version}`
const repo = process.env.GITHUB_REPO || 'UGooTo/UGAEO'

function getToken() {
  if (process.env.GITHUB_TOKEN?.trim()) return process.env.GITHUB_TOKEN.trim()
  try {
    const out = execSync('git credential fill', {
      cwd: root,
      input: 'protocol=https\nhost=github.com\n\n',
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const matched = out.match(/^password=(.+)$/m)
    if (matched) return matched[1].trim()
  } catch {
    // fallthrough
  }
  throw new Error('找不到 GitHub token：请设置环境变量 GITHUB_TOKEN，或确认本机 git 凭据能访问 github.com')
}

const token = getToken()
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'X-GitHub-Api-Version': '2022-11-28',
  'User-Agent': 'ugaeo-release-script',
}

async function api(path, init = {}) {
  const response = await fetch(`https://api.github.com${path}`, {
    ...init,
    headers: { ...headers, ...(init.headers || {}) },
  })
  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  return { response, data }
}

/** 从 CHANGELOG 里取当前版本的说明作为 Release body（找不到就给一句默认） */
function releaseBody() {
  try {
    const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n')
    const start = changelog.search(new RegExp(`^###\\s+${tag.replace(/\./g, '\\.')}\\b`, 'm'))
    if (start >= 0) {
      const rest = changelog.slice(start)
      const nextHeading = rest.slice(3).search(/^#{2,3}\s+/m)
      const section = (nextHeading >= 0 ? rest.slice(0, nextHeading + 3) : rest).trim()
      if (section.length > 8000) return `${section.slice(0, 8000)}…`
      return section
    }
  } catch {
    // ignore
  }
  return `${tag} 发布。\n\n资产：\`ugaeo-${tag}.zip\`（解压安装 / 设置页一键原地更新）、\`ugaeo-${tag}.crx\`。`
}

function releaseTitle() {
  try {
    const changelog = readFileSync(resolve(root, 'CHANGELOG.md'), 'utf8').replace(/\r\n/g, '\n')
    const line = changelog.split('\n').find(item => item.startsWith(`### ${tag} `))
    const title = line?.replace(/^###\s+/, '').replace(new RegExp(`^${tag.replace(/\./g, '\\.')}\\s*`), '').replace(/（[^）]*）$/, '').trim()
    return title ? `${tag} · ${title.slice(0, 80)}` : tag
  } catch {
    return tag
  }
}

async function main() {
  const assets = [
    { name: `ugaeo-${tag}.zip`, path: resolve(root, `ugaeo-${tag}.zip`), type: 'application/zip' },
    { name: `ugaeo-${tag}.crx`, path: resolve(root, `ugaeo-${tag}.crx`), type: 'application/octet-stream' },
  ]
  for (const asset of assets) {
    if (!existsSync(asset.path)) {
      throw new Error(`缺少资产 ${asset.name}：请先执行 pnpm bundle && pnpm crx`)
    }
  }

  const body = releaseBody()
  const name = releaseTitle()

  // 1. 已有同 tag Release 就更新说明，没有就创建
  let { response: existing, data: release } = await api(`/repos/${repo}/releases/tags/${tag}`)
  if (existing.status === 404) {
    const created = await api(`/repos/${repo}/releases`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tag_name: tag, target_commitish: 'main', name, body, draft: false, prerelease: false }),
    })
    if (!created.response.ok) {
      throw new Error(`创建 Release 失败（HTTP ${created.response.status}）：${JSON.stringify(created.data).slice(0, 300)}`)
    }
    release = created.data
    console.log(`[release] 已创建 ${tag}：${release.html_url}`)
  } else if (existing.ok) {
    const updated = await api(`/repos/${repo}/releases/${release.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, body }),
    })
    if (updated.response.ok) release = updated.data
    console.log(`[release] 已存在 ${tag}，已更新说明：${release.html_url}`)
  } else {
    throw new Error(`查询 Release 失败（HTTP ${existing.status}）：${JSON.stringify(release).slice(0, 300)}`)
  }

  // 2. 上传缺失的资产（同名已有则跳过）
  const have = new Set((release.assets || []).map(asset => asset.name))
  for (const asset of assets) {
    if (have.has(asset.name)) {
      console.log(`[release] 资产已存在，跳过：${asset.name}`)
      continue
    }
    const bytes = readFileSync(asset.path)
    const uploaded = await fetch(
      `https://uploads.github.com/repos/${repo}/releases/${release.id}/assets?name=${encodeURIComponent(asset.name)}`,
      {
        method: 'POST',
        headers: { ...headers, 'Content-Type': asset.type, 'Content-Length': String(bytes.length) },
        body: bytes,
      }
    )
    if (!uploaded.ok) {
      throw new Error(`上传 ${asset.name} 失败（HTTP ${uploaded.status}）：${(await uploaded.text()).slice(0, 300)}`)
    }
    console.log(`[release] 已上传 ${asset.name}（${(bytes.length / 1024).toFixed(0)} KB）`)
  }

  console.log(`[release] 完成：https://github.com/${repo}/releases/tag/${tag}`)
  console.log('[release] 扩展内「设置 → 版本更新」会在下次检查时看到这一版。')
}

main().catch(error => {
  console.error(`[release] ${error.message || error}`)
  process.exit(1)
})
