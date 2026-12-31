import type { FullConfig, Reporter, Suite } from '@playwright/test/reporter';
import { appendFileSync } from 'node:fs';
import { relative } from 'node:path';

/**
 * Names each test that failed and then passed when tried again, with why it failed, in the job's summary and as a
 * warning on the run. Playwright's own GitHub reporter marks such a test with an error, as it does one that failed twice.
 */
export default class RetryReport implements Reporter {
  private root = '';
  private suite: Suite | undefined;

  onBegin(config: FullConfig, suite: Suite) {
    this.root = config.rootDir;
    this.suite = suite;
  }

  onEnd() {
    const retried = (this.suite?.allTests() ?? [])
      .filter((test) => test.outcome() === 'flaky')
      .map((test) => {
        const failed = test.results.find((result) => result.status !== 'passed');
        const why = (failed?.error?.message ?? failed?.status ?? '').replace(/\u001b\[[0-9;]*m/g, '').split('\n')[0]!;
        const project = test.parent.project()?.name ?? '';
        return { title: test.titlePath().slice(3).join(' › '), at: `${relative(this.root, test.location.file)}:${test.location.line}`, project, why };
      });
    if (retried.length === 0) return;
    for (const { title, at, project, why } of retried) {
      console.log(`::warning title=Passed only when tried again in ${project}::${title} (${at}) first failed: ${why}`);
    }
    const file = process.env.GITHUB_STEP_SUMMARY;
    if (!file) return;
    const cell = (text: string) => text.replaceAll('|', '\\|');
    const rows = retried.map(({ title, at, project, why }) => `| ${[title, at, project, why].map(cell).join(' | ')} |`);
    appendFileSync(
      file,
      `### Passed only when tried again\n\nA browser crash does this, and so does a fault that comes and goes. Each one's trace is in this run's artifacts.\n\n| Test | At | Browser | First failed with |\n| --- | --- | --- | --- |\n${rows.join('\n')}\n`,
    );
  }
}
