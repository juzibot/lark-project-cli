import { Command } from 'commander';
import { getApiClient } from '../services/api-client';
import { output, logError } from '../formatter';
import { GlobalOptions, WorkItemType } from '../types';

export function registerListTypes(program: Command): void {
  program
    .command('list-types')
    .description('列出空间所有工作项类型')
    .action(async () => {
      const opts = program.opts() as GlobalOptions;
      try {
        const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
        const types = await client.get<WorkItemType[]>('work_item/all-types');

        const result = types.map(t => ({
          name: t.name,
          api_name: t.api_name,
          type_key: t.type_key,
          enabled: t.is_disable === 2,
        }));

        output(result, opts.format);
      } catch (err: any) {
        logError(err.message);
        process.exit(1);
      }
    });
}
