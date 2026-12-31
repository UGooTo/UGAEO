/**
 * 内置爆款文章模板（v5.1：8 个精选：3 标题公式 + 3 结构骨架 + 1 钩子 + 1 CTA）
 * 「我的模板」由「拆解我的高表现内容」生成，存 viralTemplates 表，不混在这里。
 */
import type { ViralTemplate } from '../topics/types'

function tpl(
  id: string,
  kind: ViralTemplate['kind'],
  name: string,
  formula: string,
  example: string,
  description: string
): ViralTemplate {
  return {
    id: `builtin-${id}`,
    kind,
    name,
    formula,
    example,
    description,
    platforms: [],
    source: 'builtin',
    createdAt: 0,
    updatedAt: 0,
  }
}

export const BUILTIN_VIRAL_TEMPLATES: ViralTemplate[] = [
  tpl('t1', 'title', '数字清单', '{数字} 个 {人群} 不知道的 {主题} 干货', '5 个新媒体运营不知道的标题避坑清单', '数量感强，点击预期明确'),
  tpl('t2', 'title', '反常识', '为什么 {常识做法} 反而让 {结果} 更差', '为什么每天日更反而让账号数据更差', '制造认知冲突，适合观点型内容'),
  tpl('t3', 'title', '结果前置', '我用 {方法} 把 {指标} 从 {A} 做到 {B}', '我用一张选题表把询盘从每月 3 条做到 18 条', '先给结果，再给方法，适合案例复盘'),
  tpl('t4', 'structure', '清单体', '开头点出 {读者痛点} → 3–5 个要点，每个要点 = {结论} + {解释} + {例子} → 结尾 {行动引导}', '总-分-总：先给结论，再逐条展开', '信息密度高，适合干货与工具类'),
  tpl('t5', 'structure', '教程体', '准备 {前提} → 步骤 1/2/3（每步写清动作与检查点）→ 常见问题 FAQ → 行动引导', '准备账号 → 建资料库 → 生成 → 发布', '适合工具教学与流程类选题'),
  tpl('t6', 'structure', '观点体', '现象 {大家怎么做} → 反例 {为什么不对} → 本质 {原因} → 3 条可执行建议', '现象-反例-本质-建议', '适合建立专业认知与信任'),
  tpl('t7', 'hook', '痛点场景开场', '开头先写一个读者正在经历的具体场景（时间 + 地点 + 卡住的瞬间），再引出问题', '「晚上十点，你还在改第 8 版标题…」', '降低滑走率，代入感强'),
  tpl('t8', 'cta', '评论区提问', '结尾抛一个二选一问题，引导读者在评论区回答', '「你更怕没选题，还是更怕写不完？」', '提升评论与互动权重'),
]
