import { Command } from 'commander';
import { getApiClient } from '../services/api-client';
import { output, logError } from '../formatter';
import { GlobalOptions } from '../types';

export function registerListTeams(program: Command): void {
  program
    .command('list-teams')
    .description('列出团队成员')
    .action(async () => {
      const opts = program.opts() as GlobalOptions;
      try {
        const client = getApiClient({ projectKey: opts.projectKey, verbose: opts.verbose });
        const teams = await client.get<any[]>('teams/all');
        output(teams, opts.format);
      } catch (err: any) {
        logError(err.message);
        process.exit(1);
      }
    });
}
