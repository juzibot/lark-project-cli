import { Command } from 'commander';
import { getApiClient } from '../services/api-client';
import { resolveTypeKey, getTypeKey } from '../config';
import { output, logError } from '../formatter';
import { GlobalOptions, WorkItemDetail } from '../types';

export function registerGetItem(program: Command): void {
  program
    .command('get-item <id>')
    .description('获取工作项详情（含工作流进度）')
    .requiredOption('--type <type>', '工作项类型')
    .option('--expand <fields>', '展开字段: workflow,multi_text,relations', 'workflow')
    .action(async (id: string, cmdOpts) => {
      const opts = program.opts() as GlobalOptions;
      try {
        const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
        const apiName = resolveTypeKey(cmdOpts.type);
        const typeKey = getTypeKey(apiName);

        const expandFields = cmdOpts.expand.split(',').map((f: string) => f.trim());
        const expand: any = {};
        if (expandFields.includes('workflow')) expand.need_workflow = true;
        if (expandFields.includes('multi_text')) expand.need_multi_text = true;
        if (expandFields.includes('relations')) expand.relation_fields_detail = true;

        const items = await client.post<WorkItemDetail[]>(
          `work_item/${typeKey}/query`,
          { work_item_ids: [id], expand },
        );

        if (!items || items.length === 0) {
          logError(`工作项 ${id} 未找到`);
          process.exit(1);
        }

        const item = items[0];
        const result: any = {
          id: item.id,
          name: item.name,
          link: client.getWorkItemLink(apiName, id),
          fields: item.fields?.map(f => ({
            key: f.field_key,
            value: f.field_value,
            type: f.field_type_key,
          })),
        };

        // 展开工作流信息
        if (item.workflow_infos?.workflow_nodes) {
          result.workflow = item.workflow_infos.workflow_nodes.map(node => ({
            id: node.id,
            name: node.name,
            status: node.status,
            statusText: node.status === 3 ? '已完成' : node.status === 2 ? '进行中' : '未开始',
            actualFinishTime: node.actual_finish_time
              ? new Date(node.actual_finish_time).toISOString()
              : null,
            schedules: node.schedules?.map(s => ({
              owners: s.owners,
              points: s.points,
              estimateStart: s.estimate_start_date
                ? new Date(s.estimate_start_date).toISOString()
                : null,
              estimateEnd: s.estimate_end_date
                ? new Date(s.estimate_end_date).toISOString()
                : null,
            })),
          }));
        }

        output(result, opts.format);
      } catch (err: any) {
        logError(err.message);
        process.exit(1);
      }
    });
}
