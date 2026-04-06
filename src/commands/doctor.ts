import { Command } from 'commander';
import axios from 'axios';
import chalk from 'chalk';
import {
  hasGlobalConfig,
  hasLocalConfig,
  getGlobalConfigPath,
  getLocalConfigPath,
  loadConfig,
  getMissingConfigKeys,
  isConfigComplete,
  getConfigSource,
} from '../utils/config-path';

function mask(value: string): string {
  if (!value || value.length <= 4) return '****';
  return value.slice(0, 4) + '****';
}

interface CheckResult {
  label: string;
  ok: boolean;
  detail: string;
  fix?: string;
}

export function registerDoctor(program: Command): void {
  program
    .command('doctor')
    .description('诊断配置和连接问题')
    .action(async () => {
      const stderr = process.stderr;
      stderr.write(chalk.bold('\n  Lark Project CLI 诊断\n\n'));

      const results: CheckResult[] = [];

      // 1. 检查配置文件
      const globalExists = hasGlobalConfig();
      const localExists = hasLocalConfig();
      results.push({
        label: '全局配置文件',
        ok: globalExists,
        detail: globalExists ? getGlobalConfigPath() : '不存在',
        fix: globalExists ? undefined : '运行 lark-project setup 创建配置',
      });

      if (localExists) {
        results.push({
          label: '项目级配置 (覆盖)',
          ok: true,
          detail: getLocalConfigPath(),
        });
      }

      // 2. 检查必填项
      const config = loadConfig();
      const missing = getMissingConfigKeys(config);
      results.push({
        label: '必填配置项',
        ok: missing.length === 0,
        detail: missing.length === 0
          ? '全部就绪'
          : `缺少: ${missing.join(', ')}`,
        fix: missing.length > 0 ? '运行 lark-project setup 补充配置' : undefined,
      });

      // 3. 显示当前配置值（脱敏）
      if (isConfigComplete(config)) {
        stderr.write(chalk.bold('  当前配置:\n'));
        stderr.write(`    配置来源:      ${getConfigSource()}\n`);
        stderr.write(`    BASE_URL:      ${config.LARK_BASE_URL || 'https://project.feishu.cn'}\n`);
        stderr.write(`    PROJECT_KEY:   ${config.LARK_PROJECT_KEY}\n`);
        stderr.write(`    PLUGIN_ID:     ${mask(config.LARK_PLUGIN_ID)}\n`);
        stderr.write(`    PLUGIN_SECRET: ${mask(config.LARK_PLUGIN_SECRET)}\n`);
        stderr.write(`    USER_KEY:      ${mask(config.LARK_USER_KEY)}\n`);
        stderr.write('\n');
      }

      // 4. 网络连通性
      const baseUrl = config.LARK_BASE_URL || 'https://project.feishu.cn';
      try {
        await axios.get(baseUrl, { timeout: 10000, maxRedirects: 5, validateStatus: () => true });
        results.push({
          label: '网络连通性',
          ok: true,
          detail: `${baseUrl} 可达`,
        });
      } catch (err: any) {
        let detail = '无法连接';
        let fix = '检查网络连接';
        if (err.code === 'ENOTFOUND') {
          detail = '域名解析失败';
          fix = '检查 DNS 配置和网络连接';
        } else if (err.code === 'ETIMEDOUT' || err.code === 'ECONNABORTED') {
          detail = '连接超时';
          fix = '如在内网环境，设置 HTTPS_PROXY 环境变量';
        } else if (err.code === 'ECONNREFUSED') {
          detail = '连接被拒绝';
          fix = '检查 BASE_URL 是否正确';
        }
        results.push({ label: '网络连通性', ok: false, detail, fix });
      }

      // 5. 插件凭据验证
      if (config.LARK_PLUGIN_ID && config.LARK_PLUGIN_SECRET) {
        try {
          const resp = await axios.post(`${baseUrl}/open_api/authen/plugin_token`, {
            plugin_id: config.LARK_PLUGIN_ID,
            plugin_secret: config.LARK_PLUGIN_SECRET,
            type: 1,
          }, { timeout: 15000 });

          const token = resp.data?.data?.token;
          if (token) {
            results.push({
              label: '插件凭据',
              ok: true,
              detail: 'Token 获取成功',
            });

            // 6. 用户权限验证
            if (config.LARK_PROJECT_KEY && config.LARK_USER_KEY) {
              try {
                const typesResp = await axios.get(
                  `${baseUrl}/open_api/${config.LARK_PROJECT_KEY}/work_item/all-types`,
                  {
                    headers: {
                      'X-Plugin-Token': token,
                      'X-User-Key': config.LARK_USER_KEY,
                    },
                    timeout: 15000,
                  },
                );
                const types = typesResp.data?.data;
                results.push({
                  label: 'API 访问',
                  ok: Array.isArray(types),
                  detail: Array.isArray(types)
                    ? `正常，发现 ${types.length} 种工作项类型`
                    : '返回数据格式异常',
                });
              } catch (err: any) {
                const status = err.response?.status;
                let detail = err.message;
                let fix: string | undefined;
                if (status === 403) {
                  detail = '权限不足(403)';
                  fix = '检查插件是否已授权访问该空间';
                } else if (status === 401) {
                  detail = '认证失败(401)';
                  fix = 'User Key 可能不正确，重新运行 lark-project setup';
                }
                results.push({ label: 'API 访问', ok: false, detail, fix });
              }
            }
          } else {
            results.push({
              label: '插件凭据',
              ok: false,
              detail: resp.data?.err_msg || '返回数据中无 token',
              fix: '检查 Plugin ID 和 Secret 是否正确',
            });
          }
        } catch (err: any) {
          results.push({
            label: '插件凭据',
            ok: false,
            detail: err.response?.data?.err_msg || err.message,
            fix: '检查 Plugin ID 和 Secret 是否正确',
          });
        }
      }

      // 输出结果
      stderr.write(chalk.bold('  诊断结果:\n\n'));
      let hasIssue = false;
      for (const r of results) {
        const icon = r.ok ? chalk.green('  ✓') : chalk.red('  ✗');
        stderr.write(`${icon} ${r.label}: ${r.detail}\n`);
        if (!r.ok && r.fix) {
          stderr.write(chalk.yellow(`    → ${r.fix}\n`));
          hasIssue = true;
        }
      }

      stderr.write('\n');
      if (!hasIssue) {
        stderr.write(chalk.green('  一切正常!\n\n'));
      } else {
        stderr.write(chalk.yellow('  发现问题，请按上述建议修复\n\n'));
      }
    });
}
