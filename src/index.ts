/**
 * lark-project-cli 库入口
 * 供外部项目 import 使用
 */

// API 客户端
export { ApiClient, getApiClient } from './services/api-client';
export type { ApiClientConfig } from './services/api-client';

// 配置
export { API_CONFIG, BATCH_CONFIG, TYPE_ALIAS, resolveTypeKey, getTypeKey, setTypeKeyMapping, isTypeKeyMappingLoaded } from './config';

// 类型
export * from './types';

// 工具函数
export { CacheService } from './utils/cache';
export { processBatch } from './utils/batch';
export { isInQuarter, getCurrentQuarter, getQuarterRange, parsePeriod } from './utils/quarter';
export type { QuarterType } from './utils/quarter';

// 格式化输出
export { output, log, logVerbose, logError, logSuccess, logWarning } from './formatter';
export type { OutputFormat } from './formatter';
