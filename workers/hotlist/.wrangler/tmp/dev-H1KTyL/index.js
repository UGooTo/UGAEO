var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// ../../packages/core/src/hot/parse.ts
function asRecord(value) {
  return value && typeof value === "object" ? value : {};
}
__name(asRecord, "asRecord");
function asArray(value) {
  return Array.isArray(value) ? value : [];
}
__name(asArray, "asArray");
function asText(value) {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}
__name(asText, "asText");
function trimZero(text) {
  return text.replace(/\.0$/, "");
}
__name(trimZero, "trimZero");
function formatHeat(value) {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return void 0;
  if (n >= 1e8) return `${trimZero((n / 1e8).toFixed(1))}\u4EBF`;
  if (n >= 1e4) return `${trimZero((n / 1e4).toFixed(1))}\u4E07`;
  return String(Math.round(n));
}
__name(formatHeat, "formatHeat");
function parseWeibo(payload, limit = 15) {
  const list = asArray(asRecord(asRecord(payload).data).realtime);
  const out = [];
  for (const raw of list) {
    const item = asRecord(raw);
    const title = asText(item.word) || asText(item.note);
    if (!title) continue;
    if (asText(item.label_name) === "\u5546") continue;
    const heat = formatHeat(item.num);
    const query = item.topic_flag ? `#${title}#` : title;
    out.push({
      rank: out.length + 1,
      title,
      ...heat ? { heat } : {},
      url: `https://s.weibo.com/weibo?q=${encodeURIComponent(query)}`
    });
    if (out.length >= limit) break;
  }
  return out;
}
__name(parseWeibo, "parseWeibo");
function parseDouyin(payload, limit = 15) {
  const data = asRecord(asRecord(payload).data);
  const list = asArray(data.word_list).length ? asArray(data.word_list) : asArray(data.trending_list);
  const out = [];
  for (const raw of list) {
    const item = asRecord(raw);
    const title = asText(item.word) || asText(item.sentence_word);
    if (!title) continue;
    const heat = formatHeat(item.hot_value);
    out.push({
      rank: out.length + 1,
      title,
      ...heat ? { heat } : {},
      url: `https://www.douyin.com/search/${encodeURIComponent(title)}`
    });
    if (out.length >= limit) break;
  }
  return out;
}
__name(parseDouyin, "parseDouyin");
function parseZhihu(payload, limit = 15) {
  const list = asArray(asRecord(payload).data);
  const out = [];
  for (const raw of list) {
    const item = asRecord(raw);
    const target = asRecord(item.target);
    const title = asText(target.title) || asText(item.title);
    if (!title) continue;
    const heat = asText(item.detail_text) || void 0;
    const cardId = asText(item.card_id);
    const qid = cardId.startsWith("Q_") ? cardId.slice(2) : "";
    let url = "";
    if (qid) url = `https://www.zhihu.com/question/${qid}`;
    else if (asText(item.link)) url = asText(item.link);
    else if (asText(target.url)) url = asText(target.url).replace("api.zhihu.com/questions/", "www.zhihu.com/question/");
    out.push({
      rank: out.length + 1,
      title,
      ...heat ? { heat } : {},
      ...url ? { url } : {}
    });
    if (out.length >= limit) break;
  }
  return out;
}
__name(parseZhihu, "parseZhihu");
function parseBilibili(payload, limit = 15) {
  const body = asRecord(payload);
  if (body.code !== void 0 && Number(body.code) !== 0) return [];
  const list = asArray(asRecord(asRecord(body.data).trending).list);
  const out = [];
  for (const raw of list) {
    const item = asRecord(raw);
    const keyword = asText(item.keyword);
    const title = asText(item.show_name) || keyword;
    if (!title) continue;
    const heat = formatHeat(item.heat_score);
    out.push({
      rank: out.length + 1,
      title,
      ...heat ? { heat } : {},
      url: `https://search.bilibili.com/all?keyword=${encodeURIComponent(keyword || title)}`
    });
    if (out.length >= limit) break;
  }
  return out;
}
__name(parseBilibili, "parseBilibili");
function parseBaidu(payload, limit = 15) {
  const cards = asArray(asRecord(asRecord(payload).data).cards);
  const out = [];
  const seen = /* @__PURE__ */ new Set();
  for (const card of cards) {
    for (const block of asArray(asRecord(card).content)) {
      for (const raw of asArray(asRecord(block).content)) {
        const item = asRecord(raw);
        const title = asText(item.word);
        if (!title || seen.has(title)) continue;
        seen.add(title);
        const url = asText(item.url) || `https://www.baidu.com/s?wd=${encodeURIComponent(title)}`;
        out.push({ rank: out.length + 1, title, url });
        if (out.length >= limit) return out;
      }
    }
  }
  return out;
}
__name(parseBaidu, "parseBaidu");
function parseToutiao(payload, limit = 15) {
  const list = asArray(asRecord(payload).data);
  const out = [];
  for (const raw of list) {
    const item = asRecord(raw);
    const title = asText(item.Title) || asText(item.title);
    if (!title) continue;
    const heat = formatHeat(item.HotValue ?? item.hot_value);
    const url = asText(item.Url) || asText(item.url) || `https://www.toutiao.com/search/?keyword=${encodeURIComponent(title)}`;
    out.push({
      rank: out.length + 1,
      title,
      ...heat ? { heat } : {},
      url
    });
    if (out.length >= limit) break;
  }
  return out;
}
__name(parseToutiao, "parseToutiao");
function parse60s(payload, limit = 15) {
  const list = asArray(asRecord(payload).data);
  const out = [];
  for (const raw of list) {
    const item = asRecord(raw);
    const title = asText(item.title);
    if (!title) continue;
    const heat = asText(item.hot_value_desc) || formatHeat(item.hot_value);
    const url = asText(item.link);
    out.push({
      rank: out.length + 1,
      title,
      ...heat ? { heat } : {},
      ...url ? { url } : {}
    });
    if (out.length >= limit) break;
  }
  return out;
}
__name(parse60s, "parse60s");

// ../../packages/core/src/hot/types.ts
var HOT_PLATFORMS = [
  { id: "weibo", name: "\u5FAE\u535A" },
  { id: "douyin", name: "\u6296\u97F3" },
  { id: "zhihu", name: "\u77E5\u4E4E" },
  { id: "bilibili", name: "B\u7AD9" },
  { id: "baidu", name: "\u767E\u5EA6" },
  { id: "toutiao", name: "\u5934\u6761" }
];
var HOT_PLATFORM_IDS = HOT_PLATFORMS.map((p) => p.id);

// src/index.ts
var UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";
var SOURCE_TIMEOUT_MS = 5e3;
var FRESH_TTL_SEC = 600;
var LAST_TTL_SEC = 86400;
var MAX_SOURCES_PER_PLATFORM = 2;
var FORCE_MIN_INTERVAL_MS = 6e4;
var LAST_GOOD_WRITE_INTERVAL_MS = 36e5;
var LIMIT = 15;
var JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "cache-control": "public, max-age=60"
};
var UPSTREAMS = {
  weibo: [
    {
      id: "weibo-ajax",
      url: "https://weibo.com/ajax/side/hotSearch",
      headers: { Referer: "https://weibo.com/", "User-Agent": UA, Accept: "application/json" },
      parse: parseWeibo
    },
    {
      id: "weibo-60s",
      url: "https://60s.viki.moe/v2/weibo",
      headers: { "User-Agent": UA, Accept: "application/json" },
      parse: parse60s
    }
  ],
  douyin: [
    {
      id: "douyin-web",
      url: "https://www.douyin.com/aweme/v1/web/hot/search/list/?device_platform=webapp&aid=6383&channel=channel_pc_web&detail_list=1",
      headers: { Referer: "https://www.douyin.com/", "User-Agent": UA, Accept: "application/json" },
      parse: parseDouyin
    },
    {
      id: "douyin-60s",
      url: "https://60s.viki.moe/v2/douyin",
      headers: { "User-Agent": UA, Accept: "application/json" },
      parse: parse60s
    }
  ],
  zhihu: [
    {
      id: "zhihu-api",
      url: "https://api.zhihu.com/topstory/hot-list?limit=20",
      headers: { "User-Agent": UA, Accept: "application/json" },
      parse: parseZhihu
    },
    {
      id: "zhihu-60s",
      url: "https://60s.viki.moe/v2/zhihu",
      headers: { "User-Agent": UA, Accept: "application/json" },
      parse: parse60s
    }
  ],
  bilibili: [
    {
      id: "bilibili-search",
      url: "https://api.bilibili.com/x/web-interface/search/square?limit=20",
      headers: { Referer: "https://www.bilibili.com/", "User-Agent": UA, Accept: "application/json" },
      parse: parseBilibili
    }
  ],
  baidu: [
    {
      id: "baidu-board",
      url: "https://top.baidu.com/api/board?platform=wise&tab=realtime",
      headers: { Referer: "https://top.baidu.com/", "User-Agent": UA, Accept: "application/json" },
      parse: parseBaidu
    }
  ],
  toutiao: [
    {
      id: "toutiao-hot",
      url: "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc",
      headers: { Referer: "https://www.toutiao.com/", "User-Agent": UA, Accept: "application/json" },
      parse: parseToutiao
    }
  ]
};
var PLATFORM_NAMES = new Map(HOT_PLATFORMS.map((item) => [item.id, item.name]));
var inflight = /* @__PURE__ */ new Map();
var lastForcedAt = /* @__PURE__ */ new Map();
var lastGoodWrittenAt = /* @__PURE__ */ new Map();
function isPlatform(id) {
  return PLATFORM_NAMES.has(id);
}
__name(isPlatform, "isPlatform");
function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: JSON_HEADERS });
}
__name(json, "json");
async function kvGet(env, key) {
  try {
    const raw = await env.HOT_KV?.get(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || !Array.isArray(parsed.items) || !parsed.items.length) return null;
    return parsed;
  } catch {
    return null;
  }
}
__name(kvGet, "kvGet");
async function kvPut(env, key, value, ttl) {
  try {
    await env.HOT_KV?.put(key, JSON.stringify(value), { expirationTtl: ttl });
  } catch {
  }
}
__name(kvPut, "kvPut");
function edgeCache() {
  try {
    const store = globalThis.caches;
    return store?.default || null;
  } catch {
    return null;
  }
}
__name(edgeCache, "edgeCache");
function edgeKey(origin, platform) {
  return new Request(`${origin}/__hot_cache/${platform}`, { method: "GET" });
}
__name(edgeKey, "edgeKey");
async function edgeGet(origin, platform) {
  const cache = edgeCache();
  if (!cache) return null;
  try {
    const response = await cache.match(edgeKey(origin, platform));
    if (!response) return null;
    const parsed = await response.json();
    if (!parsed || !Array.isArray(parsed.items) || !parsed.items.length) return null;
    return parsed;
  } catch {
    return null;
  }
}
__name(edgeGet, "edgeGet");
async function edgePut(origin, platform, record) {
  const cache = edgeCache();
  if (!cache) return;
  try {
    await cache.put(
      edgeKey(origin, platform),
      new Response(JSON.stringify(record), {
        headers: {
          "content-type": "application/json; charset=utf-8",
          "cache-control": `public, max-age=${FRESH_TTL_SEC}`
        }
      })
    );
  } catch {
  }
}
__name(edgePut, "edgePut");
async function fetchSource(source) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SOURCE_TIMEOUT_MS);
  try {
    const response = await fetch(source.url, { headers: source.headers, signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const payload = await response.json();
    return source.parse(payload, LIMIT);
  } finally {
    clearTimeout(timer);
  }
}
__name(fetchSource, "fetchSource");
async function loadBoard(platform, env, force, nowMs, origin) {
  const name = PLATFORM_NAMES.get(platform) || platform;
  const hasEdge = Boolean(edgeCache());
  if (!force) {
    const freshEdge = await edgeGet(origin, platform);
    if (freshEdge) {
      return { platform, name, items: freshEdge.items, fetchedAt: freshEdge.fetchedAt, source: freshEdge.source, stale: false };
    }
    const freshKv = await kvGet(env, `hot:fresh:${platform}`);
    if (freshKv) {
      if (hasEdge) await edgePut(origin, platform, freshKv);
      return { platform, name, items: freshKv.items, fetchedAt: freshKv.fetchedAt, source: freshKv.source, stale: false };
    }
  }
  let lastError = "";
  for (const source of UPSTREAMS[platform].slice(0, MAX_SOURCES_PER_PLATFORM)) {
    try {
      const items = await fetchSource(source);
      if (!items.length) throw new Error("empty list");
      const record = { items, fetchedAt: nowMs, source: source.id };
      await edgePut(origin, platform, record);
      const writes = [];
      if (!hasEdge) writes.push(kvPut(env, `hot:fresh:${platform}`, record, FRESH_TTL_SEC));
      if (nowMs - (lastGoodWrittenAt.get(platform) || 0) >= LAST_GOOD_WRITE_INTERVAL_MS) {
        lastGoodWrittenAt.set(platform, nowMs);
        writes.push(kvPut(env, `hot:last:${platform}`, record, LAST_TTL_SEC));
      }
      if (writes.length) await Promise.all(writes);
      return { platform, name, items, fetchedAt: nowMs, source: source.id, stale: false };
    } catch (error) {
      lastError = error?.message || "fetch failed";
    }
  }
  const last = await edgeGet(origin, platform) || await kvGet(env, `hot:last:${platform}`);
  if (last) {
    return {
      platform,
      name,
      items: last.items,
      fetchedAt: last.fetchedAt,
      source: last.source,
      stale: true,
      error: lastError || "upstream failed"
    };
  }
  return {
    platform,
    name,
    items: [],
    fetchedAt: nowMs,
    source: "none",
    stale: false,
    error: lastError || "no upstream available"
  };
}
__name(loadBoard, "loadBoard");
function getBoard(platform, env, force, nowMs, origin) {
  let effectiveForce = force;
  if (force) {
    if (nowMs - (lastForcedAt.get(platform) || 0) < FORCE_MIN_INTERVAL_MS) effectiveForce = false;
    else lastForcedAt.set(platform, nowMs);
  }
  const key = `${platform}:${effectiveForce ? "1" : "0"}`;
  const pending = inflight.get(key);
  if (pending) return pending;
  const task = loadBoard(platform, env, effectiveForce, nowMs, origin).finally(() => inflight.delete(key));
  inflight.set(key, task);
  return task;
}
__name(getBoard, "getBoard");
var src_default = {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, OPTIONS",
          "access-control-allow-headers": "content-type"
        }
      });
    }
    if (request.method !== "GET") return json({ ok: false, error: "method_not_allowed" }, 405);
    if (url.pathname === "/" || url.pathname === "/health") {
      return json({
        ok: true,
        service: "ugaeo-hotlist",
        platforms: HOT_PLATFORMS.map((item) => item.id),
        kv: Boolean(env.HOT_KV),
        edgeCache: Boolean(edgeCache()),
        forceIntervalSec: Math.round(FORCE_MIN_INTERVAL_MS / 1e3)
      });
    }
    if (url.pathname !== "/hot") return json({ ok: false, error: "not_found" }, 404);
    const requested = (url.searchParams.get("platforms") || "").split(",").map((item) => item.trim()).filter(Boolean);
    let platforms = [];
    if (requested.length) {
      platforms = [...new Set(requested.filter(isPlatform))];
      if (!platforms.length) return json({ ok: false, error: "no_valid_platform" }, 400);
    } else {
      platforms = HOT_PLATFORMS.map((item) => item.id);
    }
    const force = url.searchParams.get("force") === "1" || url.searchParams.get("force") === "true";
    const nowMs = Date.now();
    const boards = await Promise.all(platforms.map((platform) => getBoard(platform, env, force, nowMs, url.origin)));
    return json({
      ok: true,
      fetchedAt: Date.now(),
      boards: Object.fromEntries(boards.map((board) => [board.platform, board]))
    });
  }
};

// ../../../../AppData/Local/npm-cache/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-ensure-req-body-drained.ts
var drainBody = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } finally {
    try {
      if (request.body !== null && !request.bodyUsed) {
        const reader = request.body.getReader();
        while (!(await reader.read()).done) {
        }
      }
    } catch (e) {
      console.error("Failed to drain the unused request body.", e);
    }
  }
}, "drainBody");
var middleware_ensure_req_body_drained_default = drainBody;

// ../../../../AppData/Local/npm-cache/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/middleware-miniflare3-json-error.ts
function reduceError(e) {
  return {
    name: e?.name,
    message: e?.message ?? String(e),
    stack: e?.stack,
    cause: e?.cause === void 0 ? void 0 : reduceError(e.cause)
  };
}
__name(reduceError, "reduceError");
var jsonError = /* @__PURE__ */ __name(async (request, env, _ctx, middlewareCtx) => {
  try {
    return await middlewareCtx.next(request, env);
  } catch (e) {
    const error = reduceError(e);
    const body = JSON.stringify(error);
    const headers = {
      "Content-Type": "application/json",
      "MF-Experimental-Error-Stack": "true"
    };
    const encoded = encodeURIComponent(body);
    if (encoded.length <= 8192) {
      headers["MF-Experimental-Error-Stack-Payload"] = encoded;
    }
    return new Response(body, { status: 500, headers });
  }
}, "jsonError");
var middleware_miniflare3_json_error_default = jsonError;

// .wrangler/tmp/bundle-2UO71y/middleware-insertion-facade.js
var __INTERNAL_WRANGLER_MIDDLEWARE__ = [
  middleware_ensure_req_body_drained_default,
  middleware_miniflare3_json_error_default
];
var middleware_insertion_facade_default = src_default;

// ../../../../AppData/Local/npm-cache/_npx/32026684e21afda6/node_modules/wrangler/templates/middleware/common.ts
var __facade_middleware__ = [];
function __facade_register__(...args) {
  __facade_middleware__.push(...args.flat());
}
__name(__facade_register__, "__facade_register__");
function __facade_invokeChain__(request, env, ctx, dispatch, middlewareChain) {
  const [head, ...tail] = middlewareChain;
  const middlewareCtx = {
    dispatch,
    next(newRequest, newEnv) {
      return __facade_invokeChain__(newRequest, newEnv, ctx, dispatch, tail);
    }
  };
  return head(request, env, ctx, middlewareCtx);
}
__name(__facade_invokeChain__, "__facade_invokeChain__");
function __facade_invoke__(request, env, ctx, dispatch, finalMiddleware) {
  return __facade_invokeChain__(request, env, ctx, dispatch, [
    ...__facade_middleware__,
    finalMiddleware
  ]);
}
__name(__facade_invoke__, "__facade_invoke__");

// .wrangler/tmp/bundle-2UO71y/middleware-loader.entry.ts
var __Facade_ScheduledController__ = class ___Facade_ScheduledController__ {
  constructor(scheduledTime, cron, noRetry) {
    this.scheduledTime = scheduledTime;
    this.cron = cron;
    this.#noRetry = noRetry;
  }
  scheduledTime;
  cron;
  static {
    __name(this, "__Facade_ScheduledController__");
  }
  #noRetry;
  noRetry() {
    if (!(this instanceof ___Facade_ScheduledController__)) {
      throw new TypeError("Illegal invocation");
    }
    this.#noRetry();
  }
};
function wrapExportedHandler(worker) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return worker;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  const fetchDispatcher = /* @__PURE__ */ __name(function(request, env, ctx) {
    if (worker.fetch === void 0) {
      throw new Error("Handler does not export a fetch() function.");
    }
    return worker.fetch(request, env, ctx);
  }, "fetchDispatcher");
  return {
    ...worker,
    fetch(request, env, ctx) {
      const dispatcher = /* @__PURE__ */ __name(function(type, init) {
        if (type === "scheduled" && worker.scheduled !== void 0) {
          const controller = new __Facade_ScheduledController__(
            Date.now(),
            init.cron ?? "",
            () => {
            }
          );
          return worker.scheduled(controller, env, ctx);
        }
      }, "dispatcher");
      return __facade_invoke__(request, env, ctx, dispatcher, fetchDispatcher);
    }
  };
}
__name(wrapExportedHandler, "wrapExportedHandler");
function wrapWorkerEntrypoint(klass) {
  if (__INTERNAL_WRANGLER_MIDDLEWARE__ === void 0 || __INTERNAL_WRANGLER_MIDDLEWARE__.length === 0) {
    return klass;
  }
  for (const middleware of __INTERNAL_WRANGLER_MIDDLEWARE__) {
    __facade_register__(middleware);
  }
  return class extends klass {
    #fetchDispatcher = /* @__PURE__ */ __name((request, env, ctx) => {
      this.env = env;
      this.ctx = ctx;
      if (super.fetch === void 0) {
        throw new Error("Entrypoint class does not define a fetch() function.");
      }
      return super.fetch(request);
    }, "#fetchDispatcher");
    #dispatcher = /* @__PURE__ */ __name((type, init) => {
      if (type === "scheduled" && super.scheduled !== void 0) {
        const controller = new __Facade_ScheduledController__(
          Date.now(),
          init.cron ?? "",
          () => {
          }
        );
        return super.scheduled(controller);
      }
    }, "#dispatcher");
    fetch(request) {
      return __facade_invoke__(
        request,
        this.env,
        this.ctx,
        this.#dispatcher,
        this.#fetchDispatcher
      );
    }
  };
}
__name(wrapWorkerEntrypoint, "wrapWorkerEntrypoint");
var WRAPPED_ENTRY;
if (typeof middleware_insertion_facade_default === "object") {
  WRAPPED_ENTRY = wrapExportedHandler(middleware_insertion_facade_default);
} else if (typeof middleware_insertion_facade_default === "function") {
  WRAPPED_ENTRY = wrapWorkerEntrypoint(middleware_insertion_facade_default);
}
var middleware_loader_entry_default = WRAPPED_ENTRY;
export {
  __INTERNAL_WRANGLER_MIDDLEWARE__,
  middleware_loader_entry_default as default
};
//# sourceMappingURL=index.js.map
