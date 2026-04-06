import { Command } from 'commander';
import axios from 'axios';
import chalk from 'chalk';
import { ask, askRequired, askSecretRequired, confirm, select } from '../utils/prompt';
import {
  getGlobalConfigPath,
  readGlobalConfig,
  writeGlobalConfig,
} from '../utils/config-path';

const ENV_PATH = getGlobalConfigPath();

// ===== 工具函数 =====

function mask(value: string): string {
  if (!value || value.length <= 4) return '****';
  return value.slice(0, 4) + '****';
}

function extractProjectKey(input: string): string | null {
  const match = input.match(/project\.larksuite\.com\/([a-zA-Z0-9_-]+)/);
  return match ? match[1] : null;
}

function loadExistingEnv(): Record<string, string> {
  return readGlobalConfig();
}

function writeEnvFile(newValues: Record<string, string>): void {
  writeGlobalConfig(newValues);
}

/**
 * 格式化网络错误，给出具体排查建议
 */
function formatNetworkError(err: any): string {
  if (err.code === 'ECONNREFUSED') {
    return '连接被拒绝 — 请检查 BASE_URL 是否正确';
  }
  if (err.code === 'ENOTFOUND') {
    return '域名解析失败 — 请检查网络连接和 DNS 配置';
  }
  if (err.code === 'ETIMEDOUT' || err.code === 'ECONNABORTED' || err.message?.includes('timeout')) {
    return '连接超时 — 如在内网环境，请设置 HTTPS_PROXY 环境变量后重试';
  }
  if (err.response?.status === 403) {
    return '权限不足(403) — 请确认插件已授权访问该空间，并在插件管理中检查权限范围';
  }
  if (err.response?.status === 401) {
    return '认证失败(401) — Plugin ID 或 Secret 不正确';
  }
  if (err.response?.data?.err_msg) {
    return err.response.data.err_msg;
  }
  return err.message || String(err);
}

// ===== API 调用 =====

async function verifyPluginCredentials(
  baseUrl: string,
  pluginId: string,
  pluginSecret: string,
): Promise<{ success: boolean; token?: string; error?: string }> {
  try {
    const response = await axios.post(`${baseUrl}/open_api/authen/plugin_token`, {
      plugin_id: pluginId,
      plugin_secret: pluginSecret,
      type: 1,
    }, { timeout: 15000 });

    const token = response.data?.data?.token;
    if (token) {
      return { success: true, token };
    }
    return { success: false, error: response.data?.err_msg || '返回数据中无 token' };
  } catch (err: any) {
    return { success: false, error: formatNetworkError(err) };
  }
}

async function fetchTeamMembers(
  baseUrl: string,
  projectKey: string,
  token: string,
): Promise<{ user_key: string; name?: string; name_en?: string; role?: string }[]> {
  try {
    const response = await axios.get(
      `${baseUrl}/open_api/${projectKey}/teams/all`,
      {
        headers: {
          'X-Plugin-Token': token,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      },
    );
    const data = response.data?.data;
    if (Array.isArray(data)) return data;
    return [];
  } catch {
    return [];
  }
}

async function smokeTest(
  baseUrl: string,
  projectKey: string,
  token: string,
  userKey: string,
): Promise<{ success: boolean; count?: number; error?: string }> {
  try {
    const response = await axios.get(
      `${baseUrl}/open_api/${projectKey}/work_item/all-types`,
      {
        headers: {
          'X-Plugin-Token': token,
          'X-User-Key': userKey,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      },
    );
    const data = response.data?.data;
    if (Array.isArray(data)) {
      return { success: true, count: data.length };
    }
    return { success: false, error: '返回数据格式异常' };
  } catch (err: any) {
    return { success: false, error: formatNetworkError(err) };
  }
}

// ===== 角色推荐 =====

function printRoleCommands(role: string): void {
  const stderr = process.stderr;
  stderr.write(chalk.bold('\n── 推荐命令 ──\n\n'));

  const common = [
    { desc: '查看所有工作项类型', cmd: 'lark-project list-types' },
  ];

  const roleCommands: Record<string, { desc: string; cmd: string }[]> = {
    pm: [
      { desc: '查看用户故事列表', cmd: 'lark-project list-items --type 故事 --format table' },
      { desc: '查看迭代进度', cmd: 'lark-project list-items --type 迭代 --format table' },
      { desc: '查看需求工作流', cmd: 'lark-project get-workflow <ID> --type story' },
      { desc: '查看需求池', cmd: 'lark-project list-items --type 需求池 --all' },
    ],
    dev: [
      { desc: '查看分配给我的任务', cmd: 'lark-project list-items --type 任务 --format table' },
      { desc: '查看缺陷列表', cmd: 'lark-project list-items --type bug --format table' },
      { desc: '查看工作项详情', cmd: 'lark-project get-item <ID> --type story' },
      { desc: '查看关联工作项', cmd: 'lark-project list-related <ID> --type story' },
    ],
    qa: [
      { desc: '查看缺陷列表', cmd: 'lark-project list-items --type bug --all --format table' },
      { desc: '查看测试计划', cmd: 'lark-project list-items --type 测试计划 --format table' },
      { desc: '搜索高优先级缺陷', cmd: 'lark-project search --type bug --field priority --value P0' },
      { desc: '查看缺陷状态分布', cmd: 'lark-project list-states --type bug' },
    ],
    ops: [
      { desc: '查看线上更新记录', cmd: 'lark-project list-items --type 线上更新 --format table' },
      { desc: '查看发布版本', cmd: 'lark-project list-items --type 版本 --format table' },
      { desc: '查看工单列表', cmd: 'lark-project list-items --type 工单 --all --format table' },
    ],
  };

  const commands = [...common, ...(roleCommands[role] || roleCommands.dev)];

  for (const { desc, cmd } of commands) {
    stderr.write(`  ${desc}:\n`);
    stderr.write(chalk.cyan(`    ${cmd}\n\n`));
  }

  stderr.write(`  更多命令: ${chalk.cyan('lark-project --help')}\n\n`);
}

// ===== 非交互模式（CI/CD） =====

function tryNonInteractiveSetup(): boolean {
  const envVars = {
    LARK_BASE_URL: process.env.LARK_BASE_URL,
    LARK_PROJECT_KEY: process.env.LARK_PROJECT_KEY,
    LARK_PLUGIN_ID: process.env.LARK_PLUGIN_ID,
    LARK_PLUGIN_SECRET: process.env.LARK_PLUGIN_SECRET,
    LARK_USER_KEY: process.env.LARK_USER_KEY,
  };

  const required = ['LARK_PROJECT_KEY', 'LARK_PLUGIN_ID', 'LARK_PLUGIN_SECRET', 'LARK_USER_KEY'];
  const missing = required.filter(k => !envVars[k as keyof typeof envVars]);

  if (missing.length > 0) {
    return false;
  }

  // 所有必填环境变量都存在，直接写入 .env
  writeEnvFile({
    LARK_BASE_URL: envVars.LARK_BASE_URL || 'https://project.feishu.cn',
    LARK_PROJECT_KEY: envVars.LARK_PROJECT_KEY!,
    LARK_PLUGIN_ID: envVars.LARK_PLUGIN_ID!,
    LARK_PLUGIN_SECRET: envVars.LARK_PLUGIN_SECRET!,
    LARK_USER_KEY: envVars.LARK_USER_KEY!,
  });

  process.stderr.write(chalk.green(`  ✓ 已从环境变量写入配置 ${getGlobalConfigPath()}\n`));
  return true;
}

// ===== 主命令 =====

export function registerSetup(program: Command): void {
  program
    .command('setup')
    .description('交互式配置向导 — 引导完成 Lark Project API 凭据配置')
    .option('--force', '跳过覆盖确认', false)
    .option('--skip-verify', '跳过凭据验证', false)
    .option('--join', '成员快速接入模式 — 管理员已提供 Plugin ID/Secret', false)
    .option('--env', '从环境变量生成 .env（CI/CD 非交互模式）', false)
    .action(async (cmdOpts) => {
      const stderr = process.stderr;

      // ===== CI/CD 非交互模式 =====
      if (cmdOpts.env || !process.stdin.isTTY) {
        if (cmdOpts.env) {
          const ok = tryNonInteractiveSetup();
          if (!ok) {
            stderr.write(chalk.red('[error] 非交互模式需要以下环境变量:\n'));
            stderr.write('  LARK_PROJECT_KEY, LARK_PLUGIN_ID, LARK_PLUGIN_SECRET, LARK_USER_KEY\n');
            stderr.write('  可选: LARK_BASE_URL (默认 https://project.feishu.cn)\n\n');
            stderr.write('示例:\n');
            stderr.write(chalk.cyan('  export LARK_PROJECT_KEY=my-project\n'));
            stderr.write(chalk.cyan('  export LARK_PLUGIN_ID=MII_xxx\n'));
            stderr.write(chalk.cyan('  export LARK_PLUGIN_SECRET=xxx\n'));
            stderr.write(chalk.cyan('  export LARK_USER_KEY=xxx\n'));
            stderr.write(chalk.cyan('  lark-project setup --env\n'));
            process.exit(1);
          }
          return;
        }
        // 非 TTY 但没传 --env
        stderr.write(chalk.red('[error] 检测到非交互式终端\n'));
        stderr.write('  交互模式请在终端中运行: lark-project setup\n');
        stderr.write('  CI/CD 模式请使用: lark-project setup --env\n');
        process.exit(1);
      }

      // ===== 欢迎 =====
      stderr.write('\n');
      stderr.write(chalk.bold.cyan('  Lark Project CLI 配置向导\n'));
      stderr.write(chalk.gray(`  配置文件: ${getGlobalConfigPath()}\n`));
      stderr.write('\n');

      // ===== 检查已有配置 =====
      const existing = loadExistingEnv();
      if (Object.keys(existing).length > 0 && !cmdOpts.force) {
        stderr.write(chalk.yellow('检测到已有配置:\n'));
        if (existing.LARK_BASE_URL) stderr.write(`  BASE_URL:      ${existing.LARK_BASE_URL}\n`);
        if (existing.LARK_PROJECT_KEY) stderr.write(`  PROJECT_KEY:   ${existing.LARK_PROJECT_KEY}\n`);
        if (existing.LARK_PLUGIN_ID) stderr.write(`  PLUGIN_ID:     ${mask(existing.LARK_PLUGIN_ID)}\n`);
        if (existing.LARK_PLUGIN_SECRET) stderr.write(`  PLUGIN_SECRET: ${mask(existing.LARK_PLUGIN_SECRET)}\n`);
        if (existing.LARK_USER_KEY) stderr.write(`  USER_KEY:      ${mask(existing.LARK_USER_KEY)}\n`);
        stderr.write('\n');

        const proceed = await confirm('是否重新配置?', false);
        if (!proceed) {
          stderr.write(chalk.gray('已取消\n'));
          return;
        }
        stderr.write('\n');
      }

      // ===== 选择模式 =====
      let mode = cmdOpts.join ? 'join' : '';
      if (!mode) {
        mode = await select('请选择配置模式', [
          { label: '管理员首次配置 — 创建插件并配置所有凭据', value: 'admin' },
          { label: '成员快速接入 — 管理员已提供 Plugin ID/Secret', value: 'join' },
        ]);
      }

      // ===== 阶段 1：基础连接 =====
      stderr.write(chalk.bold('\n── 阶段 1/3：基础连接 ──\n\n'));

      const baseUrl = await ask(
        '飞书项目地址',
        existing.LARK_BASE_URL || 'https://project.feishu.cn',
      );

      stderr.write(chalk.gray('  提示：可以直接粘贴飞书项目页面的完整 URL，会自动提取 Key\n'));
      const projectKeyInput = await askRequired('项目空间 Key 或飞书项目 URL');

      let projectKey = projectKeyInput;
      const extracted = extractProjectKey(projectKeyInput);
      if (extracted) {
        projectKey = extracted;
        stderr.write(chalk.green(`  已从 URL 中提取 Project Key: ${projectKey}\n`));
      }

      stderr.write('\n');

      // ===== 阶段 2：插件认证 =====
      stderr.write(chalk.bold('── 阶段 2/3：插件认证 ──\n\n'));

      if (mode === 'admin') {
        stderr.write(chalk.gray('  请在飞书项目后台创建插件:\n'));
        stderr.write(chalk.gray(`  1. 打开插件管理: ${baseUrl}/${projectKey}/settings/plugin\n`));
        stderr.write(chalk.gray('  2. 点击「创建插件」，填写名称\n'));
        stderr.write(chalk.gray('  3. 复制 Plugin ID 和 Plugin Secret\n'));
        stderr.write(chalk.yellow('  注意: Secret 只显示一次，请立即复制！\n\n'));
      } else {
        stderr.write(chalk.gray('  请向管理员索取 Plugin ID 和 Plugin Secret\n\n'));
      }

      let pluginId = '';
      let pluginSecret = '';
      let pluginToken = '';

      let verified = false;
      while (!verified) {
        pluginId = await askRequired('Plugin ID');
        pluginSecret = await askSecretRequired('Plugin Secret');

        if (cmdOpts.skipVerify) {
          stderr.write(chalk.gray('  跳过凭据验证\n'));
          verified = true;
          break;
        }

        stderr.write(chalk.gray('  正在验证插件凭据...\n'));
        const result = await verifyPluginCredentials(baseUrl, pluginId, pluginSecret);

        if (result.success) {
          pluginToken = result.token!;
          stderr.write(chalk.green('  ✓ 插件凭据验证通过\n\n'));
          verified = true;
        } else {
          stderr.write(chalk.red(`  ✗ 验证失败: ${result.error}\n\n`));
          const action = await select('如何继续?', [
            { label: '重新输入凭据', value: 'retry' },
            { label: '跳过验证，继续配置', value: 'skip' },
            { label: '退出', value: 'exit' },
          ]);

          if (action === 'exit') {
            stderr.write(chalk.gray('已退出\n'));
            return;
          }
          if (action === 'skip') {
            verified = true;
          }
        }
      }

      // 管理员模式提示分发信息
      if (mode === 'admin' && verified && pluginToken) {
        stderr.write(chalk.bold('  团队成员接入指引:\n'));
        stderr.write(chalk.gray('  将以下信息发给团队成员，他们运行 setup --join 即可快速接入:\n\n'));
        stderr.write(`    Plugin ID:     ${chalk.cyan(pluginId)}\n`);
        stderr.write(`    Plugin Secret: ${chalk.cyan('（请通过安全渠道发送）')}\n`);
        stderr.write(`    Project Key:   ${chalk.cyan(projectKey)}\n`);
        stderr.write(`    接入命令:      ${chalk.cyan('lark-project setup --join')}\n`);
        stderr.write('\n');
      }

      // ===== 阶段 3：用户身份 =====
      stderr.write(chalk.bold('── 阶段 3/3：用户身份 ──\n\n'));

      let userKey = '';

      if (pluginToken) {
        stderr.write(chalk.gray('  正在获取团队成员列表...\n'));
        const members = await fetchTeamMembers(baseUrl, projectKey, pluginToken);

        if (members.length > 0) {
          const options = members.map(m => ({
            label: `${m.name || m.name_en || '未知'}${m.role ? ` (${m.role})` : ''} - ${mask(m.user_key)}`,
            value: m.user_key,
          }));
          options.push({ label: '手动输入 User Key', value: '__manual__' });

          userKey = await select('选择你的用户身份', options);

          if (userKey === '__manual__') {
            userKey = await askRequired('User Key');
          } else {
            const selected = members.find(m => m.user_key === userKey);
            stderr.write(chalk.green(`  已选择: ${selected?.name || selected?.name_en || userKey}\n`));
          }
        } else {
          stderr.write(chalk.yellow('  未能获取团队成员列表，请手动输入\n'));
          stderr.write(chalk.gray(`  可在成员管理页面查看: ${baseUrl}/${projectKey}/settings/member\n`));
          userKey = await askRequired('User Key');
        }
      } else {
        stderr.write(chalk.gray(`  可在成员管理页面查看: ${baseUrl}/${projectKey}/settings/member\n`));
        userKey = await askRequired('User Key');
      }

      stderr.write('\n');

      // ===== 确认 & 写入 =====
      stderr.write(chalk.bold('── 配置汇总 ──\n\n'));
      stderr.write(`  BASE_URL:      ${baseUrl}\n`);
      stderr.write(`  PROJECT_KEY:   ${projectKey}\n`);
      stderr.write(`  PLUGIN_ID:     ${pluginId}\n`);
      stderr.write(`  PLUGIN_SECRET: ${mask(pluginSecret)}\n`);
      stderr.write(`  USER_KEY:      ${userKey}\n`);
      stderr.write('\n');

      const doWrite = await confirm('确认写入配置文件?');
      if (!doWrite) {
        stderr.write(chalk.gray('已取消\n'));
        return;
      }

      writeEnvFile({
        LARK_BASE_URL: baseUrl,
        LARK_PROJECT_KEY: projectKey,
        LARK_PLUGIN_ID: pluginId,
        LARK_PLUGIN_SECRET: pluginSecret,
        LARK_USER_KEY: userKey,
      });
      stderr.write(chalk.green('  ✓ 配置已写入 ${getGlobalConfigPath()}\n'));

      // ===== 烟雾测试 =====
      if (pluginToken) {
        stderr.write(chalk.gray('\n  正在验证完整配置...\n'));
        const test = await smokeTest(baseUrl, projectKey, pluginToken, userKey);

        if (test.success) {
          stderr.write(chalk.green(`  ✓ 配置成功！发现 ${test.count} 种工作项类型\n`));
        } else {
          stderr.write(chalk.yellow(`  ⚠ 烟雾测试未通过: ${test.error}\n`));
          stderr.write(chalk.gray('  配置已保存，可稍后手动验证: lark-project list-types\n'));
        }
      }

      // ===== 角色推荐 =====
      const role = await select('你的角色是?（用于推荐常用命令）', [
        { label: '产品经理 / 项目经理', value: 'pm' },
        { label: '开发工程师', value: 'dev' },
        { label: '测试工程师', value: 'qa' },
        { label: '运维 / DevOps', value: 'ops' },
        { label: '跳过', value: 'skip' },
      ]);

      if (role !== 'skip') {
        printRoleCommands(role);
      } else {
        stderr.write(`\n  更多命令: ${chalk.cyan('lark-project --help')}\n\n`);
      }
    });
}
