#!/usr/bin/env node

import { Command } from 'commander';
import { registerListTypes } from './commands/list-types';
import { registerListTeams } from './commands/list-teams';
import { registerListItems } from './commands/list-items';
import { registerGetItem } from './commands/get-item';
import { registerSearch } from './commands/search';
import { registerGetWorkflow } from './commands/get-workflow';
import { registerListRelated } from './commands/list-related';
import { registerUploadFile } from './commands/upload-file';
import { registerListStates } from './commands/list-states';
import { registerSetup } from './commands/setup';
import { registerDoctor } from './commands/doctor';
import { logError, logWarning } from './formatter';
import { getApiClient } from './services/api-client';
import { isConfigComplete, getConfigSource, getMissingConfigKeys } from './utils/config-path';
import { confirm } from './utils/prompt';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const pkg = require('../package.json');

const program = new Command();

program
  .name('lark-project')
  .description('Lark Project CLI - Universal API command-line interface')
  .version(pkg.version)
  .option('--project-key <key>', '飞书项目空间 key（默认从 .env 读取）')
  .option('--format <type>', '输出格式: json | table | csv', 'json')
  .option('--verbose', '详细输出', false);

// 注册配置向导和诊断
registerSetup(program);
registerDoctor(program);

// 注册通用命令
registerListTypes(program);
registerListTeams(program);
registerListItems(program);
registerGetItem(program);
registerSearch(program);
registerGetWorkflow(program);
registerListRelated(program);
registerUploadFile(program);
registerListStates(program);

// 命令执行前：检查配置 + 加载类型映射
const SKIP_CONFIG_CHECK = ['setup', 'help', 'doctor'];
program.hook('preAction', async (thisCommand) => {
  const cmdName = thisCommand.args[0] || thisCommand.commands.find(c => c.name() === process.argv[2])?.name();
  if (cmdName && SKIP_CONFIG_CHECK.includes(cmdName)) return;

  // 检查配置是否完整
  if (!isConfigComplete()) {
    const missing = getMissingConfigKeys();
    logWarning(`缺少必要配置: ${missing.join(', ')}`);

    if (process.stdin.isTTY) {
      const runSetup = await confirm('是否现在运行配置向导?');
      if (runSetup) {
        await program.parseAsync(['node', 'lark-project', 'setup']);
        // setup 完成后重新检查
        if (!isConfigComplete()) {
          logError('配置仍不完整，请重新运行 lark-project setup');
          process.exit(1);
        }
      } else {
        process.stderr.write('  运行 lark-project setup 进行配置\n');
        process.stderr.write('  或参考 lark-project doctor 排查问题\n');
        process.exit(1);
      }
    } else {
      logError('配置不完整，请先运行: lark-project setup');
      process.exit(1);
    }
  }

  const opts = program.opts();
  try {
    const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
    await client.initTypeKeyMapping();
  } catch {
    // 静默失败，getTypeKey 会降级使用 apiName
  }
});

// 错误处理
program.exitOverride();

async function main() {
  try {
    await program.parseAsync(process.argv);
  } catch (err: any) {
    if (err.code === 'commander.helpDisplayed' || err.code === 'commander.version') {
      process.exit(0);
    }
    logError(err.message || String(err));
    process.exit(1);
  }
}

main();
