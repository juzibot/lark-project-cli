import chalk from 'chalk';

export type OutputFormat = 'json' | 'table' | 'csv';

/**
 * 输出数据到 stdout（供 Claude 或管道消费）
 */
export function output(data: any, format: OutputFormat = 'json'): void {
  switch (format) {
    case 'json':
      outputJson(data);
      break;
    case 'table':
      outputTable(data);
      break;
    case 'csv':
      outputCsv(data);
      break;
  }
}

function outputJson(data: any): void {
  process.stdout.write(JSON.stringify(data, null, 2) + '\n');
}

function outputTable(data: any): void {
  if (Array.isArray(data)) {
    if (data.length === 0) {
      log('(empty)');
      return;
    }
    // 简单表格：取第一行的 key 作为列头
    const keys = Object.keys(data[0]);
    const widths = keys.map(k => Math.max(k.length, ...data.map(row => String(row[k] ?? '').length)));

    // 表头
    const header = keys.map((k, i) => k.padEnd(widths[i])).join('  ');
    const separator = widths.map(w => '-'.repeat(w)).join('  ');
    process.stdout.write(header + '\n');
    process.stdout.write(separator + '\n');

    // 数据行
    for (const row of data) {
      const line = keys.map((k, i) => String(row[k] ?? '').padEnd(widths[i])).join('  ');
      process.stdout.write(line + '\n');
    }
  } else {
    // 单个对象：key-value 格式
    for (const [key, value] of Object.entries(data)) {
      process.stdout.write(`${key}: ${JSON.stringify(value)}\n`);
    }
  }
}

function outputCsv(data: any): void {
  if (!Array.isArray(data) || data.length === 0) return;

  const keys = Object.keys(data[0]);
  process.stdout.write(keys.join(',') + '\n');

  for (const row of data) {
    const values = keys.map(k => {
      const val = String(row[k] ?? '');
      if (val.includes(',') || val.includes('"') || val.includes('\n')) {
        return `"${val.replace(/"/g, '""')}"`;
      }
      return val;
    });
    process.stdout.write(values.join(',') + '\n');
  }
}

/**
 * 日志输出到 stderr（不影响管道数据）
 */
export function log(message: string): void {
  process.stderr.write(message + '\n');
}

export function logVerbose(message: string, verbose: boolean): void {
  if (verbose) {
    process.stderr.write(chalk.gray(`[verbose] ${message}`) + '\n');
  }
}

export function logError(message: string): void {
  process.stderr.write(chalk.red(`[error] ${message}`) + '\n');
}

export function logSuccess(message: string): void {
  process.stderr.write(chalk.green(`[ok] ${message}`) + '\n');
}

export function logWarning(message: string): void {
  process.stderr.write(chalk.yellow(`[warn] ${message}`) + '\n');
}
