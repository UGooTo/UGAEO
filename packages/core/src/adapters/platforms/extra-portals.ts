/**
 * 补充接入的四家平台：一点号 / 大鱼号 / 快传号 / 得物
 *
 * 这四家都只有网页创作者后台，没有对外开放的发布接口，因此走
 * 「打开编辑器 → 页面内填内容 → 点发布」的页面驱动路线（复用 PagePublishAdapter），
 * 与网易号 / 企鹅号 / 搜狐号同一套机制。
 *
 * 关于深链：这几家的发文地址改版频繁，而且没有公开文档，所以一律给
 * 「主地址 + 后台首页」两条候选，并在首页上用文案把「发布 / 写文章」点出来。
 * 万一都不对，结果会是「已打开后台，未找到编辑器」，而不是假装发布成功 ——
 * 用户在自检页能直接看到是哪一步没走通。
 *
 * 皮皮虾不在这里：它没有可用的网页创作者后台（App 内创作），
 * 强行接进来只会每次都失败，因此留在目录里做「仅登记 + 视频栏目跳转」。
 */
import { PagePublishAdapter, type PagePublishConfig } from '../page-publish'
import type { PlatformMeta } from '../../types'

/** 各家后台富文本编辑器的通用兜底选择器 */
const COMMON_EDITORS = [
  '.ProseMirror',
  '.ql-editor',
  '.wangEditor-container [contenteditable="true"]',
  '.w-e-text-container [contenteditable="true"]',
  '.ck-content',
  '.bytemd-body',
  '.article-content [contenteditable="true"]',
  '.editor-content [contenteditable="true"]',
  'div[contenteditable="true"]',
  'iframe.editor-iframe body',
  'textarea[name="content"]',
]

const COMMON_TITLES = [
  'textarea[placeholder*="标题"]',
  'input[placeholder*="标题"]',
  '[data-placeholder*="标题"]',
  'textarea[name="title"]',
  'input[name="title"]',
  '.title-input input',
  '.title-input textarea',
  '.article-title textarea',
  '.article-title input',
]

/** 后台首页 → 编辑器的入口文案（深链失效时靠它把编辑器点出来） */
const COMMON_ENTRIES = ['发布图文', '图文发布', '写文章', '发布文章', '新建文章', '发布']

/** 判定「已经登录」的页面文案：后台首页出现这些词基本就是进后台了 */
const LOGGED_IN_TEXTS = ['退出', '退出登录', '我的主页', '创作中心', '账号设置']

/**
 * 一点号
 * 后台 mp.yidianzixun.com（一点资讯）
 */
export class YidianAdapter extends PagePublishAdapter {
  readonly meta: PlatformMeta = {
    id: 'yidian',
    name: '一点号',
    icon: 'https://www.yidianzixun.com/favicon.ico',
    homepage: 'https://mp.yidianzixun.com/',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  protected readonly pageConfig: PagePublishConfig = {
    editorUrlMatch: 'mp.yidianzixun.com',
    editorUrl: 'https://mp.yidianzixun.com/#/publish/article',
    editorUrls: ['https://mp.yidianzixun.com/#/publish/article', 'https://mp.yidianzixun.com/'],
    entryTexts: COMMON_ENTRIES,
    titleSelectors: COMMON_TITLES,
    editorSelectors: COMMON_EDITORS,
    publishTexts: ['发布', '发表', '提交'],
    draftTexts: ['存草稿', '保存草稿'],
    authProbe: {
      url: 'https://mp.yidianzixun.com/',
      guestUrlHints: ['login', 'passport'],
      authTexts: LOGGED_IN_TEXTS,
    },
    extraWaitMs: 2500,
  }

  protected readonly sessionCookieNames: string[] = []
}

/**
 * 大鱼号
 * 后台 mp.dayu.com（阿里 / UC）
 */
export class DayuAdapter extends PagePublishAdapter {
  readonly meta: PlatformMeta = {
    id: 'dayu',
    name: '大鱼号',
    icon: 'https://mp.dayu.com/favicon.ico',
    homepage: 'https://mp.dayu.com/',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  protected readonly pageConfig: PagePublishConfig = {
    editorUrlMatch: 'mp.dayu.com',
    editorUrl: 'https://mp.dayu.com/dashboard/publish/article',
    editorUrls: ['https://mp.dayu.com/dashboard/publish/article', 'https://mp.dayu.com/'],
    entryTexts: COMMON_ENTRIES,
    titleSelectors: COMMON_TITLES,
    editorSelectors: COMMON_EDITORS,
    publishTexts: ['发布', '发表', '提交'],
    draftTexts: ['存草稿', '保存草稿'],
    authProbe: {
      url: 'https://mp.dayu.com/',
      guestUrlHints: ['login', 'passport'],
      authTexts: LOGGED_IN_TEXTS,
    },
    extraWaitMs: 2500,
  }

  protected readonly sessionCookieNames: string[] = []
}

/**
 * 快传号
 * 后台 kuaichuan.360kuai.com（360 系）
 */
export class KuaichuanAdapter extends PagePublishAdapter {
  readonly meta: PlatformMeta = {
    id: 'kuaichuan',
    name: '快传号',
    icon: 'https://www.360kuai.com/favicon.ico',
    homepage: 'https://kuaichuan.360kuai.com/',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  protected readonly pageConfig: PagePublishConfig = {
    editorUrlMatch: 'kuaichuan.360kuai.com',
    editorUrl: 'https://kuaichuan.360kuai.com/publish/article',
    editorUrls: ['https://kuaichuan.360kuai.com/publish/article', 'https://kuaichuan.360kuai.com/'],
    entryTexts: COMMON_ENTRIES,
    titleSelectors: COMMON_TITLES,
    editorSelectors: COMMON_EDITORS,
    publishTexts: ['发布', '发表', '提交'],
    draftTexts: ['存草稿', '保存草稿'],
    authProbe: {
      url: 'https://kuaichuan.360kuai.com/',
      guestUrlHints: ['login', 'passport'],
      authTexts: LOGGED_IN_TEXTS,
    },
    extraWaitMs: 2500,
  }

  protected readonly sessionCookieNames: string[] = []
}

/**
 * 得物
 * 创作者中心 creator.dewu.com，以图文种草为主
 *
 * 得物审核严、有资质门槛，发布不出去是常态：这里只保证「填得进去」，
 * 点不到发布按钮就退回草稿，并如实返回原因。
 */
export class DewuAdapter extends PagePublishAdapter {
  readonly meta: PlatformMeta = {
    id: 'dewu',
    name: '得物',
    icon: 'https://creator.dewu.com/favicon.ico',
    homepage: 'https://creator.dewu.com/',
    capabilities: ['article', 'draft', 'image_upload'],
  }

  protected readonly pageConfig: PagePublishConfig = {
    editorUrlMatch: 'creator.dewu.com',
    editorUrl: 'https://creator.dewu.com/publish',
    editorUrls: ['https://creator.dewu.com/publish', 'https://creator.dewu.com/'],
    entryTexts: [...COMMON_ENTRIES, '发布内容', '发笔记'],
    titleSelectors: COMMON_TITLES,
    editorSelectors: COMMON_EDITORS,
    publishTexts: ['发布', '发表', '提交'],
    draftTexts: ['存草稿', '保存草稿'],
    authProbe: {
      url: 'https://creator.dewu.com/',
      guestUrlHints: ['login', 'passport'],
      authTexts: LOGGED_IN_TEXTS,
    },
    extraWaitMs: 2500,
  }

  protected readonly sessionCookieNames: string[] = []
}
