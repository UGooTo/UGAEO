/**
 * AI 功能清单（分功能模型）
 *
 * 设置里允许按功能单独指定模型：不同功能的输出长度、是否需要思考、对速度与
 * 成本的敏感度差别很大。留空时回退「档位默认 / 全局逻辑文本模型」。
 */

/** 分功能模型的粒度：把同性质、同参数的 AI 任务归到一组，设置界面不至于铺 25 行下拉 */
export type AIFunctionId =
  | 'topics'
  | 'article'
  | 'imagetext'
  | 'short'
  | 'review'
  | 'chat'
  | 'image'
  | 'embedding'

export interface AIFunctionDef {
  id: AIFunctionId
  /** 设置界面显示的短名 */
  label: string
  /** 说明：这组包含哪些 UGAEO 功能 */
  hint: string
  /** 归属的后台任务类型（与 ai-service 的 AITask.type 对齐） */
  taskTypes: string[]
  /** 模型类型：决定下拉数据来自文本模型库还是生图模型库 */
  kind: 'text' | 'image' | 'embedding'
}

/** 覆盖 UGAEO 的全部 AI 功能 */
export const AI_FUNCTIONS: AIFunctionDef[] = [
  {
    id: 'topics',
    label: '找选题',
    hint: 'AI 推荐选题（viralTopics）、拆解我的内容（viralExtract）',
    taskTypes: ['viralTopics', 'viralExtract'],
    kind: 'text',
  },
  {
    id: 'article',
    label: '文章创作',
    hint: '爆款文章长文生成、文章大纲、一键成稿、正文改写、跨平台适配',
    taskTypes: ['illustrated', 'draft', 'articleOutline', 'rewrite', 'adapt'],
    kind: 'text',
  },
  {
    id: 'imagetext',
    label: '图文卡片',
    hint: '爆款图文策划（标题、文案、话题、每页要点与画面描述）',
    taskTypes: ['imagetext'],
    kind: 'text',
  },
  {
    id: 'short',
    label: '标题 / 摘要 / 标签 / 发布计划',
    hint: '短输出任务，批量自动发布时一次生成 brief',
    taskTypes: ['title', 'summary', 'tags', 'brief'],
    kind: 'text',
  },
  {
    id: 'review',
    label: '复盘 · 评分 · 审改',
    hint: '周复盘、AEO 预演与评分、定向修订、线索提取、品牌档案',
    taskTypes: ['weeklyReview', 'judge', 'aeoSimulate', 'revise', 'leadExtract', 'brandProfile'],
    kind: 'text',
  },
  {
    id: 'chat',
    label: 'AI 对话',
    hint: '控制台 AI 对话页与其他自由对话',
    taskTypes: ['chat'],
    kind: 'text',
  },
  {
    id: 'image',
    label: 'AI 配图 / 生图',
    hint: '文章配图、图文封面与成片（走 /images/generations）',
    taskTypes: ['image'],
    kind: 'image',
  },
  {
    id: 'embedding',
    label: '知识库向量',
    hint: '知识库向量检索（不可用时自动退回本地 BM25）',
    taskTypes: ['embedding'],
    kind: 'embedding',
  },
]

/** 分功能模型覆盖表：键为 AIFunctionId，值为模型 id；留空或缺失表示跟随档位 */
export type AIFunctionModels = Partial<Record<AIFunctionId, string>>

const TASK_FUNCTION_MAP: Record<string, AIFunctionId> = (() => {
  const map: Record<string, AIFunctionId> = {}
  for (const fn of AI_FUNCTIONS) {
    for (const taskType of fn.taskTypes) map[taskType] = fn.id
  }
  return map
})()

/** 任务类型 → 所属 AI 功能；未知任务归入「文章创作」组 */
export function aiFunctionOfTask(taskType: string): AIFunctionId {
  return TASK_FUNCTION_MAP[taskType] || 'article'
}

/** 取某个功能的模型名（未指定或空白返回 undefined） */
export function aiFunctionModel(models: AIFunctionModels | undefined, id: AIFunctionId): string | undefined {
  const value = models?.[id]
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}
