/**
 * 产品重构（v4）特征开关
 *
 * 默认关闭的能力不得在主流程露出任何入口；打开时也必须保持本地模式可用。
 * 细节见 docs/产品迭代开发方案-v4-终极执行版.md §11-M0。
 */
export const ENABLE_CASDOOR = false
// M7：自研 UG 通行证（Passkey + 邮箱验证码）上线，登录可选，本地模式始终可用
export const ACCOUNT_ENABLED = true
export const ENABLE_KNOWLEDGE = true
export const ENABLE_AEO = true
