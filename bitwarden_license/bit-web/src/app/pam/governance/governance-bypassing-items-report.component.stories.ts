import { importProvidersFrom, signal } from "@angular/core";
import { RouterModule } from "@angular/router";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";
import { BehaviorSubject, of } from "rxjs";
import { expect, findAllByRole, findByPlaceholderText, userEvent, within } from "storybook/test";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { PasswordRepromptService } from "@bitwarden/vault";
import { PreloadedEnglishI18nModule } from "@bitwarden/web-vault/app/core/tests";

import {
  coverageGapRows,
  coverageGapsSnapshot,
  gatingGapsUnavailableSnapshot,
  noRulesSnapshot,
  snapshot,
} from "../testing/governance-fixtures";
import {
  provideStoryChangeDetection,
  provideStoryLogService,
  provideStoryWebHeader,
} from "../testing/story-fixtures";

import type { GovernanceSnapshot } from "./governance";
import { GovernanceBypassingItemsReportComponent } from "./governance-bypassing-items-report.component";
import { GovernanceService } from "./governance.service";

function story(
  data: GovernanceSnapshot | null,
  options: { loading?: boolean; failed?: boolean } = {},
) {
  return [
    moduleMetadata({
      imports: [GovernanceBypassingItemsReportComponent],
      providers: [
        {
          provide: GovernanceService,
          useValue: {
            snapshot: signal(data),
            detailLoading: signal(options.loading ?? false),
            loadFailed: signal(options.failed ?? false),
            load: async (): Promise<void> => undefined,
          },
        },
        {
          provide: OrganizationService,
          useValue: {
            organizations$: () =>
              of([
                {
                  id: "",
                  canManageAccessRules: true,
                  canViewAllCollections: true,
                },
              ]),
          },
        },
      ],
    }),
    applicationConfig({
      providers: [
        {
          provide: AccountService,
          useValue: { activeAccount$: new BehaviorSubject({ id: "user-1" }) },
        },
        { provide: ConfigService, useValue: { getFeatureFlag$: () => of(true) } },
        { provide: FileDownloadService, useValue: { download: (): void => undefined } },
        // Only read when an item opens, which no story does.
        { provide: PasswordRepromptService, useValue: { showPasswordPrompt: async () => true } },
        { provide: ValidationService, useValue: { showError: (): void => undefined } },
      ],
    }),
  ];
}

/** The Coverage page: items an enabled rule gates in one shared folder and leaves open in another. */
export default {
  title: "Web/PAM/Coverage",
  decorators: [
    applicationConfig({
      providers: [
        provideStoryChangeDetection(),
        importProvidersFrom(PreloadedEnglishI18nModule),
        importProvidersFrom(RouterModule.forRoot([{ path: "**", children: [] }])),
        provideStoryLogService(),
        ...provideStoryWebHeader(),
      ],
    }),
  ],
} as Meta;

type Story = StoryObj;

const bypassingItems = {
  render: () => ({ template: `<app-governance-bypassing-items-report />` }),
};

async function search(canvasElement: HTMLElement, text: string): Promise<void> {
  const box = await findByPlaceholderText(canvasElement, /search items/i);
  await userEvent.type(box, text);
}

async function filterByFolder(canvasElement: HTMLElement, label: string): Promise<void> {
  await userEvent.click(within(canvasElement).getByRole("button", { name: /shared folders/i }));
  // The filter's rows render into the CDK overlay, outside the story canvas.
  const options = await findAllByRole(document.body, "treeitem");
  const option = options.find((candidate) => candidate.textContent?.includes(label));
  await expect(option).toBeDefined();
  await userEvent.click(option!);
}

/** Items an enabled rule gates in one shared folder and leaves open in another. */
export const BypassingItems: Story = {
  ...bypassingItems,
  decorators: story(coverageGapsSnapshot()),
};

export const BypassingItemsLoading: Story = {
  ...bypassingItems,
  decorators: story(snapshot({ gatingGaps: { count: 2, rows: null } }), { loading: true }),
};

/** The read failed: the toolbar and header stay and the table body carries the error. */
export const BypassingItemsError: Story = {
  ...bypassingItems,
  decorators: story(null, { failed: true }),
};

/** No access rule exists yet, so there is nothing to cover. */
export const BypassingItemsNoRules: Story = {
  ...bypassingItems,
  decorators: story(noRulesSnapshot()),
};

/** Every item is covered: there are no gaps and the summary still shows. */
export const BypassingItemsNone: Story = {
  ...bypassingItems,
  decorators: story(snapshot({ gatingGaps: { count: 0, rows: [] } })),
};

/** The list could not be read to its end: one neutral state, and nothing says why. */
export const BypassingItemsUnavailable: Story = {
  ...bypassingItems,
  decorators: story(gatingGapsUnavailableSnapshot()),
};

/** A search with no match, typed into the real search box. */
export const BypassingItemsNoSearchMatch: Story = {
  ...bypassingItems,
  decorators: story(coverageGapsSnapshot()),
  play: async ({ canvasElement }) => {
    await search(canvasElement, "no item has this name");
  },
};

/**
 * A search narrows the list to one item, then a shared folder that item is not in is selected in
 * the real filter menu, so no row matches the filters.
 */
export const BypassingItemsNoFilterMatch: Story = {
  ...bypassingItems,
  decorators: story(coverageGapsSnapshot()),
  play: async ({ canvasElement }) => {
    const [first] = coverageGapRows();
    await search(canvasElement, first.cipherName ?? "");
    const outside = coverageGapRows()
      .flatMap((row) => [...row.ungatedCollections, ...row.gatedCollections])
      .find(
        (ref) =>
          ref.name != null &&
          ![...first.ungatedCollections, ...first.gatedCollections].some(
            (own) => own.id === ref.id,
          ),
      );
    await filterByFolder(canvasElement, outside?.name ?? "");
  },
};
