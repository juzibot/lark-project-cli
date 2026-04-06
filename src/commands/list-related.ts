import { Command } from 'commander';
import { getApiClient } from '../services/api-client';
import { resolveTypeKey, getTypeKey } from '../config';
import { output, logError } from '../formatter';
import { GlobalOptions } from '../types';

export function registerListRelated(program: Command): void {
  program
    .command('list-related <id>')
    .description('获取关联工作项（合同→回款、bug→故事等）')
    .requiredOption('--type <type>', '工作项类型')
    .action(async (id: string, cmdOpts) => {
      const opts = program.opts() as GlobalOptions;
      try {
        const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
        const apiName = resolveTypeKey(cmdOpts.type);
        const typeKey = getTypeKey(apiName);

        // 获取详情（含关联字段）
        const items = await client.post<any[]>(
          `work_item/${typeKey}/query`,
          {
            work_item_ids: [id],
            expand: { relation_fields_detail: true },
          },
        );

        if (!items || items.length === 0) {
          logError(`工作项 ${id} 未找到`);
          process.exit(1);
        }

        const item = items[0];
        const fields = item.fields || [];

        // 提取关联字段
        const relations = fields
          .filter((f: any) => f.field_key.startsWith('_field_linked_') || f.field_type_key === 'relation')
          .map((f: any) => ({
            fieldKey: f.field_key,
            value: f.field_value,
          }));

        const result = {
          id: item.id,
          name: item.name,
          link: client.getWorkItemLink(apiName, id),
          relations,
        };

        output(result, opts.format);
      } catch (err: any) {
        logError(err.message);
        process.exit(1);
      }
    });
}
