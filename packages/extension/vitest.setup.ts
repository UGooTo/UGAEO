/**
 * Chrome API Mock
 * 用于在 Node.js 环境下测试 Chrome 扩展代码
 */
import { vi, beforeEach } from 'vitest'

// 内存存储，模拟 chrome.storage.local / sync / session
const mockStorage: Record<string, any> = {}
const mockSyncStorage: Record<string, any> = {}
const mockSessionStorage: Record<string, any> = {}

function createStorageArea(store: Record<string, any>) {
  return {
    get: vi.fn((keys?: string | string[] | null) => {
      if (keys === undefined || keys === null) return Promise.resolve({ ...store })
      if (typeof keys === 'string') return Promise.resolve({ [keys]: store[keys] })
      const result: Record<string, any> = {}
      keys.forEach(key => {
        result[key] = store[key]
      })
      return Promise.resolve(result)
    }),
    set: vi.fn((items: Record<string, any>) => {
      Object.assign(store, items)
      return Promise.resolve()
    }),
    remove: vi.fn((keys: string | string[]) => {
      const keysArray = typeof keys === 'string' ? [keys] : keys
      keysArray.forEach(key => delete store[key])
      return Promise.resolve()
    }),
    clear: vi.fn(() => {
      Object.keys(store).forEach(key => delete store[key])
      return Promise.resolve()
    }),
  }
}

// Mock chrome API
const chromeMock = {
  runtime: {
    sendMessage: vi.fn(),
    onMessage: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
    getURL: vi.fn((path: string) => `chrome-extension://mock-id/${path}`),
  },
  storage: {
    local: createStorageArea(mockStorage),
    sync: createStorageArea(mockSyncStorage),
    session: createStorageArea(mockSessionStorage),
    onChanged: {
      addListener: vi.fn(),
      removeListener: vi.fn(),
    },
  },
  tabs: {
    query: vi.fn(),
    create: vi.fn(),
    sendMessage: vi.fn(),
  },
}

// 挂载到全局
;(global as any).chrome = chromeMock

// Mock adapterRegistry（用于测试 adapters/index.ts）
interface MockPlatformMeta {
  id: string
  name: string
  icon: string
  homepage: string
}

interface MockAdapter {
  checkAuth: ReturnType<typeof vi.fn>
  publish?: ReturnType<typeof vi.fn>
  init?: ReturnType<typeof vi.fn>
  meta?: MockPlatformMeta
}

const mockAdapterRegistry = {
  metas: [] as MockPlatformMeta[],
  adapters: {} as Record<string, MockAdapter>,
  runtime: null as any,
}

// Mock @ugaeo/core 模块
// 平台规则与规则适配是纯函数（不碰 chrome / DOM），直接透传真实实现，
// 免得每个用到它的测试都要自己 mock 一遍。
vi.mock('@ugaeo/core', async () => {
  const actual = await vi.importActual<typeof import('@ugaeo/core')>('@ugaeo/core')
  return {
    adapterRegistry: {
      setRuntime: vi.fn((runtime: any) => {
        mockAdapterRegistry.runtime = runtime
      }),
      register: vi.fn(),
      getAllMeta: vi.fn(() => mockAdapterRegistry.metas),
      get: vi.fn(async (platformId: string) => {
        const adapter = mockAdapterRegistry.adapters[platformId]
        if (adapter) {
          return {
            ...adapter,
            init: adapter.init || vi.fn().mockResolvedValue(undefined),
            meta: mockAdapterRegistry.metas.find(m => m.id === platformId),
          }
        }
        return null
      }),
    },
    // 与 core 里同名实现保持一致：本地导出工具不是内容平台，各类统计/列表都不算它
    LOCAL_TOOL_PLATFORM_IDS: ['zip-download'],
    isLocalToolPlatform: (platformId: string) => platformId === 'zip-download',
    // 规则表与适配（纯函数）
    PLATFORM_RULES: actual.PLATFORM_RULES,
    getPlatformRule: actual.getPlatformRule,
    // 平台目录与账号位（S1 台账口径）
    PLATFORM_CATALOG: actual.PLATFORM_CATALOG,
    CATALOG_PLATFORM_COUNT: actual.CATALOG_PLATFORM_COUNT,
    getCatalogEntry: actual.getCatalogEntry,
    getPlatformIntro: actual.getPlatformIntro,
    platformDisplayOrder: actual.platformDisplayOrder,
    PLATFORM_DISPLAY_ORDER: actual.PLATFORM_DISPLAY_ORDER,
    listRegistryPlatforms: actual.listRegistryPlatforms,
    listVideoPlatforms: actual.listVideoPlatforms,
    VIDEO_PLATFORM_COUNT: actual.VIDEO_PLATFORM_COUNT,
    isAdaptedPlatform: actual.isAdaptedPlatform,
    catalogConsistencyIssues: actual.catalogConsistencyIssues,
    ACCOUNT_ROLE_LABEL: actual.ACCOUNT_ROLE_LABEL,
    GEO_GRADE_LABEL: actual.GEO_GRADE_LABEL,
    buildSlotCode: actual.buildSlotCode,
    parseSlotCode: actual.parseSlotCode,
    defaultDailyQuota: actual.defaultDailyQuota,
    sortSlots: actual.sortSlots,
    // 创作：文章流水线 / 图文
    ARTICLE_TONE_LABEL: actual.ARTICLE_TONE_LABEL,
    ARTICLE_WORD_RANGE: actual.ARTICLE_WORD_RANGE,
    applyImages: actual.applyImages,
    checkArticle: actual.checkArticle,
    checkScore: actual.checkScore,
    countChinese: actual.countChinese,
    checkImageText: actual.checkImageText,
    emptyImageTextDraft: actual.emptyImageTextDraft,
    fallbackImagePrompt: actual.fallbackImagePrompt,
    imageTextScore: actual.imageTextScore,
    topIssue: actual.topIssue,
    IMAGE_TEXT_STYLES: actual.IMAGE_TEXT_STYLES,
    IMAGE_TEXT_LIMITS: actual.IMAGE_TEXT_LIMITS,
    IMAGE_TEXT_STYLE_PRESETS: actual.IMAGE_TEXT_STYLE_PRESETS,
    IMAGE_TEXT_PAGE_TYPES: actual.IMAGE_TEXT_PAGE_TYPES,
    IMAGE_TEXT_LAYOUTS: actual.IMAGE_TEXT_LAYOUTS,
    IMAGE_TEXT_PAGE_TYPE_LABEL: actual.IMAGE_TEXT_PAGE_TYPE_LABEL,
    IMAGE_TEXT_LAYOUT_LABEL: actual.IMAGE_TEXT_LAYOUT_LABEL,
    getImageTextStylePreset: actual.getImageTextStylePreset,
    resolveStylePresetId: actual.resolveStylePresetId,
    normalizeImageTextDraft: actual.normalizeImageTextDraft,
    resolvePageShape: actual.resolvePageShape,
    inferPageType: actual.inferPageType,
    inferPageLayout: actual.inferPageLayout,
    imageTextPrompt: actual.imageTextPrompt,
    parseImageText: actual.parseImageText,
    // 更新检查：版本号比较
    compareVersions: actual.compareVersions,
    normalizeVersion: actual.normalizeVersion,
    isNewerVersion: actual.isNewerVersion,
    platformPreconditions: actual.platformPreconditions,
    adaptTitle: actual.adaptTitle,
    countChars: actual.countChars,
    effectiveTitleMax: actual.effectiveTitleMax,
    truncateTitle: actual.truncateTitle,
    titleFromBody: actual.titleFromBody,
    // AI 默认配置（设置页与发布设置都要用）
    DEFAULT_AI_BASE_URL: actual.DEFAULT_AI_BASE_URL,
    AI_BASE_URL: actual.AI_BASE_URL,
    REMOTE_CONFIG_URL: actual.REMOTE_CONFIG_URL,
    OpenAIProcessor: actual.OpenAIProcessor,
    OpenAICompatibleClient: actual.OpenAICompatibleClient,
    htmlToMarkdown: actual.htmlToMarkdown,
    normalizeBaseUrl: actual.normalizeBaseUrl,
    splitModelCatalog: actual.splitModelCatalog,
    DEFAULT_AI_MODEL: actual.DEFAULT_AI_MODEL,
    // 归因短链站点
    TRACK_ORIGIN: actual.TRACK_ORIGIN,
    // AI 发布计划用的纯函数（标签数量、摘要长度、平台调性）
    tagCountFor: actual.tagCountFor,
    summaryMaxFor: actual.summaryMaxFor,
    platformStyleHint: actual.platformStyleHint,
    // 三层分层（可直发 / AI 自动发布 / 词条平台）与内容形态
    resolvePublishLayer: actual.resolvePublishLayer,
    groupByPublishLayer: actual.groupByPublishLayer,
    PLATFORM_PROFILES: actual.PLATFORM_PROFILES,
    getPlatformProfile: actual.getPlatformProfile,
    CONTENT_KIND_LABEL: actual.CONTENT_KIND_LABEL,
    // 效果追踪 / 归因（纯函数，页面与落库都直接透传真实实现）
    buildTrackingCode: actual.buildTrackingCode,
    buildAttributionLink: actual.buildAttributionLink,
    appendUtm: actual.appendUtm,
    appendCallToAction: actual.appendCallToAction,
    summarize: actual.summarize,
    byPlatform: actual.byPlatform,
    trendSeries: actual.trendSeries,
    contentStats: actual.contentStats,
    channelBreakdown: actual.channelBreakdown,
    funnel: actual.funnel,
    formatCompact: actual.formatCompact,
    rate: actual.rate,
    resolveInquiryContent: actual.resolveInquiryContent,
    buildReviewPrompt: actual.buildReviewPrompt,
    parseNextActions: actual.parseNextActions,
    interactionOf: actual.interactionOf,
    // 账号台账视图口径（分类 / 能力档位 / 活跃度 / 筛选）
    resolveAccountCategory: actual.resolveAccountCategory,
    resolveCapabilityTier: actual.resolveCapabilityTier,
    buildAccountActivity: actual.buildAccountActivity,
    buildAccountLog: actual.buildAccountLog,
    isAccountPending: actual.isAccountPending,
    filterAccounts: actual.filterAccounts,
    sortAccounts: actual.sortAccounts,
    sortAccounts: actual.sortAccounts,
    buildCategoryCounts: actual.buildCategoryCounts,
    buildTierCounts: actual.buildTierCounts,
    ACCOUNT_CATEGORY_LABEL: actual.ACCOUNT_CATEGORY_LABEL,
    CAPABILITY_TIER_LABEL: actual.CAPABILITY_TIER_LABEL,
    CAPABILITY_TIER_HINT: actual.CAPABILITY_TIER_HINT,
    getPlatformRule: actual.getPlatformRule,
    // 平台目录与账号位（S1 台账口径）
    PLATFORM_CATALOG: actual.PLATFORM_CATALOG,
    CATALOG_PLATFORM_COUNT: actual.CATALOG_PLATFORM_COUNT,
    getCatalogEntry: actual.getCatalogEntry,
    getPlatformIntro: actual.getPlatformIntro,
    platformDisplayOrder: actual.platformDisplayOrder,
    PLATFORM_DISPLAY_ORDER: actual.PLATFORM_DISPLAY_ORDER,
    listRegistryPlatforms: actual.listRegistryPlatforms,
    listVideoPlatforms: actual.listVideoPlatforms,
    VIDEO_PLATFORM_COUNT: actual.VIDEO_PLATFORM_COUNT,
    isAdaptedPlatform: actual.isAdaptedPlatform,
    catalogConsistencyIssues: actual.catalogConsistencyIssues,
    ACCOUNT_ROLE_LABEL: actual.ACCOUNT_ROLE_LABEL,
    GEO_GRADE_LABEL: actual.GEO_GRADE_LABEL,
    buildSlotCode: actual.buildSlotCode,
    parseSlotCode: actual.parseSlotCode,
    defaultDailyQuota: actual.defaultDailyQuota,
    sortSlots: actual.sortSlots,
    // 创作：文章流水线 / 图文
    ARTICLE_TONE_LABEL: actual.ARTICLE_TONE_LABEL,
    ARTICLE_WORD_RANGE: actual.ARTICLE_WORD_RANGE,
    applyImages: actual.applyImages,
    checkArticle: actual.checkArticle,
    checkScore: actual.checkScore,
    countChinese: actual.countChinese,
    checkImageText: actual.checkImageText,
    emptyImageTextDraft: actual.emptyImageTextDraft,
    fallbackImagePrompt: actual.fallbackImagePrompt,
    imageTextScore: actual.imageTextScore,
    topIssue: actual.topIssue,
    IMAGE_TEXT_STYLES: actual.IMAGE_TEXT_STYLES,
    IMAGE_TEXT_LIMITS: actual.IMAGE_TEXT_LIMITS,
    IMAGE_TEXT_STYLE_PRESETS: actual.IMAGE_TEXT_STYLE_PRESETS,
    IMAGE_TEXT_PAGE_TYPES: actual.IMAGE_TEXT_PAGE_TYPES,
    IMAGE_TEXT_LAYOUTS: actual.IMAGE_TEXT_LAYOUTS,
    IMAGE_TEXT_PAGE_TYPE_LABEL: actual.IMAGE_TEXT_PAGE_TYPE_LABEL,
    IMAGE_TEXT_LAYOUT_LABEL: actual.IMAGE_TEXT_LAYOUT_LABEL,
    getImageTextStylePreset: actual.getImageTextStylePreset,
    resolveStylePresetId: actual.resolveStylePresetId,
    normalizeImageTextDraft: actual.normalizeImageTextDraft,
    resolvePageShape: actual.resolvePageShape,
    inferPageType: actual.inferPageType,
    inferPageLayout: actual.inferPageLayout,
    imageTextPrompt: actual.imageTextPrompt,
    parseImageText: actual.parseImageText,
    // 更新检查：版本号比较
    compareVersions: actual.compareVersions,
    normalizeVersion: actual.normalizeVersion,
    isNewerVersion: actual.isNewerVersion,
    // v4 内容项目（状态机 / 工厂）
    PROJECT_TRANSITIONS: actual.PROJECT_TRANSITIONS,
    canTransition: actual.canTransition,
    deriveStatusFromJob: actual.deriveStatusFromJob,
    createProject: actual.createProject,
    createNextVersion: actual.createNextVersion,
    projectContentHash: actual.projectContentHash,
    // v4 知识库（切片 / BM25 / 检索 / 上下文）
    hashText: actual.hashText,
    normalizeKnowledgeText: actual.normalizeKnowledgeText,
    estimateTokens: actual.estimateTokens,
    chunkKnowledgeText: actual.chunkKnowledgeText,
    tokenize: actual.tokenize,
    bm25Rank: actual.bm25Rank,
    cosineSimilarity: actual.cosineSimilarity,
    compactBrandProfile: actual.compactBrandProfile,
    retrieveKnowledge: actual.retrieveKnowledge,
    buildKnowledgePrompt: actual.buildKnowledgePrompt,
    resolveKnowledgeRefs: actual.resolveKnowledgeRefs,
    readUsedRefIds: actual.readUsedRefIds,
    USED_REFS_OUTPUT_HINT: actual.USED_REFS_OUTPUT_HINT,
    KNOWLEDGE_PROMPT_GUARD: actual.KNOWLEDGE_PROMPT_GUARD,
    scoreAeo: actual.scoreAeo,
    // v4 M4/M5 新增纯函数
    preflightPublish: actual.preflightPublish,
    IMAGE_TEXT_PLATFORMS: actual.IMAGE_TEXT_PLATFORMS,
    resolveLeadAttribution: actual.resolveLeadAttribution,
    keywordSet: actual.keywordSet,
    jaccardSimilarity: actual.jaccardSimilarity,
    leadDedupeKey: actual.leadDedupeKey,
    readAttributionCode: actual.readAttributionCode,
    normalizePhone: actual.normalizePhone,
    normalizeWechat: actual.normalizeWechat,
    normalizeEmail: actual.normalizeEmail,
    parseLeadExtract: actual.parseLeadExtract,
    parseWeeklyReview: actual.parseWeeklyReview,
    buildGrowthReport: actual.buildGrowthReport,
    buildKnowledgeRoi: actual.buildKnowledgeRoi,
    buildReviewDigest: actual.buildReviewDigest,
    publishedResultsOf: actual.publishedResultsOf,
    isQualifiedLead: actual.isQualifiedLead,
    leadExtractPrompt: actual.leadExtractPrompt,
    weeklyReviewPrompt: actual.weeklyReviewPrompt,
    // v4 M6
    DEFAULT_AI_MODELS: actual.DEFAULT_AI_MODELS,
    TIER_MODEL_DEFAULTS: actual.TIER_MODEL_DEFAULTS,
    EMBEDDING_MODEL: actual.EMBEDDING_MODEL,
    DEFAULT_PROMOTION_THRESHOLDS: actual.DEFAULT_PROMOTION_THRESHOLDS,
    DEFAULT_MODEL_PRICES: actual.DEFAULT_MODEL_PRICES,
    complexityOfTask: actual.complexityOfTask,
    applyTier: actual.applyTier,
    resolveModel: actual.resolveModel,
    pickTierModel: actual.pickTierModel,
    describeRouting: actual.describeRouting,
    describeTier: actual.describeTier,
    AI_FUNCTIONS: actual.AI_FUNCTIONS,
    aiFunctionOfTask: actual.aiFunctionOfTask,
    aiFunctionModel: actual.aiFunctionModel,
    estimateCost: actual.estimateCost,
    findModelPrice: actual.findModelPrice,
    summarizeUsage: actual.summarizeUsage,
    isBudgetExceeded: actual.isBudgetExceeded,
    mergeAeoJudgement: actual.mergeAeoJudgement,
    aeoSimulatePrompt: actual.aeoSimulatePrompt,
    parseAeoSimulate: actual.parseAeoSimulate,
    aeoJudgePrompt: actual.aeoJudgePrompt,
    parseAeoJudge: actual.parseAeoJudge,
    aeoRevisePrompt: actual.aeoRevisePrompt,
    rewardScore: actual.rewardScore,
    checkGuardrails: actual.checkGuardrails,
    decidePromotion: actual.decidePromotion,
    buildPolicyRulesFromItems: actual.buildPolicyRulesFromItems,
    mergeActivePolicyRules: actual.mergeActivePolicyRules,
    // v5.1 热榜 / 选题 / 模板
    HOT_PLATFORMS: actual.HOT_PLATFORMS,
    HOT_PLATFORM_IDS: actual.HOT_PLATFORM_IDS,
    hotPlatformName: actual.hotPlatformName,
    formatHeat: actual.formatHeat,
    parseWeibo: actual.parseWeibo,
    parseDouyin: actual.parseDouyin,
    parseZhihu: actual.parseZhihu,
    parseBilibili: actual.parseBilibili,
    parseBilibiliVideos: actual.parseBilibiliVideos,
    // v5.2 编辑 v1：配图资产与大纲
    ASSET_SCHEME: actual.ASSET_SCHEME,
    assetUrl: actual.assetUrl,
    resolveAssets: actual.resolveAssets,
    extractAssetIds: actual.extractAssetIds,
    articleOutlinePrompt: actual.articleOutlinePrompt,
    parseArticleOutline: actual.parseArticleOutline,
    parseBaidu: actual.parseBaidu,
    parseToutiao: actual.parseToutiao,
    parse60s: actual.parse60s,
    parse60sV3List: actual.parse60sV3List,
    parseBilibiliAppTrending: actual.parseBilibiliAppTrending,
    BUILTIN_VIRAL_TEMPLATES: actual.BUILTIN_VIRAL_TEMPLATES,
    parseViralTopics: actual.parseViralTopics,
    parseViralExtract: actual.parseViralExtract,
    viralTopicsPrompt: actual.viralTopicsPrompt,
    viralExtractPrompt: actual.viralExtractPrompt,
    // v5.2：模板 / 潜力自检 / 校准
    ARTICLE_LENGTH_OPTIONS: actual.ARTICLE_LENGTH_OPTIONS,
    WRITE_PLATFORMS: actual.WRITE_PLATFORMS,
    TEMPLATE_KIND_LABEL: actual.TEMPLATE_KIND_LABEL,
    VIRAL_PLATFORM_PROFILES: actual.VIRAL_PLATFORM_PROFILES,
    platformDisplayName: actual.platformDisplayName,
    POTENTIAL_WEIGHTS: actual.POTENTIAL_WEIGHTS,
    POTENTIAL_DIMENSION_LABEL: actual.POTENTIAL_DIMENSION_LABEL,
    POTENTIAL_LEVEL_LABEL: actual.POTENTIAL_LEVEL_LABEL,
    checkPotential: actual.checkPotential,
    scoreTitleStrength: actual.scoreTitleStrength,
    levelOfScore: actual.levelOfScore,
    readPotentialCheck: actual.readPotentialCheck,
    buildCalibrationSamples: actual.buildCalibrationSamples,
    evaluateCalibration: actual.evaluateCalibration,
    computeTemplateStats: actual.computeTemplateStats,
    CALIBRATION_MIN_SAMPLE: actual.CALIBRATION_MIN_SAMPLE,
    CALIBRATION_WEAK_RHO: actual.CALIBRATION_WEAK_RHO,
    spearmanCorrelation: actual.spearmanCorrelation,
    // v4 P1：图片包 / 文档导入 / .ugaeo 包
    PackageError: actual.PackageError,
    buildPackage: actual.buildPackage,
    inspectPackage: actual.inspectPackage,
    computeChecksum: actual.computeChecksum,
    buildImagePackZip: actual.buildImagePackZip,
    extractDocxText: actual.extractDocxText,
    htmlDocumentToText: actual.htmlDocumentToText,
  }
})

// Mock analytics（避免实际追踪）
vi.mock('../src/lib/analytics', () => ({
  trackSyncStart: vi.fn().mockResolvedValue(undefined),
  trackPlatformSync: vi.fn().mockResolvedValue(undefined),
  trackSyncComplete: vi.fn().mockResolvedValue(undefined),
  trackPlatformCombination: vi.fn().mockResolvedValue(undefined),
  trackUsageTime: vi.fn().mockResolvedValue(undefined),
  trackMilestone: vi.fn().mockResolvedValue(undefined),
  trackAuthCheck: vi.fn().mockResolvedValue(undefined),
  updateCumulativeStats: vi.fn().mockResolvedValue(undefined),
  inferErrorType: vi.fn((error: string) => error),
}))

// Mock runtime
vi.mock('../src/runtime/extension', () => ({
  createExtensionRuntime: vi.fn(() => ({
    fetch: vi.fn(),
    uploadImage: vi.fn(),
    getCookies: vi.fn(),
  })),
}))

// Mock logger
vi.mock('../src/lib/logger', () => ({
  createLogger: vi.fn(() => ({
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  })),
}))

// 导出以便测试中使用
export { chromeMock, mockStorage, mockSyncStorage, mockSessionStorage, mockAdapterRegistry }

// 每个测试前重置
beforeEach(() => {
  vi.clearAllMocks()
  // 清空 mock storage
  Object.keys(mockStorage).forEach(key => delete mockStorage[key])
  Object.keys(mockSyncStorage).forEach(key => delete mockSyncStorage[key])
  Object.keys(mockSessionStorage).forEach(key => delete mockSessionStorage[key])
})
