import { createHash, randomBytes } from 'crypto';

export interface PreviewStoreOptions {
  now?: () => number;
  ttlMs?: number;
}

interface PreviewRecord {
  action: string;
  fingerprint: string;
  expiresAt: number;
  idempotencyKey: string;
  executing: boolean;
  uncertain: boolean;
}

/**
 * 将预览结果绑定到一次提交，避免预览后参数被替换或被重复执行。
 * 令牌仅保存在当前 MCP 进程内，不会落盘。
 */
export class PreviewStore {
  private readonly now: () => number;
  private readonly ttlMs: number;
  private readonly records = new Map<string, PreviewRecord>();

  constructor(options: PreviewStoreOptions = {}) {
    this.now = options.now || Date.now;
    this.ttlMs = options.ttlMs || 5 * 60 * 1000;
  }

  create(action: string, payload: unknown): string {
    const token = randomBytes(24).toString('base64url');
    this.records.set(token, {
      action,
      fingerprint: fingerprint(payload),
      expiresAt: this.now() + this.ttlMs,
      idempotencyKey: randomBytes(16).toString('hex'),
      executing: false,
      uncertain: false,
    });
    return token;
  }

  begin(token: string, action: string, payload: unknown): { idempotencyKey: string } {
    const record = this.records.get(token);
    if (!record) {
      throw new Error('预览令牌已使用或不存在');
    }
    if (record.expiresAt < this.now()) {
      this.records.delete(token);
      throw new Error('预览令牌已过期，请重新预览');
    }
    if (record.action !== action || record.fingerprint !== fingerprint(payload)) {
      throw new Error('提交参数不匹配预览，请重新预览');
    }
    if (record.uncertain) throw new Error('上次提交结果未知，请先查询飞书项目确认后再操作');
    if (record.executing) throw new Error('该预览正在提交，请勿重复执行');
    record.executing = true;
    return { idempotencyKey: record.idempotencyKey };
  }

  complete(token: string): void {
    this.records.delete(token);
  }

  release(token: string): void {
    const record = this.records.get(token);
    if (record) record.executing = false;
  }

  markUncertain(token: string): void {
    const record = this.records.get(token);
    if (record) {
      record.executing = false;
      record.uncertain = true;
    }
  }
}

function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(sortValue(value))).digest('hex');
}

function sortValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortValue);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, item]) => [key, sortValue(item)]),
    );
  }
  return value;
}
