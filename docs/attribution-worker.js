/**
 * UG·AEO 归因短链服务（Cloudflare Worker）
 *
 * 部署后提供四个能力：
 *   GET  /l/:code      302 跳到登记过的目标页，并带上 utm_source / utm_campaign
 *   POST /link         登记一条 code → 目标页（需要 x-ugaeo-token）
 *   POST /track        落地页/表单回传事件（允许跨域）
 *   GET  /stats/:code  看一眼这个码被点了多少次
 *
 * 依赖：一个 KV 命名空间，绑定变量名必须是 LINKS
 * 环境变量：UG_TOKEN（登记接口的令牌，自己随便设一串，别外传）
 *
 * 设计取舍：跳转不做鉴权、不查库两次；计数失败也不影响跳转 ——
 * 用户点链接打不开是最坏结果，数据少一条无所谓。
 */

const HOME = 'https://www.ugooto.cn/'

/** 收紧到自己的官网域名，避免被别的站拿去当开放代理 */
const ALLOWED_ORIGINS = ['https://www.ugooto.cn', 'https://ugooto.cn']

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-ugaeo-token',
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const path = url.pathname

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS })
    }

    if (path.startsWith('/l/')) {
      return handleRedirect(env, ctx, decodeURIComponent(path.slice(3)))
    }
    if (path === '/link' && request.method === 'POST') {
      return handleRegister(request, env)
    }
    if (path === '/track' && request.method === 'POST') {
      return handleTrack(request, env)
    }
    if (path.startsWith('/stats/')) {
      return handleStats(env, decodeURIComponent(path.slice(7)))
    }

    return new Response('UG·AEO attribution service', {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8', ...CORS },
    })
  },
}

/** 跳转：查不到码就回官网，绝不 404 */
async function handleRedirect(env, ctx, code) {
  if (!/^[0-9a-z]{4,16}$/i.test(code)) {
    return Response.redirect(HOME + '?utm_source=invalid', 302)
  }

  const record = await env.LINKS.get(`c:${code}`, 'json')
  if (!record || !record.url) {
    return Response.redirect(HOME + '?utm_source=unknown', 302)
  }

  // 计数不阻塞跳转；KV 有写入频率限制，量大时换 D1
  ctx.waitUntil(bump(env, code))

  let target
  try {
    target = new URL(record.url)
  } catch {
    return Response.redirect(HOME, 302)
  }
  target.searchParams.set('utm_source', record.platform || 'unknown')
  target.searchParams.set('utm_campaign', code)

  return new Response(null, {
    status: 302,
    headers: { Location: target.toString(), 'Cache-Control': 'no-store', ...CORS },
  })
}

async function bump(env, code) {
  try {
    const raw = await env.LINKS.get(`n:${code}`)
    const next = (parseInt(raw || '0', 10) || 0) + 1
    await env.LINKS.put(`n:${code}`, String(next))
  } catch {
    // 计数失败无所谓，跳转已经发出去了
  }
}

async function handleRegister(request, env) {
  const token = request.headers.get('x-ugaeo-token') || ''
  if (!env.UG_TOKEN || token !== env.UG_TOKEN) {
    return json({ ok: false, error: '令牌不正确' }, 401)
  }

  let body
  try {
    body = await request.json()
  } catch {
    return json({ ok: false, error: 'body 不是合法 JSON' }, 400)
  }

  const { code, url, platform, contentId } = body || {}
  if (!code || !/^[0-9a-z]{4,16}$/i.test(String(code))) {
    return json({ ok: false, error: 'code 需为 4-16 位字母数字' }, 400)
  }
  let parsed
  try {
    parsed = new URL(String(url))
  } catch {
    return json({ ok: false, error: 'url 不合法' }, 400)
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    return json({ ok: false, error: '只支持 http/https' }, 400)
  }

  await env.LINKS.put(
    `c:${String(code).toLowerCase()}`,
    JSON.stringify({
      url: parsed.toString(),
      platform: platform || null,
      contentId: contentId || null,
      createdAt: Date.now(),
    }),
  )

  return json({ ok: true, code: String(code).toLowerCase() })
}

/**
 * 事件回传
 *
 * 只落「码 + 事件 + 时间 + 来源页」，不存 IP、不存 UA，
 * 少收集一点，落地页那边就不用写隐私声明。
 */
async function handleTrack(request, env) {
  let body
  try {
    body = await request.json()
  } catch {
    return new Response(null, { status: 204, headers: CORS })
  }

  const code = String(body?.code || '').toLowerCase()
  const event = String(body?.event || 'view')
  if (!/^[0-9a-z]{4,16}$/.test(code)) {
    return new Response(null, { status: 204, headers: CORS })
  }

  const origin = request.headers.get('origin') || ''
  if (origin && !ALLOWED_ORIGINS.includes(origin) && !origin.startsWith('https://www.ugooto.cn')) {
    // 不认识的来源照样返回 204，但不记数，避免被刷
    return new Response(null, { status: 204, headers: CORS })
  }

  try {
    const key = `e:${code}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`
    await env.LINKS.put(
      key,
      JSON.stringify({ event, path: body?.meta?.path || null, at: Date.now() }),
      { expirationTtl: 60 * 60 * 24 * 90 },
    )
    const counterKey = `ev:${code}:${event}`
    const raw = await env.LINKS.get(counterKey)
    await env.LINKS.put(counterKey, String((parseInt(raw || '0', 10) || 0) + 1))
  } catch {
    // 记不上就算了，用户已经拿到 204
  }

  return new Response(null, { status: 204, headers: CORS })
}

async function handleStats(env, code) {
  const c = String(code).toLowerCase()
  const [record, clicks, views, forms, inquiries] = await Promise.all([
    env.LINKS.get(`c:${c}`, 'json'),
    env.LINKS.get(`n:${c}`),
    env.LINKS.get(`ev:${c}:view`),
    env.LINKS.get(`ev:${c}:form_submit`),
    env.LINKS.get(`ev:${c}:inquiry`),
  ])

  return json({
    code: c,
    registered: !!record,
    target: record?.url || null,
    platform: record?.platform || null,
    clicks: parseInt(clicks || '0', 10),
    views: parseInt(views || '0', 10),
    formSubmits: parseInt(forms || '0', 10),
    inquiries: parseInt(inquiries || '0', 10),
  })
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', ...CORS },
  })
}
