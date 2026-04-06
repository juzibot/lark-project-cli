import { Command } from 'commander';
import { getApiClient } from '../services/api-client';
import { resolveTypeKey, getTypeKey } from '../config';
import { output, logError } from '../formatter';
import { GlobalOptions } from '../types';

export function registerSearch(program: Command): void {
  program
    .command('search')
    .description('按字段搜索工作项')
    .requiredOption('--type <type>', '工作项类型')
    .requiredOption('--field <field>', '搜索字段 key')
    .requiredOption('--value <value>', '搜索值')
    .option('--operator <op>', '操作符: =, !=, >, <, contains', '=')
    .action(async (cmdOpts) => {
      const opts = program.opts() as GlobalOptions;
      try {
        const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
        const apiName = resolveTypeKey(cmdOpts.type);
        const typeKey = getTypeKey(apiName);

        const data = {
          search_group: {
            conjunction: 'AND',
            search_params: [{
              param_key: cmdOpts.field,
              operator: cmdOpts.operator,
              value: cmdOpts.value,
            }],
          },
        };

        const items = await client.post<any[]>(`work_item/${typeKey}/search/params`, data);

        const result = (items || []).map((item: any) => ({
          id: item.id,
          name: item.name,
          link: client.getWorkItemLink(apiName, item.id),
        }));

        output(result, opts.format);
      } catch (err: any) {
        logError(err.message);
        process.exit(1);
      }
    });
}
