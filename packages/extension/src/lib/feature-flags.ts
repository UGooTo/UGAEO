/**
 * 产品特征开关（v4）
 *
 * 默认关闭的能力不得在主流程露出任何入口；打开时也必须保持本地模式可用。
 * 说明：自研账号服务与旧 Casdoor 已整体清理（2027-01-01），登录/用户管理后续再立项；
 * 当前版本完全本地使用，官方鱼骨API 只依赖本机保存的 Key。
 */
export const ENABLE_KNOWLEDGE = true
export const ENABLE_AEO = true
// v5.1：找选题（热点雷达 + 选题库 + 知识引用选择器）；出问题可一键回退旧创作页
export const ENABLE_TOPIC_LIBRARY = true
