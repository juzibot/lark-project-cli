export type QuarterType = 'Q1' | 'Q2' | 'Q3' | 'Q4';

const QUARTER_MONTHS: Record<QuarterType, number[]> = {
  Q1: [1, 2, 3],
  Q2: [4, 5, 6],
  Q3: [7, 8, 9],
  Q4: [10, 11, 12],
};

/**
 * 检查时间戳是否属于指定季度
 */
export function isInQuarter(quarter: QuarterType, timestamp: number): boolean {
  const date = new Date(timestamp);
  const month = date.getMonth() + 1;
  return QUARTER_MONTHS[quarter].includes(month);
}

/**
 * 获取当前季度
 */
export function getCurrentQuarter(): QuarterType {
  const month = new Date().getMonth() + 1;
  if (month <= 3) return 'Q1';
  if (month <= 6) return 'Q2';
  if (month <= 9) return 'Q3';
  return 'Q4';
}

/**
 * 获取季度的起止日期
 */
export function getQuarterRange(quarter: QuarterType, year?: number): { start: Date; end: Date } {
  const y = year || new Date().getFullYear();
  const months = QUARTER_MONTHS[quarter];
  const start = new Date(y, months[0] - 1, 1);
  const end = new Date(y, months[2], 0, 23, 59, 59, 999);
  return { start, end };
}

/**
 * 解析时间段字符串，返回起止时间戳
 * 支持格式：7d, 30d, 3m, 1y
 */
export function parsePeriod(period: string): { start: number; end: number } {
  const now = Date.now();
  const match = period.match(/^(\d+)([dmy])$/);
  if (!match) {
    throw new Error(`无效的时间段格式: ${period}，支持 7d, 30d, 3m, 1y`);
  }

  const value = parseInt(match[1], 10);
  const unit = match[2];
  let ms: number;

  switch (unit) {
    case 'd':
      ms = value * 24 * 60 * 60 * 1000;
      break;
    case 'm':
      ms = value * 30 * 24 * 60 * 60 * 1000;
      break;
    case 'y':
      ms = value * 365 * 24 * 60 * 60 * 1000;
      break;
    default:
      throw new Error(`未知的时间单位: ${unit}`);
  }

  return { start: now - ms, end: now };
}
