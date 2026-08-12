import { AxiosRequestConfig } from 'axios';
import { getTypeKey, resolveTypeKey } from '../config';
import { PreviewStore } from './preview-store';

export type MutationAction =
  | 'create_work_item'
  | 'update_work_item'
  | 'transition_work_item'
  | 'add_comment'
  | 'update_comment'
  | 'upload_attachment'
  | 'unlink_space_relation';

export interface MutationBase {
  action: MutationAction;
  type: string;
  id?: string;
}

export interface CreateWorkItemInput extends MutationBase {
  action: 'create_work_item';
  name: string;
  fields?: Record<string, unknown>;
  templateId?: string;
}

export interface UpdateWorkItemInput extends MutationBase {
  action: 'update_work_item';
  id: string;
  fields: Record<string, unknown>;
}

export interface TransitionWorkItemInput extends MutationBase {
  action: 'transition_work_item';
  id: string;
  transitionId: number;
  fields?: Record<string, unknown>;
  roleOwners?: Array<{ role: string; owners: string[] }>;
}

export interface AddCommentInput extends MutationBase {
  action: 'add_comment';
  id: string;
  content: string;
}

export interface UpdateCommentInput extends MutationBase {
  action: 'update_comment';
  id: string;
  commentId: string;
  content: string;
}

export interface UploadAttachmentInput extends MutationBase {
  action: 'upload_attachment';
  id: string;
  field: string;
  url: string;
  fieldAlias?: string;
}

export interface UnlinkSpaceRelationInput extends MutationBase {
  action: 'unlink_space_relation';
  id: string;
  relationWorkItemId: string;
  relationRuleId: string;
}

export type MutationInput =
  | CreateWorkItemInput
  | UpdateWorkItemInput
  | TransitionWorkItemInput
  | AddCommentInput
  | UpdateCommentInput
  | UploadAttachmentInput
  | UnlinkSpaceRelationInput;

export type CommitMutationInput = MutationInput & { operationToken: string };

export interface MutationClient {
  post<T = unknown>(path: string, data?: unknown, config?: AxiosRequestConfig): Promise<T>;
  put<T = unknown>(path: string, data?: unknown, config?: AxiosRequestConfig): Promise<T>;
  delete<T = unknown>(path: string, data?: unknown, config?: AxiosRequestConfig): Promise<T>;
  uploadFile(typeKey: string, workItemId: string, fieldKey: string, fileUrl: string, fieldAlias?: string): Promise<unknown>;
  getWorkItemLink?(typeKey: string, workItemId: string): string;
}

export interface MutationPreview {
  action: MutationAction;
  target: Record<string, string>;
  summary: string;
  operationToken: string;
  expiresInSeconds: number;
}

export class WorkItemMutationService {
  constructor(
    private readonly client: MutationClient,
    private readonly previews = new PreviewStore(),
  ) {}

  preview(mutation: MutationInput): MutationPreview {
    const normalized = normalizeMutation(mutation);
    validateMutation(normalized);
    return {
      action: normalized.action,
      target: mutationTarget(normalized),
      summary: mutationSummary(normalized),
      operationToken: this.previews.create(normalized.action, normalized),
      expiresInSeconds: 300,
    };
  }

  async commit(input: CommitMutationInput): Promise<Record<string, unknown>> {
    const { operationToken, ...mutation } = input;
    const normalized = normalizeMutation(mutation as MutationInput);
    validateMutation(normalized);
    const preview = this.previews.begin(operationToken, normalized.action, normalized);
    const typeKey = getTypeKey(normalized.type);
    let data: unknown;
    try {
      data = await this.execute(typeKey, normalized, preview.idempotencyKey);
      this.previews.complete(operationToken);
    } catch (error) {
      if (normalized.action === 'create_work_item') {
        // 创建接口携带稳定 X-IDEM-UUID，可安全使用同一预览令牌重试。
        this.previews.release(operationToken);
      } else {
        // 其他接口没有上游幂等契约，响应丢失时禁止盲目重试。
        this.previews.markUncertain(operationToken);
      }
      throw error;
    }
    const id = resultId(data) || normalized.id;
    const result: Record<string, unknown> = { action: normalized.action, data };
    if (id) {
      result.id = id;
      if (this.client.getWorkItemLink) result.link = this.client.getWorkItemLink(normalized.type, id);
    }
    return result;
  }

  private async execute(typeKey: string, mutation: MutationInput, idempotencyKey: string): Promise<unknown> {
    switch (mutation.action) {
      case 'create_work_item':
        return this.client.post('work_item/create', {
          work_item_type_key: typeKey,
          ...(mutation.templateId ? { template_id: mutation.templateId } : {}),
          name: mutation.name,
          field_value_pairs: toFieldValuePairs(mutation.fields),
        }, { headers: { 'X-IDEM-UUID': idempotencyKey } });
      case 'update_work_item':
        return this.client.put(`work_item/${typeKey}/${mutation.id}`, {
          update_fields: toFieldValuePairs(mutation.fields),
        });
      case 'transition_work_item':
        return this.client.post(`workflow/${typeKey}/${mutation.id}/node/state_change`, {
          transition_id: mutation.transitionId,
          ...(mutation.roleOwners ? { role_owners: mutation.roleOwners } : {}),
          ...(mutation.fields ? { fields: toFieldValuePairs(mutation.fields) } : {}),
        });
      case 'add_comment':
        return this.client.post(`work_item/${typeKey}/${mutation.id}/comment/create`, { content: mutation.content });
      case 'update_comment':
        return this.client.put(`work_item/${typeKey}/${mutation.id}/comment/${mutation.commentId}`, { content: mutation.content });
      case 'upload_attachment':
        return this.client.uploadFile(typeKey, mutation.id, mutation.field, mutation.url, mutation.fieldAlias);
      case 'unlink_space_relation':
        return this.client.delete(`relation/${typeKey}/${mutation.id}`, {
          relation_work_item_id: mutation.relationWorkItemId,
          relation_rule_id: mutation.relationRuleId,
        });
    }
  }
}

function normalizeMutation(mutation: MutationInput): MutationInput {
  return { ...mutation, type: resolveTypeKey(mutation.type) } as MutationInput;
}

function validateMutation(mutation: MutationInput): void {
  if (!mutation.type) throw new Error('工作项类型不能为空');
  if (mutation.action === 'create_work_item' && !mutation.name.trim()) throw new Error('工作项标题不能为空');
  if (mutation.action !== 'create_work_item' && !mutation.id) throw new Error('工作项 ID 不能为空');
  if (mutation.action === 'update_work_item' && Object.keys(mutation.fields).length === 0) throw new Error('至少提供一个待更新字段');
  if ((mutation.action === 'add_comment' || mutation.action === 'update_comment') && !mutation.content.trim()) throw new Error('评论内容不能为空');
}

function mutationTarget(mutation: MutationInput): Record<string, string> {
  const target: Record<string, string> = { type: mutation.type };
  if (mutation.id) target.id = mutation.id;
  if (mutation.action === 'create_work_item') target.name = mutation.name;
  return target;
}

function mutationSummary(mutation: MutationInput): string {
  const descriptions: Record<MutationAction, string> = {
    create_work_item: '创建工作项',
    update_work_item: '更新工作项字段',
    transition_work_item: '流转工作项状态',
    add_comment: '新增工作项评论',
    update_comment: '更新工作项评论',
    upload_attachment: '上传工作项附件',
    unlink_space_relation: '解除跨空间关联',
  };
  return descriptions[mutation.action];
}

function toFieldValuePairs(fields?: Record<string, unknown>): Array<Record<string, unknown>> {
  return Object.entries(fields || {}).map(([field_key, field_value]) => ({ field_key, field_value }));
}

function resultId(value: unknown): string | undefined {
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (value && typeof value === 'object') {
    const data = value as Record<string, unknown>;
    const id = data.id || data.work_item_id || data.comment_id;
    if (typeof id === 'string' || typeof id === 'number') return String(id);
  }
  return undefined;
}
