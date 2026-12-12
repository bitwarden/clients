import { relative } from "node:path";

import { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

const NO_REASON = "No reason given";

/** Escapes a GitHub Actions workflow command message, see "Workflow commands" in GitHub's docs. */
function escapeData(message: string): string {
  return message.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
}

/**
 * Lists skipped tests by reason when the run ends. Built-in reporters only count them, which
 * hides a suite that stopped running because a server flag is off or the SeederApi is missing.
 * On GitHub Actions, each reason is also a warning on the run's summary.
 */
export default class SkipReporter implements Reporter {
  private readonly skipped = new Map<string, Set<string>>();

  onTestEnd(test: TestCase, result: TestResult): void {
    if (result.status !== "skipped") {
      return;
    }

    const reason =
      [...result.annotations, ...test.annotations].find((a) => a.type === "skip")?.description ||
      NO_REASON;
    const file = relative(process.cwd(), test.location.file);
    const titles = this.skipped.get(reason) ?? new Set<string>();
    titles.add(`${file}:${test.location.line} › ${test.title}`);
    this.skipped.set(reason, titles);
  }

  onEnd(): void {
    if (this.skipped.size === 0) {
      return;
    }

    const lines = ["", "Skipped tests:"];
    for (const [reason, titles] of this.skipped) {
      lines.push(`  ${reason} (${titles.size})`, ...[...titles].map((title) => `    ${title}`));
    }
    process.stdout.write(`${lines.join("\n")}\n`);

    if (process.env.GITHUB_ACTIONS) {
      for (const [reason, titles] of this.skipped) {
        const message = escapeData(`${titles.size} skipped: ${reason}\n${[...titles].join("\n")}`);
        process.stdout.write(`::warning title=Skipped tests::${message}\n`);
      }
    }
  }

  /** False, or Playwright drops the `dot` reporter it adds on CI beside `github`. */
  printsToStdio(): boolean {
    return false;
  }
}
