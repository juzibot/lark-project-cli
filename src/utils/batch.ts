/**
 * 批量处理 Promise 并控制并发量
 * 迁移自旧项目 utils.ts
 */
export async function processBatch<T, R>(
  items: T[],
  processor: (item: T, index: number) => Promise<R>,
  batchSize: number = 10,
  enableDelay: boolean = true,
  maxDelay: number = 200,
  minDelay: number = 100,
): Promise<R[]> {
  const results: R[] = [];

  async function processChunk(startIndex: number): Promise<void> {
    const chunk = items.slice(startIndex, startIndex + batchSize);
    if (chunk.length === 0) return;

    const promises = chunk.map(async (item, i) => {
      if (enableDelay) {
        await randomDelay(maxDelay, minDelay);
      }
      return processor(item, startIndex + i).catch(error => {
        console.error(`处理项 ${startIndex + i} 时出错:`, error);
        return null as unknown as R;
      });
    });

    const batchResults = await Promise.all(promises);
    results.push(...batchResults);
    await processChunk(startIndex + batchSize);
  }

  await processChunk(0);
  return results;
}

function randomDelay(maxDelay: number = 500, minDelay: number = 300): Promise<void> {
  const delay = Math.floor(Math.random() * (maxDelay - minDelay)) + minDelay;
  return new Promise(resolve => setTimeout(resolve, delay));
}
