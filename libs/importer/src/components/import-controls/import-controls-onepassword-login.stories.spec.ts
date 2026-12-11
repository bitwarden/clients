import { TestBed } from "@angular/core/testing";

import { I18nMockService } from "@bitwarden/components";

import { OnePasswordInlineScreen } from "./direct/onepassword/onepassword-inline-auth-ui";
import { ImportControlsOnePasswordLoginComponent } from "./import-controls-onepassword-login.component";

/** Every screen the card can show. A `Record` over the screen kinds, so adding a kind to the
 *  union without listing it here fails to compile, and the test below then requires a story. */
const STAGE_KINDS: Record<OnePasswordInlineScreen["kind"], true> = {
  idle: true,
  credentials: true,
  code: true,
  ssoLogin: true,
  ssoCode: true,
};

/** Guards the 1Password login stories' mock i18n table against drifting from what each stage's
 *  template resolves: a missing key renders as MISSING_KEY in Storybook and nowhere else. */

// @storybook/angular is ESM-only (can't require() it here) — stub just enough to extract the
// real moduleMetadata() config.
jest.mock("@storybook/angular", () => ({
  moduleMetadata: (metadata: unknown) => (storyFn: () => unknown) => ({
    ...(storyFn() as object),
    moduleMetadata: metadata,
  }),
}));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const stories = require("./import-controls-onepassword-login.stories");

describe("import-controls-onepassword-login.stories i18n coverage", () => {
  let missedKeys: string[];

  beforeEach(() => {
    missedKeys = [];
    jest.spyOn(I18nMockService.prototype, "t").mockImplementation(function (
      this: { lookupTable: Record<string, string | ((...args: unknown[]) => string)> },
      key: string,
      ...args: unknown[]
    ) {
      const value = this.lookupTable[key];
      if (value === undefined) {
        missedKeys.push(key);
        return `MISSING_KEY:${key}`;
      }
      return typeof value === "string" ? value : value(...args);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const storyNames = Object.keys(stories).filter((name) => name !== "default");

  it("has a story for every stage the card can show", () => {
    const shown = new Set<string>(storyNames.map((name) => stories[name].args.stage.kind));

    // "idle" is the account details form, which has its own stories.
    const missing = Object.keys(STAGE_KINDS).filter((kind) => kind !== "idle" && !shown.has(kind));

    expect(missing).toEqual([]);
  });

  it("has a story for each refused-value state", () => {
    const stages = storyNames.map((name) => stories[name].args.stage);

    expect(stages.some((stage) => stage.kind === "credentials" && stage.rejection != null)).toBe(
      true,
    );
    expect(stages.some((stage) => stage.kind === "code" && stage.previousCodeRejected)).toBe(true);
    expect(stages.some((stage) => stage.kind === "ssoCode" && stage.previousCodeRejected)).toBe(
      true,
    );
  });

  it.each(storyNames)("%s renders without a missing i18n key", async (name) => {
    const meta = stories.default;
    const metadata = (meta.decorators[0] as (storyFn: () => unknown) => any)(
      () => ({}),
    ).moduleMetadata;

    await TestBed.configureTestingModule({
      imports: [ImportControlsOnePasswordLoginComponent],
      providers: metadata.providers,
    }).compileComponents();

    const fixture = TestBed.createComponent(ImportControlsOnePasswordLoginComponent);
    fixture.componentRef.setInput("stage", stories[name].args.stage);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent.trim()).not.toBe("");
    expect(missedKeys).toEqual([]);
  });
});
