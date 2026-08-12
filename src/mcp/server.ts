import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getTypeKey, resolveTypeKey } from '../config';
import { ApiClient } from '../services/api-client';
import {
  MutationAction,
  MutationInput,
  WorkItemMutationService,
} from '../services/work-item-mutation-service';

type MutationToolInput = Record<string, unknown> & { mode?: 'preview' | 'commit'; operationToken?: string };

const fieldsSchema = z.record(z.unknown()).optional();
const commonMutationSchema = {
  type: z.string().min(1).describe('工作项类型 api_name 或中文别名'),
  mode: z.enum(['preview', 'commit']).default('preview').describe('preview 不写入；commit 需要 operationToken'),
  operationToken: z.string().optional().describe('preview 返回的一次性令牌'),
};

export function createMcpServer(client: ApiClient): McpServer {
  const server = new McpServer({ name: 'lark-project-cli', version: '1.1.0' });
  const mutations = new WorkItemMutationService(client);

  server.registerTool('list_work_item_types', {
    title: '列出工作项类型',
    description: '读取当前飞书项目空间的工作项类型和 type_key。',
    annotations: { readOnlyHint: true },
  }, async () => toolResult(await client.get('work_item/all-types')));

  server.registerTool('list_team_members', {
    title: '列出空间成员',
    description: '读取当前飞书项目空间可见的团队成员。',
    annotations: { readOnlyHint: true },
  }, async () => toolResult(await client.get('teams/all')));

  server.registerTool('get_work_item', {
    title: '获取工作项详情',
    description: '按类型和 ID 读取工作项详情，可按需展开工作流、富文本和关联字段。',
    inputSchema: {
      type: z.string().min(1),
      id: z.string().min(1),
      workflow: z.boolean().default(true),
      multiText: z.boolean().default(false),
      relations: z.boolean().default(false),
    },
    annotations: { readOnlyHint: true },
  }, async ({ type, id, workflow, multiText, relations }) => {
    const apiName = resolveTypeKey(type);
    const items = await client.post('work_item/' + getTypeKey(apiName) + '/query', {
      work_item_ids: [id],
      expand: {
        need_workflow: workflow,
        need_multi_text: multiText,
        relation_fields_detail: relations,
      },
    });
    return toolResult(items);
  });

  server.registerTool('list_work_items', {
    title: '筛选工作项',
    description: '按工作项类型、名称、状态或标签读取工作项。',
    inputSchema: {
      type: z.string().min(1),
      name: z.string().optional(),
      status: z.string().optional(),
      tags: z.array(z.string()).optional(),
      page: z.number().int().positive().default(1),
      pageSize: z.number().int().positive().max(200).default(50),
    },
    annotations: { readOnlyHint: true },
  }, async ({ type, name, status, tags, page, pageSize }) => {
    const typeKey = getTypeKey(resolveTypeKey(type));
    return toolResult(await client.post('work_item/filter', {
      work_item_type_keys: [typeKey],
      work_item_name: name,
      tags,
      work_item_status: status ? [{ state_key: status, is_archived_state: false, is_init_state: false }] : undefined,
      page_num: page,
      page_size: pageSize,
    }));
  });

  server.registerTool('get_comments', {
    title: '获取工作项评论',
    description: '读取工作项评论列表。',
    inputSchema: {
      type: z.string().min(1),
      id: z.string().min(1),
      page: z.number().int().positive().default(1),
      pageSize: z.number().int().positive().max(200).default(50),
    },
    annotations: { readOnlyHint: true },
  }, async ({ type, id, page, pageSize }) => {
    const typeKey = getTypeKey(resolveTypeKey(type));
    return toolResult(await client.get(`work_item/${typeKey}/${id}/comments`, { page_num: page, page_size: pageSize }));
  });

  server.registerTool('get_workflow', {
    title: '获取工作项工作流',
    description: '读取工作项的节点状态、负责人和排期。',
    inputSchema: { type: z.string().min(1), id: z.string().min(1) },
    annotations: { readOnlyHint: true },
  }, async ({ type, id }) => {
    const typeKey = getTypeKey(resolveTypeKey(type));
    return toolResult(await client.post(`work_item/${typeKey}/query`, {
      work_item_ids: [id],
      expand: { need_workflow: true },
    }));
  });

  server.registerTool('list_related_work_items', {
    title: '读取关联工作项',
    description: '读取工作项详情中的关联字段，不执行写入。',
    inputSchema: { type: z.string().min(1), id: z.string().min(1) },
    annotations: { readOnlyHint: true },
  }, async ({ type, id }) => {
    const typeKey = getTypeKey(resolveTypeKey(type));
    return toolResult(await client.post(`work_item/${typeKey}/query`, {
      work_item_ids: [id],
      expand: { relation_fields_detail: true },
    }));
  });

  server.registerTool('search_work_items', {
    title: '按字段搜索工作项',
    description: '按单个字段条件搜索指定类型的工作项。',
    inputSchema: {
      type: z.string().min(1),
      field: z.string().min(1),
      value: z.unknown(),
      operator: z.enum(['=', '!=', '>', '<', 'contains']).default('='),
    },
    annotations: { readOnlyHint: true },
  }, async ({ type, field, value, operator }) => {
    const typeKey = getTypeKey(resolveTypeKey(type));
    return toolResult(await client.post(`work_item/${typeKey}/search/params`, {
      search_group: {
        conjunction: 'AND',
        search_params: [{ param_key: field, operator, value }],
      },
    }));
  });

  registerMutationTool(server, mutations, 'create_work_item', '创建工作项', {
    ...commonMutationSchema,
    name: z.string().min(1),
    fields: fieldsSchema,
    templateId: z.string().optional(),
  });
  registerMutationTool(server, mutations, 'update_work_item', '局部更新工作项字段', {
    ...commonMutationSchema,
    id: z.string().min(1),
    fields: z.record(z.unknown()).refine((fields) => Object.keys(fields).length > 0, '至少提供一个待更新字段'),
  });
  registerMutationTool(server, mutations, 'transition_work_item', '按 transition_id 流转工作项状态', {
    ...commonMutationSchema,
    id: z.string().min(1),
    transitionId: z.number().int().positive().describe('飞书项目工作流 transition_id，不是展示状态名'),
    fields: fieldsSchema,
    roleOwners: z.array(z.object({ role: z.string().min(1), owners: z.array(z.string()) })).optional(),
  });
  registerMutationTool(server, mutations, 'add_comment', '添加工作项纯文本评论', {
    ...commonMutationSchema,
    id: z.string().min(1),
    content: z.string().min(1),
  });
  registerMutationTool(server, mutations, 'update_comment', '更新工作项纯文本评论', {
    ...commonMutationSchema,
    id: z.string().min(1),
    commentId: z.string().min(1),
    content: z.string().min(1),
  });
  registerMutationTool(server, mutations, 'upload_attachment', '将 URL 指向的文件上传到工作项字段', {
    ...commonMutationSchema,
    id: z.string().min(1),
    field: z.string().min(1),
    fieldAlias: z.string().optional(),
    url: z.string().url(),
  });
  registerMutationTool(server, mutations, 'unlink_space_relation', '解除已知 relation_rule_id 的跨空间关联', {
    ...commonMutationSchema,
    id: z.string().min(1),
    relationWorkItemId: z.string().min(1),
    relationRuleId: z.string().min(1),
  });

  return server;
}

function registerMutationTool(
  server: McpServer,
  service: WorkItemMutationService,
  action: MutationAction,
  description: string,
  inputSchema: Record<string, z.ZodTypeAny>,
): void {
  server.registerTool(action, {
    title: description,
    description: `${description}。默认仅返回预览；commit 必须提供预览返回的一次性 operationToken。`,
    inputSchema,
    annotations: { destructiveHint: true, idempotentHint: false },
  }, async (input) => {
    try {
      const mutation = toMutationInput(input, action);
      const mode = (input as MutationToolInput).mode || 'preview';
      if (mode === 'preview') return toolResult(service.preview(mutation));
      const operationToken = (input as MutationToolInput).operationToken;
      if (!operationToken) throw new Error('commit 模式必须提供 operationToken；请先调用 preview');
      return toolResult(await service.commit({ ...mutation, operationToken }));
    } catch (error: unknown) {
      return toolError(error);
    }
  });
}

/** 移除 MCP 协议控制字段，确保 preview/commit 对同一业务参数生成同一指纹。 */
export function toMutationInput(input: MutationToolInput, action: MutationAction): MutationInput {
  const { mode: _mode, operationToken: _operationToken, ...businessFields } = input;
  return { ...businessFields, action } as MutationInput;
}

function toolResult(value: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] };
}

function toolError(error: unknown) {
  const structured = error && typeof error === 'object' && 'code' in error
    ? error as { code: string; message: string }
    : { code: 'UPSTREAM_ERROR', message: error instanceof Error ? error.message : String(error) };
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(structured) }],
    isError: true,
  };
}
