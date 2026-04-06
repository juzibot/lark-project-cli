import { Command } from 'commander';
import { getApiClient } from '../services/api-client';
import { resolveTypeKey, getTypeKey } from '../config';
import { output, logError } from '../formatter';
import { GlobalOptions, WorkItemListItem } from '../types';

export function registerListItems(program: Command): void {
  program
    .command('list-items')
    .description('列出工作项（支持类型/标签/状态筛选）')
    .requiredOption('--type <type>', '工作项类型（支持中文别名）')
    .option('--tags <tags>', '标签过滤（逗号分隔）')
    .option('--status <status>', '状态过滤（state_key）')
    .option('--name <name>', '名称模糊搜索')
    .option('--page <number>', '页码', '1')
    .option('--size <number>', '每页条数', '50')
    .option('--all', '获取所有页', false)
    .action(async (cmdOpts) => {
      const opts = program.opts() as GlobalOptions;
      try {
        const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
        const apiName = resolveTypeKey(cmdOpts.type);
        const typeKey = getTypeKey(apiName);

        const requestData: any = {
          work_item_type_keys: [typeKey],
        };

        if (cmdOpts.tags) {
          requestData.tags = cmdOpts.tags.split(',').map((t: string) => t.trim());
        }
        if (cmdOpts.status) {
          requestData.work_item_status = [{
            state_key: cmdOpts.status,
            is_archived_state: false,
            is_init_state: false,
          }];
        }
        if (cmdOpts.name) {
          requestData.work_item_name = cmdOpts.name;
        }

        let items: WorkItemListItem[];

        if (cmdOpts.all) {
          items = await client.fetchAllPages<WorkItemListItem>('work_item/filter', requestData);
        } else {
          requestData.page_num = parseInt(cmdOpts.page, 10);
          requestData.page_size = parseInt(cmdOpts.size, 10);
          items = await client.post<WorkItemListItem[]>('work_item/filter', requestData);
        }

        const result = items.map(item => ({
          id: item.id,
          name: item.name,
          status: item.work_item_status?.state_key || '',
          updated_at: item.work_item_status?.updated_at
            ? new Date(item.work_item_status.updated_at).toISOString()
            : '',
        }));

        output(result, opts.format);
      } catch (err: any) {
        logError(err.message);
        process.exit(1);
      }
    });
}
