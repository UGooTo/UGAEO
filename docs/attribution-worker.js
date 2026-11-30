/**
 * UG·AEO 归因短链服务（Cloudflare Worker）
 *
 * 部署在 api.ugooto-ai.com 所在的账号下，单独用一个子域：go.ugooto-ai.com
 * 注意：官网 www.ugooto.cn 在阿里云、不经过 Cloudflare，所以本 Worker 不做 HTML 注入，
 * 埋点脚本由官网自己引一行（见 docs/落地页埋点-部署.md）。
 *
 * 接口：
 *   GET  /l/:code       302 跳转 + 记点击（无需鉴权，本来就是给读者点的）
 *   GET  /t.js          埋点脚本（官网引这一行即可）
 *   POST /link          登记 code → 落地页（需要令牌）
 *   POST /purge         删除一个 code（需要令牌，清理测试数据用）
 *   GET  /stats/:code   看数据（需要令牌，避免别人看你的经营数据）
 *   POST /track         事件回传（无需鉴权，但只认真实来源）
 *
 * 安全模型（重要）：
 *   1. 落地页白名单：令牌即使泄露，也只能往自己站点登记，做不成开放重定向；
 *   2. 令牌支持多个（env.UG_TOKENS 逗号分隔），将来可以一人一码、单独吊销；
 *   3. 登记按令牌限流，防止被刷爆 KV 写入额度。
 *
 * 环境变量：UG_TOKENS（逗号分隔，推荐）；兼容旧的单个 UG_TOKEN
 * KV 绑定：LINKS
 */

const HOME = 'https://www.ugooto.cn/'

/** 允许事件回传的来源（官网） */
const ALLOWED_ORIGINS = ['https://www.ugooto.cn', 'https://ugooto.cn']

/**
 * 落地页白名单
 *
 * 整套设计里最关键的一道闸：短链只允许跳到自己的站。
 * 没有它，令牌一泄露就会被拿去做开放重定向（钓鱼、SEO 垃圾链）；
 * 有它，最坏结果是被塞几条脏数据，一条 /purge 就能删掉。
 */
const ALLOWED_TARGET_HOSTS = ['www.ugooto.cn', 'ugooto.cn']

/** 埋点脚本对外路径 */
const TRACK_PATH = '/t.js'

/** 每个令牌每分钟最多登记多少次（防刷 KV 写入） */
const RATE_LIMIT_PER_MIN = 60

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-ugaeo-token',
}

/**
 * 埋点脚本
 *
 * 做四件事：取码存 Cookie → 每会话记一次 view → 表单补 attr_code → 感谢页记 inquiry。
 * 不用反引号和 ${}，整段会被当成字符串返回。
 */
const TRACK_JS =
  '(function(){try{' +
  'var q=new URLSearchParams(location.search);' +
  'var code=q.get("code")||q.get("utm_campaign")||"";' +
  'var m=document.cookie.match(/(?:^|;\\s*)ugc=([^;]+)/);' +
  'if(!code&&m){code=decodeURIComponent(m[1]);}' +
  'if(!code){return;}' +
  'code=String(code).toLowerCase();' +
  'try{document.cookie="ugc="+code+";path=/;max-age=2592000;SameSite=Lax";}catch(e){}' +
  'window.__ugaeo={code:code};' +
  'var send=function(ev){try{' +
  'var body=JSON.stringify({code:code,event:ev,meta:{path:location.pathname}});' +
  'if(navigator.sendBeacon){navigator.sendBeacon("https://go.ugooto-ai.com/track",new Blob([body],{type:"text/plain;charset=UTF-8"}));}' +
  'else{fetch("https://go.ugooto-ai.com/track",{method:"POST",headers:{"content-type":"text/plain;charset=UTF-8"},body:body,keepalive:true});}' +
  '}catch(e){}};' +
  'var k="ugaeo_view_"+code;' +
  'try{if(!sessionStorage.getItem(k)){sessionStorage.setItem(k,"1");send("view");}}catch(e){send("view");}' +
  'document.addEventListener("submit",function(e){try{' +
  'var f=e.target;if(!f||f.tagName!=="FORM"){return;}' +
  'if(f.querySelector(\'input[name="attr_code"]\')){return;}' +
  'var i=document.createElement("input");i.type="hidden";i.name="attr_code";i.value=code;f.appendChild(i);' +
  '}catch(err){}},true);' +
  'if(/thank|success|wancheng|chenggong/i.test(location.pathname)){send("inquiry");}' +
  '}catch(e){}})();'

function tokenList(env) {
  const raw = (env && env.UG_TOKENS) || ''
  const list = String(raw)
    .split(',')
    .map(item => item.trim())
    .filter(Boolean)
  if (list.length) return list
  return env && env.UG_TOKEN ? [String(env.UG_TOKEN).trim()] : []
}

function requestToken(request, url) {
  return request.headers.get('x-ugaeo-token') || url.searchParams.get('token') || ''
}

function authorized(request, url, env) {
  const token = requestToken(request, url)
  if (!token) return false
  return tokenList(env).includes(token)
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const path = url.pathname

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS })
    }

    if (path === TRACK_PATH) return trackScript()
    if (path.startsWith('/l/')) {
      return handleRedirect(env, ctx, decodeURIComponent(path.slice(3)))
    }
    if (path === '/link' && request.method === 'POST') {
      return handleRegister(request, url, env)
    }
    if (path === '/purge' && request.method === 'POST') {
      return handlePurge(request, url, env)
    }
    if (path.startsWith('/stats/')) {
      return handleStats(request, url, env, decodeURIComponent(path.slice(7)))
    }
    if (path === '/track' && request.method === 'POST') {
      return handleTrack(request, env)
    }

    return new Response('UG·AEO attribution service', {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8', ...CORS },
    })
  },
}

function trackScript() {
  return new Response(TRACK_JS, {
    headers: {
      'content-type': 'application/javascript; charset=utf-8',
      // 脚本改动要尽快生效，5 分钟缓存即可
      'cache-control': 'public, max-age=300',
      'access-control-allow-origin': '*',
    },
  })
}

/** 跳转：查不到码就回官网，绝不 404 */
async function handleRedirect(env, ctx, code) {
  if (!/^[0-9a-z]{4,16}$/i.test(code)) {
    return Response.redirect(`${HOME}?utm_source=invalid`, 302)
  }

  const record = await env.LINKS.get(`c:${code}`, 'json')
  if (!record || !record.url) {
    return Response.redirect(`${HOME}?utm_source=unknown`, 302)
  }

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
    await env.LINKS.put(`n:${code}`, String((parseInt(raw || '0', 10) || 0) + 1))
  } catch {
    // 计数失败不影响跳转
  }
}

async function handleRegister(request, url, env) {
  if (!authorized(request, url, env)) {
    return json({ ok: false, error: '令牌不正确' }, 401)
  }
  if (!(await allowRate(env, requestToken(request, url)))) {
    return json({ ok: false, error: '登记太频繁，稍后再试' }, 429)
  }

  let body
  try {
    body = await request.json()
  } catch {
    return json({ ok: false, error: 'body 不是合法 JSON' }, 400)
  }

  const { code, url: target, platform, contentId } = body || {}
  if (!code || !/^[0-9a-z]{4,16}$/i.test(String(code))) {
    return json({ ok: false, error: 'code 需为 4-16 位字母数字' }, 400)
  }

  let parsed
  try {
    parsed = new URL(String(target))
  } catch {
    return json({ ok: false, error: 'url 不合法' }, 400)
  }
  if (!/^https?:$/.test(parsed.protocol) || !ALLOWED_TARGET_HOSTS.includes(parsed.hostname)) {
    return json({ ok: false, error: `只允许跳转到 ${ALLOWED_TARGET_HOSTS.join(' / ')}` }, 400)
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

/** 粗粒度限流：同一令牌每分钟最多 N 次登记 */
async function allowRate(env, token) {
  try {
    const minute = Math.floor(Date.now() / 60000)
    const key = `rl:${token.slice(-8)}:${minute}`
    const current = parseInt((await env.LINKS.get(key)) || '0', 10) || 0
    if (current >= RATE_LIMIT_PER_MIN) return false
    await env.LINKS.put(key, String(current + 1), { expirationTtl: 120 })
    return true
  } catch {
    // 限流器自己挂了就放行，别挡业务
    return true
  }
}

/** 删除一个 code（连同计数），用于清理测试数据 */
async function handlePurge(request, url, env) {
  if (!authorized(request, url, env)) {
    return json({ ok: false, error: '令牌不正确' }, 401)
  }

  let body
  try {
    body = await request.json()
  } catch {
    return json({ ok: false, error: 'body 不是合法 JSON' }, 400)
  }

  const code = String(body?.code || '').toLowerCase()
  if (!/^[0-9a-z]{4,16}$/.test(code)) {
    return json({ ok: false, error: 'code 不合法' }, 400)
  }

  await Promise.all([
    env.LINKS.delete(`c:${code}`),
    env.LINKS.delete(`n:${code}`),
    env.LINKS.delete(`ev:${code}:view`),
    env.LINKS.delete(`ev:${code}:click`),
    env.LINKS.delete(`ev:${code}:form_submit`),
    env.LINKS.delete(`ev:${code}:inquiry`),
  ])

  return json({ ok: true, purged: code })
}

/**
 * 事件回传
 *
 * 不存 IP、不存 UA，只留「码 + 事件 + 路径 + 时间」，落地页不用写隐私声明。
 * 来源不在白名单的请求照样 204，但不记数 —— 让刷子拿不到反馈。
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
  const sameSite = !origin || ALLOWED_ORIGINS.some(item => origin === item || origin.endsWith('.ugooto.cn'))

  if (sameSite) {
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
  }

  return new Response(null, { status: 204, headers: CORS })
}

async function handleStats(request, url, env, code) {
  if (!authorized(request, url, env)) {
    return json({ ok: false, error: '令牌不正确' }, 401)
  }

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
