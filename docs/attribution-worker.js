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

/**
 * 需要注入埋点的站点
 *
 * 站点源码改不了也没关系：把 Worker 路由挂到这两个主机上，
 * 返回 HTML 时在 </head> 前插一段脚本，效果等同于「改了站点代码」。
 */
const INJECT_HOSTS = ['www.ugooto.cn', 'ugooto.cn']

/**
 * 埋点脚本（内联注入，不额外发请求）
 *
 * 做四件事：
 * 1. 从 ?code / ?utm_campaign / Cookie 里取归因码，存 30 天；
 * 2. 每个会话回传一次 view（用 sessionStorage 去重，刷新不重复计）；
 * 3. 页面里所有原生表单提交时自动补一个 attr_code 隐藏字段；
 * 4. 落在感谢页/成功页时自动补一条 inquiry。
 *
 * 注意：这里不用反引号和 ${}，整段会被当成字符串塞进 HTML。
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

/** 埋点脚本对外路径（同源，兼容严格的 CSP script-src 'self'） */
const TRACK_PATH = '/__ugaeo/t.js'

/**
 * 给 HTML 响应注入埋点脚本；非 HTML 原样放行
 *
 * 注意：这个函数挂在用户官网的流量上，任何一步出错都必须让页面照常返回 ——
 * 宁可少记一次，也不能因为统计脚本把站点搞白屏。
 */
async function inject(request) {
  const response = await fetch(request)
  const type = response.headers.get('content-type') || ''
  if (!type.includes('text/html') || request.method !== 'GET') return response

  const copy = response.clone()
  try {
    return await new HTMLRewriter()
      .on('head', {
        element(el) {
          el.append(`<script src="${TRACK_PATH}" defer></script>`, { html: true })
        },
      })
      .transform(copy)
  } catch {
    return response
  }
}

function trackScript() {
  return new Response(TRACK_JS, {
    headers: {
      'content-type': 'application/javascript; charset=utf-8',
      // 脚本不常改，但改完要能立刻生效：5 分钟即可
      'cache-control': 'public, max-age=300',
      'access-control-allow-origin': '*',
    },
  })
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'content-type, x-ugaeo-token',
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url)
    const path = url.pathname

    // 官网主机：脚本请求直接给，其余 HTML 注入后透传
    if (INJECT_HOSTS.includes(url.hostname)) {
      if (path === TRACK_PATH) return trackScript()
      return inject(request)
    }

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
