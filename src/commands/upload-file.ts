import { Command } from 'commander';
import { getApiClient } from '../services/api-client';
import { resolveTypeKey, getTypeKey } from '../config';
import { output, logError, logSuccess } from '../formatter';
import { GlobalOptions } from '../types';

export function registerUploadFile(program: Command): void {
  program
    .command('upload-file')
    .description('上传文件到工作项')
    .requiredOption('--type <type>', '工作项类型')
    .requiredOption('--id <id>', '工作项 ID')
    .requiredOption('--field <field>', '目标字段 key')
    .requiredOption('--url <url>', '文件 URL')
    .option('--field-alias <alias>', '目标字段别名（部分空间附件字段要求）')
    .action(async (cmdOpts) => {
      const opts = program.opts() as GlobalOptions;
      try {
        const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
        const apiName = resolveTypeKey(cmdOpts.type);
        const typeKey = getTypeKey(apiName);

        const result = await client.uploadFile(typeKey, cmdOpts.id, cmdOpts.field, cmdOpts.url, cmdOpts.fieldAlias);

        logSuccess(`文件上传成功: ${cmdOpts.url}`);
        output(result || { success: true }, opts.format);
      } catch (err: any) {
        logError(err.message);
        process.exit(1);
      }
    });
}
