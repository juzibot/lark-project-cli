import axios, { AxiosInstance, AxiosRequestConfig, Method } from 'axios';
import { lookup as dnsLookup, promises as dns } from 'dns';
import { isIP } from 'net';
import { Agent as HttpsAgent } from 'https';
import { Transform } from 'stream';
import { CacheService } from '../utils/cache';
import { API_CONFIG, setTypeKeyMapping, isTypeKeyMappingLoaded } from '../config';
import { logVerbose, logError } from '../formatter';

export interface ApiClientConfig {
  baseUrl: string;
  projectKey: string;
  pluginId: string;
  pluginSecret: string;
  userKey: string;
  verbose?: boolean;
}

export class LarkApiError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'LarkApiError';
  }
}

export class ApiClient {
  private config: ApiClientConfig;
  private cache: CacheService;
  private http: AxiosInstance;

  constructor(config?: Partial<ApiClientConfig>) {
    this.config = {
      baseUrl: config?.baseUrl || API_CONFIG.BASE_URL,
      projectKey: config?.projectKey || API_CONFIG.PROJECT_KEY,
      pluginId: config?.pluginId || API_CONFIG.PLUGIN_ID,
      pluginSecret: config?.pluginSecret || API_CONFIG.PLUGIN_SECRET,
      userKey: config?.userKey || API_CONFIG.USER_KEY,
      verbose: config?.verbose || false,
    };
    this.cache = new CacheService(2);
    this.http = axios.create({
      baseURL: this.config.baseUrl,
      timeout: 30000,
    });
  }

  get projectKey(): string {
    return this.config.projectKey;
  }

  set verbose(value: boolean) {
    this.config.verbose = value;
  }

  /**
   * 获取插件 Token（带缓存）
   */
  private async getPluginToken(): Promise<string> {
    let token = this.cache.get(this.config.pluginId);
    if (token) return token;

    const response = await this.http.post('/open_api/authen/plugin_token', {
      plugin_id: this.config.pluginId,
      plugin_secret: this.config.pluginSecret,
      type: 1, // 虚拟 token
    });

    token = response.data?.data?.token;
    if (!token) {
      throw new Error('获取插件 Token 失败');
    }

    this.cache.set(this.config.pluginId, token);
    logVerbose('Plugin token 获取成功', this.config.verbose || false);
    return token;
  }

  /**
   * 获取认证 Headers
   */
  private async getHeaders(): Promise<Record<string, string>> {
    const token = await this.getPluginToken();
    return {
      'X-Plugin-Token': token,
      'X-User-Key': this.config.userKey,
      'Content-Type': 'application/json',
    };
  }

  /**
   * 通用 API 请求
   */
  async request<T = any>(method: Method, path: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
    const headers = await this.getHeaders();
    const url = path.startsWith('/') ? path : `/open_api/${this.config.projectKey}/${path}`;

    logVerbose(`${method.toUpperCase()} ${url}`, this.config.verbose || false);

    try {
      const response = await this.http.request({
        method,
        url,
        data: method !== 'GET' ? data : undefined,
        params: method === 'GET' ? data : undefined,
        headers: { ...headers, ...config?.headers },
        ...config,
      });

      const result = response.data;
      if (result.err_code && result.err_code !== 0) {
        throw new LarkApiError('UPSTREAM_ERROR', `飞书 API 错误 [${result.err_code}]: ${result.err_msg || '未知错误'}`);
      }

      return result.data as T;
    } catch (error: unknown) {
      throw toLarkApiError(error);
    }
  }

  /**
   * GET 请求
   */
  async get<T = any>(path: string, params?: any): Promise<T> {
    return this.request<T>('GET', path, params);
  }

  /**
   * POST 请求
   */
  async post<T = any>(path: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
    return this.request<T>('POST', path, data, config);
  }

  /**
   * PUT 请求
   */
  async put<T = any>(path: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
    return this.request<T>('PUT', path, data, config);
  }

  /**
   * DELETE 请求。飞书项目的关联解除接口通过请求体传递关联规则信息。
   */
  async delete<T = any>(path: string, data?: any, config?: AxiosRequestConfig): Promise<T> {
    return this.request<T>('DELETE', path, data, config);
  }

  /**
   * 自动分页获取全部数据
   */
  async fetchAllPages<T>(path: string, data: any = {}, pageSize: number = 200): Promise<T[]> {
    let pageNum = 1;
    const allItems: T[] = [];

    while (true) {
      const pageData = { ...data, page_num: pageNum, page_size: pageSize };
      const items = await this.post<T[]>(path, pageData);

      if (!items || items.length === 0) {
        logVerbose(`分页完成，共 ${allItems.length} 条`, this.config.verbose || false);
        break;
      }

      allItems.push(...items);
      logVerbose(`第 ${pageNum} 页: ${items.length} 条，累计 ${allItems.length} 条`, this.config.verbose || false);
      pageNum++;
    }

    return allItems;
  }

  /**
   * 带缓存的请求
   */
  async cachedRequest<T = any>(cacheKey: string, method: Method, path: string, data?: any, ttl: number = 3600): Promise<T> {
    const cached = this.cache.getData<T>(cacheKey);
    if (cached) {
      logVerbose(`缓存命中: ${cacheKey}`, this.config.verbose || false);
      return cached;
    }

    const result = await this.request<T>(method, path, data);
    this.cache.setData(cacheKey, result, ttl);
    return result;
  }

  /**
   * 获取并缓存工作项类型的 api_name → type_key 映射
   */
  async initTypeKeyMapping(): Promise<void> {
    if (isTypeKeyMappingLoaded()) return;

    try {
      const types = await this.get<{ api_name: string; type_key: string }[]>('work_item/all-types');
      const mapping: Record<string, string> = {};
      for (const t of types) {
        mapping[t.api_name] = t.type_key;
      }
      setTypeKeyMapping(mapping);
      logVerbose(`已加载 ${Object.keys(mapping).length} 种工作项类型映射`, this.config.verbose || false);
    } catch (err: any) {
      logVerbose(`加载类型映射失败: ${err.message}，将使用 api_name 作为 type_key`, this.config.verbose || false);
    }
  }

  /**
   * 获取工作项详情链接
   */
  getWorkItemLink(typeKey: string, workItemId: string): string {
    return `${this.config.baseUrl}/${this.config.projectKey}/${typeKey}/detail/${workItemId}`;
  }

  /**
   * 上传文件到工作项
   */
  async uploadFile(
    typeKey: string,
    workItemId: string,
    fieldKey: string,
    fileUrl: string,
    fieldAlias?: string,
  ): Promise<any> {
    try {
      const FormData = (await import('form-data')).default;
      const headers = await this.getHeaders();

      const safeUrl = await validateAttachmentUrl(fileUrl);
      const secureLookup = (hostname: string, _options: unknown, callback: (error: Error | null, address?: string, family?: number) => void) => {
        dnsLookup(hostname, (error, address, family) => {
          if (error) return callback(error);
          if (!address || !isPublicAddress(address)) return callback(new LarkApiError('VALIDATION_FAILED', '附件 URL 解析到了非公网地址'));
          return callback(null, address, family);
        });
      };

      // 关闭重定向并在实际连接时再次验证 DNS 结果，避免跳转和 DNS rebinding 访问内网。
      const fileResponse = await axios.get(safeUrl.toString(), {
        responseType: 'stream',
        timeout: 30_000,
        maxRedirects: 0,
        httpsAgent: new HttpsAgent({ lookup: secureLookup }),
      });
      const fileName = fileUrl.split('/').pop() || 'file';

      const form = new FormData();
      form.append('file', limitStream(fileResponse.data, 20 * 1024 * 1024), fileName);
      form.append('field_key', fieldKey);
      if (fieldAlias) form.append('field_alias', fieldAlias);

      const url = `/open_api/${this.config.projectKey}/work_item/${typeKey}/${workItemId}/file/upload`;
      const response = await this.http.post(url, form, {
        headers: {
          ...headers,
          ...form.getHeaders(),
        },
      });

      const result = response.data;
      if (result?.err_code && result.err_code !== 0) {
        throw new LarkApiError('UPSTREAM_ERROR', `飞书 API 错误 [${result.err_code}]: ${result.err_msg || '未知错误'}`);
      }
      return result?.data;
    } catch (error: unknown) {
      throw toLarkApiError(error);
    }
  }
}

export async function validateAttachmentUrl(value: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new LarkApiError('VALIDATION_FAILED', '附件 URL 格式无效');
  }
  if (url.protocol !== 'https:') throw new LarkApiError('VALIDATION_FAILED', '附件 URL 仅允许 HTTPS');
  if (url.username || url.password) throw new LarkApiError('VALIDATION_FAILED', '附件 URL 不允许携带用户凭据');
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(hostname)) {
    if (!isPublicAddress(hostname)) throw new LarkApiError('VALIDATION_FAILED', '附件 URL 不允许指向内网地址');
    return url;
  }
  const addresses = await dns.lookup(hostname, { all: true });
  if (addresses.length === 0 || addresses.some(({ address }) => !isPublicAddress(address))) {
    throw new LarkApiError('VALIDATION_FAILED', '附件 URL 解析到了非公网地址');
  }
  return url;
}

export function toLarkApiError(error: unknown): Error {
  if (error instanceof LarkApiError) return error;
  const axiosError = error as { response?: { status?: number; data?: { err_msg?: string } }; code?: string; message?: string };
  if (axiosError.response) {
    const status = axiosError.response.status;
    const code = status === 401 ? 'AUTHENTICATION_FAILED'
      : status === 403 ? 'PERMISSION_DENIED'
        : status === 408 || status === 504 ? 'UPSTREAM_TIMEOUT'
          : 'UPSTREAM_ERROR';
    return new LarkApiError(code, `HTTP ${status}: ${axiosError.response.data?.err_msg || axiosError.message || '请求失败'}`);
  }
  if (axiosError.code === 'ECONNABORTED' || axiosError.code === 'ETIMEDOUT') {
    return new LarkApiError('UPSTREAM_TIMEOUT', '飞书项目 API 请求超时');
  }
  return new LarkApiError('UPSTREAM_ERROR', axiosError.message || '飞书项目 API 请求失败');
}

function isPublicAddress(address: string): boolean {
  const normalizedAddress = address.replace(/^\[|\]$/g, '').toLowerCase();
  if (normalizedAddress.includes(':')) {
    if (normalizedAddress.startsWith('::') && !normalizedAddress.startsWith('::ffff:')) {
      const compatible = normalizedAddress.slice(2);
      if (compatible.includes('.')) return isPublicAddress(compatible);
      const hex = compatible.split(':').map((part) => part.padStart(4, '0')).join('').slice(-8);
      if (/^[0-9a-f]{8}$/.test(hex)) {
        return isPublicAddress([0, 2, 4, 6].map((index) => String(parseInt(hex.slice(index, index + 2), 16))).join('.'));
      }
    }
    if (normalizedAddress.startsWith('::ffff:')) {
      const mapped = normalizedAddress.slice(7);
      if (mapped.includes('.')) return isPublicAddress(mapped);
      const hex = mapped.split(':').map((part) => part.padStart(4, '0')).join('').slice(-8);
      if (/^[0-9a-f]{8}$/.test(hex)) {
        return isPublicAddress([0, 2, 4, 6].map((index) => String(parseInt(hex.slice(index, index + 2), 16))).join('.'));
      }
      return false;
    }
    return normalizedAddress !== '::' && normalizedAddress !== '::1'
      && !normalizedAddress.startsWith('fe80:')
      && !normalizedAddress.startsWith('fc')
      && !normalizedAddress.startsWith('fd')
      && !normalizedAddress.startsWith('ff');
  }
  const parts = normalizedAddress.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false;
  const [a, b] = parts;
  return a !== 0 && a !== 10 && a !== 127
    && !(a === 100 && b >= 64 && b <= 127)
    && !(a === 169 && b === 254)
    && !(a === 172 && b >= 16 && b <= 31)
    && !(a === 192 && b === 168)
    && !(a === 198 && (b === 18 || b === 19))
    && a < 224;
}

function limitStream(stream: NodeJS.ReadableStream, maxBytes: number): Transform {
  let bytes = 0;
  return stream.pipe(new Transform({
    transform(chunk, _encoding, callback) {
      bytes += chunk.length;
      if (bytes > maxBytes) return callback(new LarkApiError('VALIDATION_FAILED', `附件大小不能超过 ${maxBytes} 字节`));
      return callback(null, chunk);
    },
  }));
}

// 单例
let _client: ApiClient | null = null;

export function getApiClient(config?: Partial<ApiClientConfig>): ApiClient {
  if (!_client) {
    _client = new ApiClient(config);
  }
  if (config?.verbose !== undefined) {
    _client.verbose = config.verbose;
  }
  return _client;
}
