import axios, { AxiosInstance, AxiosRequestConfig, Method } from 'axios';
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
        throw new Error(`飞书 API 错误 [${result.err_code}]: ${result.err_msg || '未知错误'}`);
      }

      return result.data as T;
    } catch (error: any) {
      if (error.response) {
        const errData = error.response.data;
        throw new Error(`HTTP ${error.response.status}: ${errData?.err_msg || error.message}`);
      }
      throw error;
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
  async post<T = any>(path: string, data?: any): Promise<T> {
    return this.request<T>('POST', path, data);
  }

  /**
   * PUT 请求
   */
  async put<T = any>(path: string, data?: any): Promise<T> {
    return this.request<T>('PUT', path, data);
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
  async uploadFile(typeKey: string, workItemId: string, fieldKey: string, fileUrl: string): Promise<any> {
    const FormData = (await import('form-data')).default;
    const headers = await this.getHeaders();

    // 下载文件
    const fileResponse = await axios.get(fileUrl, { responseType: 'stream' });
    const fileName = fileUrl.split('/').pop() || 'file';

    const form = new FormData();
    form.append('file', fileResponse.data, fileName);
    form.append('field_key', fieldKey);

    const url = `/open_api/${this.config.projectKey}/work_item/${typeKey}/${workItemId}/file/upload`;
    const response = await this.http.post(url, form, {
      headers: {
        ...headers,
        'Content-Type': 'multipart/form-data',
      },
    });

    return response.data?.data;
  }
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
