import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as dotenv from 'dotenv';

/**
 * 全局配置目录: ~/.lark-project/
 */
const GLOBAL_CONFIG_DIR = path.join(os.homedir(), '.lark-project');
const GLOBAL_CONFIG_FILE = path.join(GLOBAL_CONFIG_DIR, 'config');

/**
 * 项目级配置文件（当前工作目录下的 .env）
 */
const LOCAL_ENV_FILE = path.join(process.cwd(), '.env');

/**
 * 确保全局配置目录存在
 */
export function ensureConfigDir(): void {
  if (!fs.existsSync(GLOBAL_CONFIG_DIR)) {
    fs.mkdirSync(GLOBAL_CONFIG_DIR, { mode: 0o700, recursive: true });
  }
}

/**
 * 获取全局配置目录路径
 */
export function getConfigDir(): string {
  return GLOBAL_CONFIG_DIR;
}

/**
 * 获取全局配置文件路径
 */
export function getGlobalConfigPath(): string {
  return GLOBAL_CONFIG_FILE;
}

/**
 * 获取项目级配置文件路径
 */
export function getLocalConfigPath(): string {
  return LOCAL_ENV_FILE;
}

/**
 * 检查全局配置是否存在
 */
export function hasGlobalConfig(): boolean {
  return fs.existsSync(GLOBAL_CONFIG_FILE);
}

/**
 * 检查项目级配置是否存在
 */
export function hasLocalConfig(): boolean {
  return fs.existsSync(LOCAL_ENV_FILE);
}

/**
 * 加载配置：项目级 .env 优先覆盖全局配置
 *
 * 优先级: 环境变量 > 项目级 .env > 全局 ~/.lark-project/config
 */
export function loadConfig(): Record<string, string> {
  let config: Record<string, string> = {};

  // 1. 先读全局配置作为基础
  if (fs.existsSync(GLOBAL_CONFIG_FILE)) {
    const content = fs.readFileSync(GLOBAL_CONFIG_FILE, 'utf-8');
    config = { ...config, ...dotenv.parse(content) };
  }

  // 2. 项目级 .env 覆盖
  if (fs.existsSync(LOCAL_ENV_FILE)) {
    const content = fs.readFileSync(LOCAL_ENV_FILE, 'utf-8');
    config = { ...config, ...dotenv.parse(content) };
  }

  return config;
}

/**
 * 将配置写入全局配置文件
 */
export function writeGlobalConfig(values: Record<string, string>): void {
  ensureConfigDir();

  // 读取已有配置并合并
  let existing: Record<string, string> = {};
  if (fs.existsSync(GLOBAL_CONFIG_FILE)) {
    const content = fs.readFileSync(GLOBAL_CONFIG_FILE, 'utf-8');
    existing = dotenv.parse(content);
  }

  const merged = { ...existing, ...values };
  const lines = Object.entries(merged)
    .map(([key, value]) => `${key}="${value}"`)
    .join('\n');

  fs.writeFileSync(GLOBAL_CONFIG_FILE, lines + '\n', { encoding: 'utf-8', mode: 0o600 });
}

/**
 * 读取全局配置
 */
export function readGlobalConfig(): Record<string, string> {
  if (!fs.existsSync(GLOBAL_CONFIG_FILE)) return {};
  const content = fs.readFileSync(GLOBAL_CONFIG_FILE, 'utf-8');
  return dotenv.parse(content);
}

/**
 * 检查配置是否完整（必填项是否存在）
 */
export function isConfigComplete(config?: Record<string, string>): boolean {
  const c = getEffectiveConfig(config);
  const required = ['LARK_PROJECT_KEY', 'LARK_PLUGIN_ID', 'LARK_PLUGIN_SECRET', 'LARK_USER_KEY'];
  return required.every(key => !!c[key]);
}

/**
 * 返回缺失的必填配置项
 */
export function getMissingConfigKeys(config?: Record<string, string>): string[] {
  const c = getEffectiveConfig(config);
  const required = ['LARK_PROJECT_KEY', 'LARK_PLUGIN_ID', 'LARK_PLUGIN_SECRET', 'LARK_USER_KEY'];
  return required.filter(key => !c[key]);
}

/** 与 ApiClient 一致：进程环境变量优先于传入或文件配置。 */
export function getEffectiveConfig(config?: Record<string, string>): Record<string, string> {
  const environmentConfig: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === 'string' && value.length > 0) environmentConfig[key] = value;
  }
  return { ...(config || loadConfig()), ...environmentConfig };
}

/**
 * 获取当前生效的配置来源描述
 */
export function getConfigSource(): string {
  if (hasLocalConfig()) return `项目级 (${LOCAL_ENV_FILE})`;
  if (hasGlobalConfig()) return `全局 (${GLOBAL_CONFIG_FILE})`;
  return '未配置';
}
