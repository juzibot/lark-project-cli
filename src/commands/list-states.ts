import { Command } from 'commander';
import { getApiClient } from '../services/api-client';
import { resolveTypeKey, getTypeKey } from '../config';
import { output, logError, log } from '../formatter';
import { GlobalOptions, WorkItemListItem } from '../types';

export function registerListStates(program: Command): void {
  program
    .command('list-states')
    .description('列出工作项类型的所有状态（通过采样发现）')
    .requiredOption('--type <type>', '工作项类型')
    .option('--sample-size <size>', '采样数量', '500')
    .action(async (cmdOpts) => {
      const opts = program.opts() as GlobalOptions;
      try {
        const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
        const apiName = resolveTypeKey(cmdOpts.type);
        const typeKey = getTypeKey(apiName);
        const sampleSize = parseInt(cmdOpts.sampleSize, 10);

        log(`正在采样 ${apiName} 的状态分布...`);

        // 获取一批工作项
        const items = await client.post<WorkItemListItem[]>('work_item/filter', {
          work_item_type_keys: [typeKey],
          page_num: 1,
          page_size: Math.min(sampleSize, 200),
        });

        // 统计所有 state_key
        const stateMap: Record<string, { count: number; isArchived: boolean; isInit: boolean }> = {};
        for (const item of items) {
          const status = item.work_item_status;
          if (status?.state_key) {
            if (!stateMap[status.state_key]) {
              stateMap[status.state_key] = {
                count: 0,
                isArchived: status.is_archived_state || false,
                isInit: status.is_init_state || false,
              };
            }
            stateMap[status.state_key].count++;
          }
        }

        const result = Object.entries(stateMap)
          .map(([stateKey, info]) => ({
            state_key: stateKey,
            count: info.count,
            is_init: info.isInit,
            is_archived: info.isArchived,
          }))
          .sort((a, b) => b.count - a.count);

        log(`从 ${items.length} 条数据中发现 ${result.length} 种状态`);
        output(result, opts.format);
      } catch (err: any) {
        logError(err.message);
        process.exit(1);
      }
    });
}
