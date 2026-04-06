/**
 * Token 和数据缓存服务
 * 迁移自旧项目 cache-service.ts
 */
export class CacheService {
  private cache: Map<string, { value: string; expiry: number }>;
  private dataCache: Map<string, { value: any; expiry: number }>;
  private defaultExpiry: number;

  constructor(defaultExpiryInHours: number = 2) {
    this.cache = new Map();
    this.dataCache = new Map();
    this.defaultExpiry = defaultExpiryInHours * 60 * 60 * 1000;
  }

  set(key: string, value: string): void {
    const expiry = Date.now() + this.defaultExpiry;
    this.cache.set(key, { value, expiry });
  }

  get(key: string): string | null {
    const cached = this.cache.get(key);
    if (!cached || cached.expiry < Date.now()) {
      this.cache.delete(key);
      return null;
    }
    return cached.value;
  }

  setData<T>(key: string, value: T, expiryInSeconds?: number): void {
    const expiry = Date.now() + (expiryInSeconds ? expiryInSeconds * 1000 : this.defaultExpiry);
    this.dataCache.set(key, { value, expiry });
  }

  getData<T>(key: string): T | null {
    const cached = this.dataCache.get(key);
    if (!cached || cached.expiry < Date.now()) {
      this.dataCache.delete(key);
      return null;
    }
    return cached.value as T;
  }

  cleanup(): void {
    const now = Date.now();
    for (const [key, cached] of this.cache.entries()) {
      if (cached.expiry < now) this.cache.delete(key);
    }
    for (const [key, cached] of this.dataCache.entries()) {
      if (cached.expiry < now) this.dataCache.delete(key);
    }
  }
}
