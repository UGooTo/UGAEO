/**
 * 平台目录（平台主体台账）
 *
 * 和 `PLATFORM_PROFILES` 的分工：
 * - `PLATFORM_PROFILES` 只登记**已接入适配器**的平台，是三层的唯一真源，CI 会校验它与
 *   `BUILT_IN_ADAPTERS` 一一对应 —— 所以**不能**往里塞未适配平台，否则测试直接红。
 * - 这张目录登记**所有要管理的平台主体**（含未适配的），用于账号台账、统计基数与产品规划。
 *
 * 已适配的条目不要在这里重复写能力层：能力由 `resolvePublishLayer` 从适配器声明推导，
 * 这里只补「形态 / GEO 档 / 账号角色」这类运营口径。两边若打架，以适配器为准。
 */

import { PLATFORM_PROFILES } from '../adapters/platform-profiles'

/** 内容形态（轴B）。比 profile 的 kind 多两档：视频、表单 */
export type PlatformContentType = 'graphic' | 'news' | 'video' | 'form'

/** 账号角色（一个平台可能有多个身份，不要合并成一个） */
export type AccountRole =
  | 'creative'
  | 'business'
  | 'dm'
  | 'media'
  | 'official'
  | 'enterprise'
  | 'wiki'
  | 'qa'
  | 'channel'
  | 'page'
  | 'personal'
  | 'team'

export const ACCOUNT_ROLE_LABEL: Record<AccountRole, string> = {
  creative: '创作号',
  business: '企业号',
  dm: '私信号',
  media: '媒体号',
  official: '机构订阅号',
  enterprise: '企业号',
  wiki: '词条号',
  qa: '问答号',
  channel: '频道',
  page: '公共主页',
  personal: '个人号',
  team: '团队',
}

/** AI 引擎可引用性（轴C）：决定投放权重，不参与技术分层 */
export type GeoGrade = 'A' | 'B' | 'C' | 'D'

export const GEO_GRADE_LABEL: Record<GeoGrade, string> = {
  A: 'A 答案直采',
  B: 'B 权威域权',
  C: 'C 社区长尾',
  D: 'D 封闭或衰退',
}

export interface PlatformCatalogEntry {
  id: string
  name: string
  /** 轴B 内容形态 */
  contentType: PlatformContentType
  /** 轴C AI 可引用性 */
  geo: GeoGrade
  /** 该平台存在的账号身份，一个平台可能有多个 */
  roles: AccountRole[]
  /** 有没有适配器。false 的只做资产登记，不参与发布 */
  adapted: boolean
  /**
   * 平台本身支持视频投稿，但当前工具只接了图文
   *
   * 只用来把「视频发布」栏目里的平台凑齐，不影响发布链路：
   * 小红书、哔哩哔哩的图文适配器照旧工作，视频入口没有实现。
   */
  videoCapable?: boolean
  /** 运营口径说明，来自台账「处理建议」 */
  note?: string
  /** 平台官网 / 创作者后台入口，未适配平台「去注册」用。拿不准的宁可不填 */
  siteUrl?: string
}

/**
 * 平台目录
 *
 * 规模口径（2026-12-03 与用户确认）：55 个主体里排除
 * 蜂网、汽车三兄弟（懂车帝 / 汽车之家 / 易车）、海外四家（YouTube / TikTok / Facebook / Instagram），
 * 收敛为 47 个。
 *
 * 2026-12-04 起：一点号 / 大鱼号 / 快传号 / 得物补上页面驱动适配器，
 * 变成 35 个已适配 + 12 个仅登记（仅登记的全部是视频类，含改归视频的皮皮虾）。
 */
export const PLATFORM_CATALOG: Record<string, PlatformCatalogEntry> = {
  // ── A 档：AI 答案直采层 ──
  zhihu: { id: 'zhihu', name: '知乎', contentType: 'graphic', geo: 'A', roles: ['creative'], adapted: true, note: 'AEO 主战场，问题-答案结构，首段直接给结论' },
  xiaohongshu: { id: 'xiaohongshu', name: '小红书', contentType: 'graphic', geo: 'A', roles: ['creative', 'business', 'dm'], adapted: true, videoCapable: true, siteUrl: 'https://creator.xiaohongshu.com/', note: '三种身份 = 同一主体的三个账号位，工具当前只接「写长文」' },
  baijiahao: { id: 'baijiahao', name: '百家号', contentType: 'news', geo: 'A', roles: ['media'], adapted: true, note: '百度系原生语料，E-E-A-T 背书强，需署名与资质' },
  csdn: { id: 'csdn', name: 'CSDN', contentType: 'graphic', geo: 'A', roles: ['creative'], adapted: true, note: '官方接口直发，标签贴技术词族' },
  weixin: { id: 'weixin', name: '微信公众号', contentType: 'graphic', geo: 'A', roles: ['official'], adapted: true, note: '矩阵母稿源：先出公众号，再派生各平台' },
  smzdm: { id: 'smzdm', name: '什么值得买', contentType: 'graphic', geo: 'A', roles: ['creative'], adapted: true, note: '适合品类词 + 对比词的 AEO 饱和' },
  juejin: { id: 'juejin', name: '掘金', contentType: 'graphic', geo: 'A', roles: ['creative'], adapted: true, note: '与 CSDN 错开发布时间，避免判为同文' },
  kuaidong: { id: 'kuaidong', name: '快懂百科', contentType: 'form', geo: 'A', roles: ['wiki'], adapted: true, note: '纯人工：无编辑器，只开入口页；建成后是资产型条目' },
  baiduzhidao: { id: 'baiduzhidao', name: '百度知道', contentType: 'form', geo: 'A', roles: ['qa'], adapted: true, note: '纯人工：问答形态，只开提问页' },
  douyin: { id: 'douyin', name: '抖音', contentType: 'video', geo: 'A', roles: ['personal', 'enterprise'], adapted: false, note: 'P0 候选：豆包 + 抖音搜索双入口；页面驱动需处理签名参数', siteUrl: 'https://creator.douyin.com/' },
  'wechat-channels': { id: 'wechat-channels', name: '微信视频号', contentType: 'video', geo: 'A', roles: ['enterprise'], adapted: false, note: '视频号 ≠ 公众号，是两个独立平台，登录态互不复用', siteUrl: 'https://channels.weixin.qq.com/' },

  // ── B 档：权威与垂类域权层 ──
  toutiao: { id: 'toutiao', name: '头条号', contentType: 'news', geo: 'B', roles: ['personal', 'media'], adapted: true, note: '页面驱动发布，打开编辑器会自动关引导层' },
  netease: { id: 'netease', name: '网易号', contentType: 'news', geo: 'B', roles: ['media'], adapted: true, note: '老牌媒体域权，资讯类答案聚合位' },
  'tencent-om': { id: 'tencent-om', name: '企鹅号', contentType: 'news', geo: 'B', roles: ['media'], adapted: true, note: '腾讯系，与公众号联动分发' },
  sohu: { id: 'sohu', name: '搜狐号', contentType: 'news', geo: 'B', roles: ['media'], adapted: true, note: '搜索域权稳定，长尾收录好' },
  jiemian: { id: 'jiemian', name: '界面新闻', contentType: 'news', geo: 'B', roles: ['media'], adapted: true, note: '审核严格，需资质账号' },
  eastmoney: { id: 'eastmoney', name: '东方财富', contentType: 'news', geo: 'B', roles: ['media'], adapted: true, note: '登录态判定特殊：缺 ct/ut 直接判未登录' },
  xueqiu: { id: 'xueqiu', name: '雪球', contentType: 'news', geo: 'B', roles: ['personal', 'media'], adapted: true, note: '与「雪球号」同一平台，用角色区分账号位' },
  ithome: { id: 'ithome', name: 'IT之家', contentType: 'form', geo: 'B', roles: ['media'], adapted: true, note: '纯人工：官方只有 App 投稿 / 金山文档导入' },
  cnblogs: { id: 'cnblogs', name: '博客园', contentType: 'graphic', geo: 'B', roles: ['creative'], adapted: true, note: 'MetaWeblog 官方接口，稳定性最好的接口之一' },
  aliyun: { id: 'aliyun', name: '阿里云开发者社区', contentType: 'news', geo: 'D', roles: ['enterprise'], adapted: true, note: 'Markdown 编辑器，同步进草稿；技术内容权重高，适合 GEO', siteUrl: 'https://developer.aliyun.com/article/new' },
  sspai: { id: 'sspai', name: '少数派', contentType: 'news', geo: 'D', roles: ['media'], adapted: true, note: '科技媒体，需人工审核后才发布，草稿同步为主', siteUrl: 'https://sspai.com/write' },
  'douyin-graphic': { id: 'douyin-graphic', name: '抖音图文', contentType: 'graphic', geo: 'A', roles: ['media'], adapted: true, note: '创作者中心图文发布；与视频形态分开登记', siteUrl: 'https://creator.douyin.com/creator-micro/content/upload' },
  sohufocus: { id: 'sohufocus', name: '搜狐焦点', contentType: 'news', geo: 'D', roles: ['enterprise'], adapted: true, note: '房产垂直站，B 端内容，页面驱动发布', siteUrl: 'https://mp.focus.cn/' },
  dewu: { id: 'dewu', name: '得物', contentType: 'graphic', geo: 'B', roles: ['enterprise'], adapted: true, note: '创作者中心发布，审核严、有资质门槛，填不进就退回草稿', siteUrl: 'https://creator.dewu.com/' },

  // ── C 档：社区长尾层 ──
  bilibili: { id: 'bilibili', name: '哔哩哔哩', contentType: 'graphic', geo: 'C', roles: ['creative'], adapted: true, videoCapable: true, siteUrl: 'https://member.bilibili.com/', note: '当前只接专栏图文；视频投稿是另一个入口，需另开账号位' },
  weibo: { id: 'weibo', name: '微博', contentType: 'news', geo: 'C', roles: ['personal', 'official'], adapted: true, note: '新浪微博 = 微博；标签上限 3' },
  jianshu: { id: 'jianshu', name: '简书', contentType: 'graphic', geo: 'C', roles: ['creative'], adapted: true, note: '低改造成本，纳入矩阵保底量' },
  douban: { id: 'douban', name: '豆瓣', contentType: 'graphic', geo: 'C', roles: ['personal'], adapted: true, note: '有编辑器无直发接口，账号风控敏感' },
  segmentfault: { id: 'segmentfault', name: '思否', contentType: 'graphic', geo: 'C', roles: ['creative'], adapted: true, note: '与 CSDN / 掘金共用技术词族' },
  infoq: { id: 'infoq', name: 'InfoQ 中文站', contentType: 'form', geo: 'C', roles: ['media'], adapted: true, note: '纯人工，走约稿' },
  woshipm: { id: 'woshipm', name: '人人都是产品经理', contentType: 'graphic', geo: 'C', roles: ['creative'], adapted: true, note: '产品 / 运营垂类词族覆盖' },
  '51cto': { id: '51cto', name: '51CTO', contentType: 'graphic', geo: 'C', roles: ['creative'], adapted: true, note: '运维 / 网络词族' },
  oschina: { id: 'oschina', name: '开源中国', contentType: 'graphic', geo: 'C', roles: ['creative'], adapted: true, note: '与 CSDN 重叠度高，控制频次' },
  kuaishou: { id: 'kuaishou', name: '快手', contentType: 'video', geo: 'C', roles: ['enterprise'], adapted: false, note: '下沉市场消费意图，AI 引用一般', siteUrl: 'https://cp.kuaishou.com/' },
  acfun: { id: 'acfun', name: 'AcFun', contentType: 'video', geo: 'C', roles: ['personal'], adapted: false, note: '垂类社区，收录有限，保留账号资产即可', siteUrl: 'https://www.acfun.cn/' },
  'tencent-video': { id: 'tencent-video', name: '腾讯视频', contentType: 'video', geo: 'C', roles: ['enterprise'], adapted: false, note: '长视频平台，非文本语料，做品牌内容分发', siteUrl: 'https://v.qq.com/' },
  iqiyi: { id: 'iqiyi', name: '爱奇艺', contentType: 'video', geo: 'C', roles: ['enterprise'], adapted: false, note: '长视频平台，不做 GEO 投放', siteUrl: 'https://www.iqiyi.com/' },

  // ── D 档：封闭或衰退层（只留资产，不投内容预算） ──
  imooc: { id: 'imooc', name: '慕课手记', contentType: 'graphic', geo: 'D', roles: ['creative'], adapted: true, note: '顺手同步即可，不单独生产' },
  yuque: { id: 'yuque', name: '语雀', contentType: 'graphic', geo: 'D', roles: ['personal', 'team'], adapted: true, note: '更适合当内部内容中台而非公开分发' },
  bafang: { id: 'bafang', name: '八方资源网', contentType: 'form', geo: 'D', roles: ['enterprise'], adapted: true, note: 'B2B 表单，做企业词曝光' },
  huangye88: { id: 'huangye88', name: '黄页88', contentType: 'form', geo: 'D', roles: ['enterprise'], adapted: true, note: '四级分类表单，无文章编辑器' },
  pipixia: { id: 'pipixia', name: '皮皮虾', contentType: 'video', geo: 'D', roles: ['personal'], adapted: false, note: 'App 内创作，没有可用网页后台，只做账号登记与跳转' },
  yidian: { id: 'yidian', name: '一点号', contentType: 'news', geo: 'D', roles: ['media'], adapted: true, note: '收录与流量下滑，靠页面驱动发布，编辑器结构不稳时退回草稿', siteUrl: 'https://mp.yidianzixun.com/' },
  dayu: { id: 'dayu', name: '大鱼号', contentType: 'news', geo: 'D', roles: ['media'], adapted: true, note: '阿里内容平台，权重低，页面驱动发布', siteUrl: 'https://mp.dayu.com/' },
  kuaichuan: { id: 'kuaichuan', name: '快传号', contentType: 'news', geo: 'D', roles: ['media'], adapted: true, note: '360 系，收录弱，页面驱动发布', siteUrl: 'https://kuaichuan.360kuai.com/' },
  'sohu-tv': { id: 'sohu-tv', name: '搜狐视频', contentType: 'video', geo: 'D', roles: ['enterprise'], adapted: false, note: '流量衰退', siteUrl: 'https://tv.sohu.com/' },
  'tencent-weishi': { id: 'tencent-weishi', name: '腾讯微视', contentType: 'video', geo: 'D', roles: ['enterprise'], adapted: false, note: '产品已边缘化', siteUrl: 'https://weishi.qq.com/' },
  meipai: { id: 'meipai', name: '美拍', contentType: 'video', geo: 'D', roles: ['personal'], adapted: false, note: '已衰退', siteUrl: 'https://www.meipai.com/' },
  'duoduo-video': { id: 'duoduo-video', name: '多多视频', contentType: 'video', geo: 'D', roles: ['enterprise'], adapted: false, note: '电商站内闭环，AI 抓不到', siteUrl: 'https://mobile.yangkeduo.com/' },
  'taobao-guanghe': { id: 'taobao-guanghe', name: '淘宝光合', contentType: 'video', geo: 'D', roles: ['enterprise'], adapted: false, note: '淘内闭环内容，非公开索引，做转化不做 GEO', siteUrl: 'https://guanghe.taobao.com/' },
}

/**
 * 平台性质与定位（约 10 字，平台账号页在名称后展示，如「知乎（中文问答原创内容平台）」）
 */
export const PLATFORM_INTRO: Record<string, string> = {
  zhihu: '中文问答原创内容平台',
  xiaohongshu: '生活方式种草图文社区',
  baijiahao: '百度系内容分发平台',
  csdn: '中文IT技术开发者社区',
  weixin: '私域图文内容主阵地',
  smzdm: '消费决策种草社区',
  juejin: '开发者技术分享社区',
  kuaidong: '百科词条内容平台',
  baiduzhidao: '中文问答知识平台',
  douyin: '短视频与直播平台',
  'wechat-channels': '微信内短视频平台',
  toutiao: '算法推荐资讯平台',
  netease: '网易系内容分发平台',
  'tencent-om': '腾讯系内容分发平台',
  sohu: '搜狐系资讯分发平台',
  jiemian: '商业财经新闻媒体',
  eastmoney: '财经证券资讯平台',
  xueqiu: '投资者财经社区',
  ithome: '科技数码资讯媒体',
  cnblogs: '开发者技术博客社区',
  aliyun: '云计算技术开发者社区',
  sspai: '数字生活效率媒体',
  'douyin-graphic': '短视频平台图文种草',
  sohufocus: '房产家居垂直媒体',
  dewu: '潮流消费电商社区',
  bilibili: '年轻群体视频社区',
  weibo: '中文社交媒体广场',
  jianshu: '轻量图文创作社区',
  douban: '兴趣文化生活社区',
  segmentfault: '开发者问答技术社区',
  infoq: '软件工程资讯媒体',
  woshipm: '产品运营垂直社区',
  '51cto': 'IT运维技术社区',
  oschina: '开源技术开发者社区',
  kuaishou: '短视频与直播平台',
  acfun: '二次元弹幕视频社区',
  'tencent-video': '长视频内容平台',
  iqiyi: '长视频内容平台',
  imooc: 'IT在线学习社区',
  yuque: '团队文档知识库',
  bafang: 'B2B企业信息平台',
  huangye88: 'B2B企业黄页平台',
  pipixia: '轻娱乐短视频社区',
  yidian: '资讯聚合分发平台',
  dayu: '阿里系内容分发平台',
  kuaichuan: '360系内容分发平台',
  'sohu-tv': '长视频内容平台',
  'tencent-weishi': '短视频内容平台',
  meipai: '短视频社交社区',
  'duoduo-video': '电商站内短视频',
  'taobao-guanghe': '淘宝内容种草平台',
}

export function getPlatformIntro(platformId: string): string {
  return PLATFORM_INTRO[platformId] || ''
}

/**
 * 平台账号页展示顺序：热门主流 → 主流资讯与垂直社区 → 行业专属 → 长尾 → 视频平台（仅登记）
 *
 * 不追求精确排名，只保证知名大站靠前、冷门与行业专属靠后。
 */
export const PLATFORM_DISPLAY_ORDER: string[] = [
  // 一、热门主流（头部综合 / 高流量）
  'weixin', 'zhihu', 'xiaohongshu', 'douyin', 'bilibili', 'weibo', 'toutiao', 'baijiahao', 'csdn', 'juejin',
  // 二、主流资讯与垂直社区
  'jianshu', 'netease', 'sohu', 'tencent-om', 'jiemian', 'eastmoney', 'xueqiu', 'smzdm', 'woshipm', 'douban',
  'ithome', 'cnblogs', 'segmentfault', 'oschina', '51cto', 'aliyun', 'infoq', 'sspai', 'imooc',
  // 三、行业专属 / 场景型
  'kuaidong', 'baiduzhidao', 'douyin-graphic', 'dewu', 'sohufocus', 'yuque', 'bafang', 'huangye88',
  // 四、长尾资讯
  'yidian', 'dayu', 'kuaichuan',
  // 五、视频平台（仅登记）
  'wechat-channels', 'kuaishou', 'acfun', 'tencent-video', 'iqiyi', 'pipixia', 'sohu-tv', 'tencent-weishi',
  'meipai', 'duoduo-video', 'taobao-guanghe',
]

const PLATFORM_DISPLAY_INDEX: Record<string, number> = Object.fromEntries(
  PLATFORM_DISPLAY_ORDER.map((id, index) => [id, index])
)

/** 展示排序权重：未登记的平台排在最后 */
export function platformDisplayOrder(platformId: string): number {
  const index = PLATFORM_DISPLAY_INDEX[platformId]
  return index === undefined ? Number.MAX_SAFE_INTEGER : index
}

export const CATALOG_PLATFORM_COUNT = Object.keys(PLATFORM_CATALOG).length

export function getCatalogEntry(platformId: string): PlatformCatalogEntry | undefined {
  return PLATFORM_CATALOG[platformId]
}

/** 仅登记平台（没有适配器，只做资产台账） */
export function listRegistryPlatforms(): PlatformCatalogEntry[] {
  return Object.values(PLATFORM_CATALOG).filter(p => !p.adapted)
}

/**
 * 视频发布清单（13 个）
 *
 * 两类合起来才是完整的视频盘子：
 * - 目录形态就是视频的 11 个，全部未适配；
 * - 形态是图文、但平台本身能发视频的 2 个（小红书 / 哔哩哔哩），图文已接、视频没接。
 *
 * 已适配的排前面：它们至少能进「账号台账」，用户能看出「这个号我有、图文能发、视频不能」。
 */
export function listVideoPlatforms(): PlatformCatalogEntry[] {
  const all = Object.values(PLATFORM_CATALOG)
  return [
    ...all.filter(p => p.adapted && p.videoCapable),
    ...all.filter(p => p.contentType === 'video'),
  ]
}

export const VIDEO_PLATFORM_COUNT = listVideoPlatforms().length

/** 该平台有没有适配器。目录里没登记的一律按「未适配」处理 */
export function isAdaptedPlatform(platformId: string): boolean {
  return PLATFORM_CATALOG[platformId]?.adapted === true
}

/**
 * 口径自检：已适配条目必须与 PLATFORM_PROFILES 对得上
 *
 * 两边都是手写的，最怕的是「适配器删了但目录忘了改」。这个函数给测试与自检页用。
 */
export function catalogConsistencyIssues(): string[] {
  const issues: string[] = []
  for (const entry of Object.values(PLATFORM_CATALOG)) {
    if (!entry.adapted) continue
    if (!PLATFORM_PROFILES[entry.id]) issues.push(`${entry.id} 标为已适配，但 PLATFORM_PROFILES 里没有`)
    if (entry.contentType === 'video') issues.push(`${entry.id} 标为已适配却声明成视频形态`)
  }
  return issues
}
