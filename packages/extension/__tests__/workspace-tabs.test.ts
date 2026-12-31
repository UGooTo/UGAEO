import { describe, expect, it } from 'vitest'
import { existsSync, readFileSync } from 'node:fs'

const read = (p: string) => readFileSync(p, 'utf8')

describe('V5-1 找选题入口与模块守卫', () => {
  it('创作页顶部有「写作 / 找选题」两个 Tab，找选题渲染 FindTopics，知识引用改为选择器', () => {
    const workspace = read('src/console/pages/Workspace.tsx')
    expect(workspace).toContain('写作')
    expect(workspace).toContain('找选题')
    expect(workspace).toContain('FindTopics')
    expect(workspace).toContain("searchParams.get('tab') === 'topics'")
    expect(workspace).toContain('KnowledgeScopePicker')
    expect(workspace).not.toContain('参考我的知识库')
  })

  it('找选题三件套存在且关键交互齐全', () => {
    expect(existsSync('src/console/components/topics/FindTopics.tsx')).toBe(true)
    expect(existsSync('src/console/components/topics/HotBoardGrid.tsx')).toBe(true)
    expect(existsSync('src/console/components/topics/TopicList.tsx')).toBe(true)
    expect(existsSync('src/console/components/KnowledgeScopePicker.tsx')).toBe(true)
    const grid = read('src/console/components/topics/HotBoardGrid.tsx')
    const topics = read('src/console/components/topics/TopicList.tsx')
    const find = read('src/console/components/topics/FindTopics.tsx')
    expect(grid).toContain('热点雷达')
    expect(grid).toContain('刷新')
    expect(grid).toContain('缓存')
    expect(topics).toContain('选题库')
    expect(topics).toContain('AI 推荐选题')
    expect(topics).toContain('拆解我的内容')
    expect(find).toContain("type: 'viralTopics'")
    expect(find).toContain("type: 'viralExtract'")
    expect(find).toContain('buildKnowledgeRoi')
  })

  it('总控台快捷入口与热点点击指向 /workspace?tab=，且不再引用旧热榜模块', () => {
    const dash = read('src/console/pages/Dashboard.tsx')
    expect(dash).toContain('/workspace?tab=topics')
    expect(dash).toContain('/workspace?tab=write&topic=')
    expect(dash).not.toContain("from '../lib/hotlist'")
    expect(dash).toContain('listTopicIdeas')
  })

  it('HotService 三层（worker → direct → cache）与 Worker 源码存在', () => {
    const service = read('src/lib/hotlist/service.ts')
    expect(service).toContain("source: 'worker'")
    expect(service).toContain("source: 'direct'")
    expect(service).toContain("source: 'cache'")
    expect(service).toContain('HOTLIST_PROXY_COOLDOWN_MS')
    expect(existsSync('../../workers/hotlist/src/index.ts')).toBe(true)
    expect(existsSync('../../workers/hotlist/wrangler.toml')).toBe(true)
    expect(read('src/console/lib/nav.ts')).not.toContain('找选题')
  })
})
