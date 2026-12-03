/** A browser, or an element to search within. */
type Scope = Pick<WebdriverIO.Browser, "$" | "$$"> | Pick<WebdriverIO.Element, "$" | "$$">;

/** Role of the component library's dialogs, which carry no test ids. */
export const DIALOG = '[role="dialog"]';

/** CSS selector for the elements carrying any of the `data-testid`s. */
export function testIdSelector(...testIds: string[]): string {
  return testIds.map((testId) => `[data-testid="${testId}"]`).join(", ");
}

export function byTestId(scope: Scope, testId: string) {
  return scope.$(testIdSelector(testId));
}

/** The first element carrying any of the `data-testid`s, e.g. one control rendered under two ids. */
export function byAnyTestId(scope: Scope, ...testIds: string[]) {
  return scope.$(testIdSelector(...testIds));
}

/** An XPath string literal for `text`, whichever quotes it holds. */
export function xpathLiteral(text: string): string {
  if (!text.includes('"')) {
    return `"${text}"`;
  }

  if (!text.includes("'")) {
    return `'${text}'`;
  }

  return `concat(${text
    .split('"')
    .map((part) => `"${part}"`)
    .join(`, '"', `)})`;
}
