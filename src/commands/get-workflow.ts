import { Command } from 'commander';
import { getApiClient } from '../services/api-client';
import { resolveTypeKey, getTypeKey } from '../config';
import { output, logError } from '../formatter';
import { GlobalOptions, WorkItemDetail } from '../types';

export function registerGetWorkflow(program: Command): void {
  program
    .command('get-workflow <id>')
    .description('查看工作项工作流节点状态与排期')
    .requiredOption('--type <type>', '工作项类型')
    .action(async (id: string, cmdOpts) => {
      const opts = program.opts() as GlobalOptions;
      try {
        const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
        const apiName = resolveTypeKey(cmdOpts.type);
        const typeKey = getTypeKey(apiName);

        const items = await client.post<WorkItemDetail[]>(
          `work_item/${typeKey}/query`,
          {
            work_item_ids: [id],
            expand: { need_workflow: true },
          },
        );

        if (!items || items.length === 0) {
          logError(`工作项 ${id} 未找到`);
          process.exit(1);
        }

        const item = items[0];
        const nodes = item.workflow_infos?.workflow_nodes || [];

        const result = {
          id: item.id,
          name: item.name,
          link: client.getWorkItemLink(apiName, id),
          nodes: nodes.map(node => {
            const scheduleInfo = node.schedules?.map(s => ({
              owners: s.owners,
              points: s.points || 0,
              estimateStart: s.estimate_start_date
                ? new Date(s.estimate_start_date).toISOString()
                : null,
              estimateEnd: s.estimate_end_date
                ? new Date(s.estimate_end_date).toISOString()
                : null,
            })) || [];

            return {
              nodeId: node.id,
              name: node.name || node.id,
              status: node.status,
              statusText: node.status === 3 ? '已完成' : node.status === 2 ? '进行中' : '未开始',
              actualStart: node.actual_start_time
                ? new Date(node.actual_start_time).toISOString()
                : null,
              actualFinish: node.actual_finish_time
                ? new Date(node.actual_finish_time).toISOString()
                : null,
              schedules: scheduleInfo,
            };
          }),
        };

        output(result, opts.format);
      } catch (err: any) {
        logError(err.message);
        process.exit(1);
      }
    });
}
