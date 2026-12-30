import { importProvidersFrom } from "@angular/core";
import { RouterModule } from "@angular/router";
import { Meta, StoryObj, applicationConfig } from "@storybook/angular";
import { of } from "rxjs";

import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { FileDownloadService } from "@bitwarden/common/platform/abstractions/file-download/file-download.service";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";
import { enabledFlags } from "@bitwarden/storybook";
import { PreloadedEnglishI18nModule } from "@bitwarden/web-vault/app/core/tests";

import {
  provideStoryChangeDetection,
  provideStoryLogService,
  provideStoryWebHeader,
} from "../testing/story-fixtures";

import { CoverageGapRow } from "./coverage-gaps";
import { CoveragePageComponent } from "./coverage-page.component";
import { CoverageService } from "./coverage.service";

/** An invented login, so the row shows its icon and username. */
const login = (name: string, username: string): CipherView => {
  const view = new CipherView();
  view.type = CipherType.Login;
  view.name = name;
  view.login = new LoginView();
  view.login.username = username;
  return view;
};

const row = (
  cipherId: string,
  cipherName: string | null,
  ungated: [string, string | null][],
  gated: [string, string | null][],
  username?: string,
): CoverageGapRow => ({
  cipherId,
  cipherName,
  cipher: cipherName != null && username != null ? login(cipherName, username) : null,
  ungatedFolders: ungated.map(([id, name]) => ({ id, name })),
  gatedFolders: gated.map(([id, name]) => ({ id, name })),
  // Every item the viewer can name opens for editing here; the unnamed one stays plain text.
  canEdit: cipherName != null,
});

/** Invented rows, including an item and a shared folder the viewer cannot name. */
const ROWS: CoverageGapRow[] = [
  row(
    "c1a2b3c4-0000-4000-8000-000000000001",
    "Payroll database",
    [["f-everyone", "Everyone"]],
    [["f-finance", "Finance"]],
    "payroll-admin",
  ),
  row(
    "c1a2b3c4-0000-4000-8000-000000000002",
    "Cloud console root",
    [
      ["f-engineering", "Engineering"],
      ["f-contractors", "Contractors"],
    ],
    [["f-infra", "Infrastructure"]],
    "root-admin",
  ),
  row(
    "c1a2b3c4-0000-4000-8000-000000000003",
    "Build server",
    [["f-engineering", "Engineering"]],
    [
      ["f-infra", "Infrastructure"],
      ["f-release", "Release"],
    ],
    "build-svc",
  ),
  row(
    "9d8c7b6a-0000-4000-8000-000000000004",
    null,
    [["5e4d3c2b-0000-4000-8000-000000000009", null]],
    [["f-finance", "Finance"]],
  ),
];

const withGaps = (loadGaps: () => Promise<CoverageGapRow[]>, hasAccessRules = true) =>
  applicationConfig({
    providers: [
      {
        provide: CoverageService,
        useValue: { loadGaps, hasAccessRules: async () => hasAccessRules },
      },
    ],
  });

export default {
  title: "Web/PAM/Coverage Insights",
  component: CoveragePageComponent,
  decorators: [
    applicationConfig({
      providers: [
        provideStoryChangeDetection(),
        importProvidersFrom(PreloadedEnglishI18nModule),
        // A wildcard route, since the header resolves its links against the router and the bare
        // `iframe.html` URL matches nothing in an empty route table (NG04002).
        importProvidersFrom(RouterModule.forRoot([{ path: "**", children: [] }])),
        provideStoryLogService(),
        ...provideStoryWebHeader(),
        // Read by the item icons. Favicons off, so the story makes no network requests.
        {
          provide: EnvironmentService,
          useValue: { environment$: of({ getIconsUrl: () => "https://icons.example" }) },
        },
        { provide: DomainSettingsService, useValue: { showFavicons$: of(false) } },
        // Export hands the CSV to this; the story only needs the button, not a download.
        { provide: FileDownloadService, useValue: { download: () => {} } },
      ],
    }),
  ],
  render: () => ({ template: `<app-pam-coverage-page />` }),
  // `app-header` reads this flag, so its layout matches the page's.
  globals: enabledFlags(FeatureFlag.VFO1Foundation),
  parameters: {
    design: {
      type: "figma",
      url: "https://www.figma.com/design/wBbKfPaZeMvYeuIX46zcAW/Coverage-insights?node-id=51-1318",
    },
  },
} as Meta<CoveragePageComponent>;

type Story = StoryObj<CoveragePageComponent>;

/**
 * The gap table, sorted by item: usernames, "+N" for extra folders, Edit on the items the viewer
 * can edit, Export, and a row the viewer cannot name (plain text, no Edit).
 */
export const Gaps: Story = {
  decorators: [withGaps(async () => ROWS)],
};

/** The page while it reads: the table as a placeholder. */
export const Loading: Story = {
  decorators: [withGaps(() => new Promise(() => {}))],
};

/** Nothing bypasses an access rule. */
export const NoGaps: Story = {
  decorators: [withGaps(async () => [])],
};

/** The organization has no access rule yet, so there is nothing to gate. */
export const NoAccessRules: Story = {
  decorators: [withGaps(async () => [], false)],
};

/** The read failed; Try again reads once more. */
export const Error: Story = {
  decorators: [withGaps(() => Promise.reject(new globalThis.Error("Story failure")))],
};
