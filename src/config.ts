import { loadConfig } from './utils/config-path';

// 加载配置: 环境变量 > 项目级 .env > 全局 ~/.lark-project/config
const fileConfig = loadConfig();

// 环境变量优先覆盖文件配置
function envOr(key: string, fallback: string): string {
  return process.env[key] || fileConfig[key] || fallback;
}

// Lark Project API 配置
export const API_CONFIG = {
  BASE_URL: envOr('LARK_BASE_URL', 'https://project.feishu.cn'),
  PROJECT_KEY: envOr('LARK_PROJECT_KEY', ''),
  PLUGIN_ID: envOr('LARK_PLUGIN_ID', ''),
  PLUGIN_SECRET: envOr('LARK_PLUGIN_SECRET', ''),
  USER_KEY: envOr('LARK_USER_KEY', ''),
};

// 批量处理配置
export const BATCH_CONFIG = {
  BATCH_SIZE: 5,
  MAX_DELAY: 500,
  MIN_DELAY: 300,
};

// 运行时 type_key 缓存（由 API 动态填充）
const _typeKeyCache: Record<string, string> = {};

/**
 * 批量设置 api_name → type_key 映射（由 API 调用结果填充）
 */
export function setTypeKeyMapping(mapping: Record<string, string>): void {
  Object.assign(_typeKeyCache, mapping);
}

/**
 * 检查 type_key 缓存是否已初始化
 */
export function isTypeKeyMappingLoaded(): boolean {
  return Object.keys(_typeKeyCache).length > 0;
}

// 中文别名 → api_name 映射
export const TYPE_ALIAS: Record<string, string> = {
  '用户故事': 'story',
  '故事': 'story',
  '缺陷': 'issue',
  'bug': 'issue',
  'Bug': 'issue',
  '工单': 'workorder',
  '迭代': 'sprint',
  '史诗': 'system_epic',
  '特性': 'characteristic_',
  '发布版本': 'version',
  '版本': 'version',
  '线上更新': 'update',
  '线上系统更新': 'update',
  '任务': 'sub_task',
  '需求池': 'backlog',
  '测试计划': 'test_plans',
  '用例管理': 'test_cases_set',
  '客户': 'client',
  '合同': 'contract',
  '回款': 'refund',
};

/**
 * 解析工作项类型：支持 api_name 和中文别名
 * @returns api_name
 */
export function resolveTypeKey(input: string): string {
  if (TYPE_ALIAS[input]) {
    return TYPE_ALIAS[input];
  }
  return input;
}

/**
 * 获取工作项类型的 type_key（用于 API 调用）
 * 优先从运行时缓存查找，未命中则返回 apiName 本身
 */
export function getTypeKey(apiName: string): string {
  return _typeKeyCache[apiName] || apiName;
}
