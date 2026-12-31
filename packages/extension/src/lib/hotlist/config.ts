/**
 * 热榜服务配置（v5.1）
 */
/** 热榜聚合 Worker 地址；留空 = 只走扩展直连 + 本地缓存。部署 Worker 后填 https://hot.ugooto-ai.com 并重新打包 */
export const HOTLIST_WORKER_ORIGIN = ''

/** 榜单新鲜期：10 分钟内直接用本地缓存 */
export const HOTLIST_TTL_MS = 10 * 60 * 1000
/** 失败时允许回退的上次成功缓存时长 */
export const HOTLIST_STALE_MS = 24 * 60 * 60 * 1000
export const HOTLIST_PROXY_TIMEOUT_MS = 4000
export const HOTLIST_DIRECT_TIMEOUT_MS = 8000
/** 代理失败后熔断 5 分钟，期间只走直连 */
export const HOTLIST_PROXY_COOLDOWN_MS = 5 * 60 * 1000
/** 同一平台 force 刷新最小间隔 */
export const HOTLIST_FORCE_THROTTLE_MS = 60 * 1000
