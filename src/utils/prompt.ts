import * as readline from 'readline';
import chalk from 'chalk';

/**
 * 检查是否在交互式终端中运行
 */
function ensureTTY(): void {
  if (!process.stdin.isTTY) {
    process.stderr.write(chalk.red('[error] setup 命令需要在交互式终端中运行\n'));
    process.exit(1);
  }
}

/**
 * 创建 readline 接口（输出到 stderr，不影响 stdout 管道）
 */
function createRL(): readline.Interface {
  return readline.createInterface({
    input: process.stdin,
    output: process.stderr,
  });
}

/**
 * 提问并获取用户输入
 */
export async function ask(question: string, defaultValue?: string): Promise<string> {
  ensureTTY();
  const rl = createRL();
  const prompt = defaultValue
    ? `${question} [${defaultValue}]: `
    : `${question}: `;

  return new Promise((resolve) => {
    rl.question(prompt, (answer) => {
      rl.close();
      const trimmed = answer.trim();
      resolve(trimmed || defaultValue || '');
    });
  });
}

/**
 * 提问并获取用户输入（必填，空输入会重新提问）
 */
export async function askRequired(question: string): Promise<string> {
  while (true) {
    const answer = await ask(question);
    if (answer) return answer;
    process.stderr.write(chalk.yellow('  此项为必填，请输入内容\n'));
  }
}

/**
 * 隐藏输入的提问（用于密码/密钥）
 */
export async function askSecret(question: string): Promise<string> {
  ensureTTY();

  return new Promise((resolve) => {
    process.stderr.write(`${question}: `);

    // readline close() 会 pause stdin，需要先恢复
    process.stdin.resume();

    if (process.stdin.setRawMode) {
      process.stdin.setRawMode(true);
    }

    // 确保异常退出时恢复终端状态
    const restoreTerminal = () => {
      if (process.stdin.setRawMode) {
        process.stdin.setRawMode(false);
      }
      process.stdin.removeListener('data', rawListener);
    };

    const exitHandler = () => restoreTerminal();
    process.on('exit', exitHandler);

    let input = '';
    const rawListener = (buf: Buffer) => {
      const str = buf.toString();
      if (str === '\r' || str === '\n') {
        restoreTerminal();
        process.removeListener('exit', exitHandler);
        process.stderr.write('\n');
        resolve(input.trim());
      } else if (str === '\u0003') {
        // Ctrl+C
        restoreTerminal();
        process.removeListener('exit', exitHandler);
        process.stderr.write('\n');
        process.exit(0);
      } else if (str === '\u007F' || str === '\b') {
        if (input.length > 0) {
          input = input.slice(0, -1);
          process.stderr.write('\b \b');
        }
      } else {
        input += str;
        process.stderr.write('*');
      }
    };

    process.stdin.on('data', rawListener);
  });
}

/**
 * 必填的隐藏输入
 */
export async function askSecretRequired(question: string): Promise<string> {
  while (true) {
    const answer = await askSecret(question);
    if (answer) return answer;
    process.stderr.write(chalk.yellow('  此项为必填，请输入内容\n'));
  }
}

/**
 * 确认提问 (y/n)
 */
export async function confirm(question: string, defaultYes: boolean = true): Promise<boolean> {
  const hint = defaultYes ? 'Y/n' : 'y/N';
  const answer = await ask(`${question} (${hint})`);

  if (!answer) return defaultYes;
  return answer.toLowerCase().startsWith('y');
}

/**
 * 数字选择列表
 */
export async function select(
  question: string,
  options: { label: string; value: string }[],
): Promise<string> {
  process.stderr.write(`\n${question}\n`);
  options.forEach((opt, i) => {
    process.stderr.write(`  ${chalk.cyan(String(i + 1))}. ${opt.label}\n`);
  });

  while (true) {
    const answer = await ask('请输入序号');
    const index = parseInt(answer, 10) - 1;
    if (index >= 0 && index < options.length) {
      return options[index].value;
    }
    process.stderr.write(chalk.yellow(`  请输入 1-${options.length} 之间的数字\n`));
  }
}
