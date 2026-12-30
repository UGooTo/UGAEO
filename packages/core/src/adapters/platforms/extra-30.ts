/**
 * 补齐 wechatsync 清单里我们缺的四家：阿里云开发者社区 / 少数派 / 抖音图文 / 搜狐焦点
 *
 * 这四家都只有网页后台，没有对外开放的发布接口，因此走「打开编辑器 → 页面内填内容 →
 * 点发布」的页面驱动路线（复用 PagePublishAdapter），与一点号 / 网易号同一套机制。
 *
 * 为什么给「主地址 + 后台首页」两条候选：这几家的发文深链没有公开文档，
 * 且改版频繁；首页那条靠 entryTexts 把「写文章 / 发布」点出来。
 * 两条都不对时会明确报「已打开后台，未找到编辑器」，不会假装成功。
 *
 * 抖音单独用 `douyin-graphic`：目录里已有的 `douyin` 是视频形态（仅登记），
 * 两者不合并，避免把视频入口弄没。
 */
import { PagePublishAdapter, type PagePublishConfig } from '../page-publish'
import type { PlatformMeta } from '../../types'

/** 通用富文本编辑区兜底（Markdown 编辑器与富文本都覆盖） */
const COMMON_EDITORS = [
  '.ProseMirror',
  '.ql-editor',
  '.bytemd-body',
  '.CodeMirror textarea',
  '.CodeMirror-code',
  '.w-e-text-container [contenteditable="true"]',
  '.wangEditor-container [contenteditable="true"]',
  '.ck-content',
  '.editor-content [contenteditable="true"]',
  'div[contenteditable="true"]',
  'textarea[name="content"]',
  'textarea[placeholder*="正文"]',
]

const COMMON_TITLES = [
  'input[placeholder*="标题"]',
  'textarea[placeholder*="标题"]',
  '[data-placeholder*="标题"]',
  'input[name="title"]',
  'textarea[name="title"]',
  '.title-input input',
  '.article-title input',
  '.article-title textarea',
]

const COMMON_ENTRIES = ['写文章', '发布文章', '新建文章', '发布', '创建']

/** 后台首页出现这些词，基本就是进后台了 */
const LOGGED_IN_TEXTS = ['退出', '退出登录', '个人中心', '创作中心', '我的主页', '账号设置']

/**
 * 阿里云开发者社区
 * 编辑器是 Markdown（Editor.md / CodeMirror），保存后进「我的草稿」
 */
export class AliyunAdapter extends PagePublishAdapter {
  readonly meta: PlatformMeta = {
    id: 'aliyun',
    name: '阿里云开发者社区',
    icon: 'https://developer.aliyun.com/favicon.ico',
    homepage: 'https://developer.aliyun.com/article/new',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  protected readonly pageConfig: PagePublishConfig = {
    editorUrlMatch: 'developer.aliyun.com',
    editorUrl: 'https://developer.aliyun.com/article/new',
    editorUrls: ['https://developer.aliyun.com/article/new', 'https://developer.aliyun.com/'],
    entryTexts: [...COMMON_ENTRIES, '写博客', '发布博客'],
    titleSelectors: [...COMMON_TITLES, 'input[placeholder*="标题"]'],
    editorSelectors: COMMON_EDITORS,
    publishTexts: ['发布', '发布文章', '提交'],
    draftTexts: ['存草稿', '保存草稿', '草稿'],
    authProbe: {
      url: 'https://developer.aliyun.com/',
      guestUrlHints: ['login', 'passport', 'signin'],
      authTexts: LOGGED_IN_TEXTS,
    },
    extraWaitMs: 3000,
  }

  protected readonly sessionCookieNames: string[] = []
}

/**
 * 少数派
 * 写作台 /write，草稿进 /my/post/draft
 */
export class SspaiAdapter extends PagePublishAdapter {
  readonly meta: PlatformMeta = {
    id: 'sspai',
    name: '少数派',
    icon: 'https://cdn-static.sspai.com/favicon/sspai.ico',
    homepage: 'https://sspai.com/write',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  protected readonly pageConfig: PagePublishConfig = {
    editorUrlMatch: 'sspai.com',
    editorUrl: 'https://sspai.com/write',
    editorUrls: ['https://sspai.com/write', 'https://sspai.com/my/post/draft'],
    entryTexts: [...COMMON_ENTRIES, '写作', '投稿'],
    titleSelectors: COMMON_TITLES,
    editorSelectors: COMMON_EDITORS,
    publishTexts: ['发布', '提交', '投稿'],
    draftTexts: ['保存草稿', '存草稿', '草稿'],
    authProbe: {
      url: 'https://sspai.com/my/post/draft',
      guestUrlHints: ['login', 'signin'],
      authTexts: LOGGED_IN_TEXTS,
    },
    extraWaitMs: 3000,
  }

  protected readonly sessionCookieNames: string[] = []
}

/**
 * 抖音图文
 * 创作者中心的图文发布：与视频共用 /content/upload，需切到「发布图文」tab
 */
export class DouyinGraphicAdapter extends PagePublishAdapter {
  readonly meta: PlatformMeta = {
    id: 'douyin-graphic',
    name: '抖音图文',
    icon: 'https://www.douyin.com/favicon.ico',
    homepage: 'https://creator.douyin.com/creator-micro/content/upload',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  protected readonly pageConfig: PagePublishConfig = {
    editorUrlMatch: 'creator.douyin.com',
    editorUrl: 'https://creator.douyin.com/creator-micro/content/upload',
    editorUrls: [
      'https://creator.douyin.com/creator-micro/content/upload',
      'https://creator.douyin.com/',
    ],
    // 抖音默认落在「发布视频」，要先把「发布图文」点出来
    entryTexts: ['发布图文', '图文', '发布作品', '发布'],
    titleSelectors: [...COMMON_TITLES, 'input[placeholder*="填写作品标题"]'],
    editorSelectors: COMMON_EDITORS,
    publishTexts: ['发布', '发布作品'],
    draftTexts: ['存草稿', '保存草稿'],
    authProbe: {
      url: 'https://creator.douyin.com/',
      guestUrlHints: ['login', 'passport'],
      authTexts: LOGGED_IN_TEXTS,
    },
    extraWaitMs: 3500,
    /** v4：图文卡片发布（默认落在上传页，先点「发布图文」） */
    imageText: {
      enabled: true,
      entrySteps: [['发布图文', '图文']],
      imageInputSelectors: ['input[type=file][accept*="image"]', 'input[type=file]'],
      uploadWaitMs: 4500,
    },
  }

  protected readonly sessionCookieNames: string[] = []
}

/**
 * 搜狐焦点（房产）
 * 焦点号后台 mp.focus.cn，B 端内容站
 */
export class SohuFocusAdapter extends PagePublishAdapter {
  readonly meta: PlatformMeta = {
    id: 'sohufocus',
    name: '搜狐焦点',
    icon: 'https://www.focus.cn/favicon.ico',
    homepage: 'https://mp.focus.cn/',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  protected readonly pageConfig: PagePublishConfig = {
    editorUrlMatch: 'focus.cn',
    editorUrl: 'https://mp.focus.cn/',
    editorUrls: ['https://mp.focus.cn/', 'https://www.focus.cn/'],
    entryTexts: [...COMMON_ENTRIES, '发文章', '发布内容'],
    titleSelectors: COMMON_TITLES,
    editorSelectors: COMMON_EDITORS,
    publishTexts: ['发布', '发表', '提交'],
    draftTexts: ['存草稿', '保存草稿'],
    authProbe: {
      url: 'https://mp.focus.cn/',
      guestUrlHints: ['login', 'passport'],
      authTexts: LOGGED_IN_TEXTS,
    },
    extraWaitMs: 3000,
  }

  protected readonly sessionCookieNames: string[] = []
}
