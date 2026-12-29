import { NgTemplateOutlet } from "@angular/common";
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, FormRecord, ReactiveFormsModule } from "@angular/forms";
import { NavigationEnd, Router } from "@angular/router";
import { RouterTestingModule } from "@angular/router/testing";
import {
  applicationConfig,
  componentWrapperDecorator,
  Meta,
  moduleMetadata,
  StoryObj,
} from "@storybook/angular";
import { filter as rxFilter, map } from "rxjs";
import { expect, screen, userEvent, waitFor, within } from "storybook/test";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { GlobalStateProvider, StateProvider } from "@bitwarden/state";

import { AsyncActionsModule } from "../../async-actions";
import { BulkActionComponent } from "../../bulk-actions-bar/bulk-action.component";
import { BulkActionsBarComponent } from "../../bulk-actions-bar/bulk-actions-bar.component";
import { BulkAdditionalActionComponent } from "../../bulk-actions-bar/bulk-additional-action.component";
import { ButtonModule } from "../../button";
import { ChipActionComponent } from "../../chips/chip-action";
import { DialogModule } from "../../dialog";
import {
  FilterMenuModule,
  type FilterOptionIconTile,
  type FilterOptionNode,
} from "../../filter-menu";
import { FormFieldModule } from "../../form-field";
import { HoverRevealDirective } from "../../hover-reveal";
import { IconButtonModule } from "../../icon-button";
import { IconTileComponent, type IconTileVariant } from "../../icon-tile/icon-tile.component";
import { InputModule } from "../../input/input.module";
import { LayoutComponent, PageComponent } from "../../layout";
import { mockLayoutI18n } from "../../layout/mocks";
import { PopoverComponent, PopoverModule, PopoverRef, PopoverService } from "../../popover";
import { SearchModule } from "../../search";
import { SkeletonTextComponent } from "../../skeleton";
import { TypographyModule } from "../../typography";
import { I18nMockService, StorybookGlobalStateProvider, StorybookStateProvider } from "../../utils";

import { BitCellDefDirective } from "./bit-cell-def.directive";
import { BitCellLoadingDirective } from "./bit-cell-loading.directive";
import { BitCellComponent } from "./bit-cell.component";
import { BitColumnComponent } from "./bit-column.component";
import { BitHeaderCellComponent } from "./bit-header-cell.component";
import { BitHeaderRowComponent } from "./bit-header-row.component";
import { BitRowGroupComponent } from "./bit-row-group.component";
import { BitRowComponent } from "./bit-row.component";
import { BitTablePaginatorComponent, type TableRowRange } from "./bit-table-paginator.component";
import { BitTableToolbarComponent } from "./bit-table-toolbar.component";
import { TableDef, defineTable } from "./table-def";
import { BitTableV2Component } from "./table-v2.component";

type DemoRow = { id: number; name: string; other: string };
type UsersRow = { id: number; name: string; email: string; starred: boolean };

@Component({
  selector: "demo-status-column",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BitColumnComponent, BitCellDefDirective, BitHeaderCellComponent, BitCellComponent],
  template: `
    <bit-column sortable>
      <bit-header-cell>Status</bit-header-cell>
      <bit-cell *bitCellDef="table().columns.other; let row">
        <span class="tw-rounded tw-bg-bg-brand-soft tw-px-2 tw-py-0.5 tw-text-xs">
          {{ row.other }}
        </span>
      </bit-cell>
    </bit-column>
  `,
})
class DemoStatusColumnComponent {
  readonly table = input.required<TableDef<DemoRow>>();
}

/** The item types the spec's Type sheet lists, plus `note`. */
const VAULT_ITEM_TYPES = [
  { value: "login", label: "Login" },
  { value: "card", label: "Card" },
  { value: "bankAccount", label: "Bank account" },
  { value: "identity", label: "Identity" },
  { value: "sshKey", label: "SSH key" },
  { value: "note", label: "Secure note" },
] as const;

type VaultItemType = (typeof VAULT_ITEM_TYPES)[number]["value"];

const typeLabel = (type: VaultItemType) =>
  VAULT_ITEM_TYPES.find((entry) => entry.value === type)?.label ?? type;

type VaultRow = {
  id: number;
  name: string;
  type: VaultItemType;
  vault: "mine" | "acme";
  collectionIds: string[];
  /** `null` is the spec's "No folders" option. */
  folderId: string | null;
  favorite: boolean;
};

const VAULT_ROWS: VaultRow[] = [
  {
    id: 1,
    name: "Acme",
    type: "login",
    vault: "acme",
    collectionIds: ["eng"],
    folderId: "work",
    favorite: true,
  },
  {
    id: 2,
    name: "Amazon",
    type: "login",
    vault: "mine",
    collectionIds: [],
    folderId: "entertainment",
    favorite: false,
  },
  {
    id: 3,
    name: "Apple ID",
    type: "login",
    vault: "mine",
    collectionIds: [],
    folderId: null,
    favorite: true,
  },
  {
    id: 4,
    name: "Chase Bank",
    type: "card",
    vault: "acme",
    collectionIds: ["ops"],
    folderId: null,
    favorite: false,
  },
  {
    id: 5,
    name: "Corporate amex",
    type: "card",
    vault: "acme",
    collectionIds: ["ops", "eng"],
    folderId: "work",
    favorite: true,
  },
  {
    id: 6,
    name: "Datadog",
    type: "login",
    vault: "acme",
    collectionIds: ["eng"],
    folderId: "utilities",
    favorite: false,
  },
  {
    id: 7,
    name: "Docusign",
    type: "login",
    vault: "acme",
    collectionIds: ["ops"],
    folderId: "healthcare",
    favorite: false,
  },
  {
    id: 8,
    name: "Recovery codes",
    type: "note",
    vault: "mine",
    collectionIds: ["personal"],
    folderId: "social",
    favorite: false,
  },
  {
    id: 9,
    name: "Wifi password",
    type: "note",
    vault: "acme",
    collectionIds: ["pm"],
    folderId: "subscriptions",
    favorite: false,
  },
  {
    id: 10,
    name: "GitHub",
    type: "login",
    vault: "acme",
    collectionIds: ["eng"],
    folderId: "work",
    favorite: false,
  },
  {
    id: 11,
    name: "Chase checking",
    type: "bankAccount",
    vault: "mine",
    collectionIds: [],
    folderId: "subscriptions",
    favorite: false,
  },
  {
    id: 12,
    name: "Wells Fargo savings",
    type: "bankAccount",
    vault: "mine",
    collectionIds: [],
    folderId: null,
    favorite: false,
  },
  {
    id: 13,
    name: "Home address",
    type: "identity",
    vault: "mine",
    collectionIds: [],
    folderId: "utilities",
    favorite: false,
  },
  {
    id: 14,
    name: "Work identity",
    type: "identity",
    vault: "acme",
    collectionIds: ["ops"],
    folderId: "work",
    favorite: false,
  },
  {
    id: 15,
    name: "Deploy key",
    type: "sshKey",
    vault: "acme",
    collectionIds: ["eng", "ci"],
    folderId: null,
    favorite: false,
  },
];

const VAULTS = [
  { id: "mine", name: "My vault" },
  { id: "acme", name: "Acme corporation" },
] as const;

/**
 * Matches the spec's My folders sheet: "No folders" is the `null` option, and each folder
 * carries its own tag tile colour. There is no pink in the decorative families, so
 * Subscriptions uses `brand`.
 */
const FOLDERS = [
  { id: "entertainment", name: "Entertainment", variant: "green" },
  { id: "healthcare", name: "Healthcare", variant: "red" },
  { id: "social", name: "Social media", variant: "orange" },
  { id: "subscriptions", name: "Subscriptions", variant: "brand" },
  { id: "utilities", name: "Utilities", variant: "purple" },
  { id: "work", name: "Work", variant: "gray" },
] as const satisfies readonly { id: string; name: string; variant: IconTileVariant }[];

const COLLECTION_ORGS = [
  {
    name: "Acme corporation",
    collections: [
      {
        id: "eng",
        name: "Engineering",
        children: [
          { id: "monitoring", name: "Monitoring" },
          { id: "infra", name: "Infrastructure", children: [{ id: "ci", name: "CI/CD" }] },
        ],
      },
      { id: "ops", name: "Operations" },
      { id: "pm", name: "Project management" },
      { id: "security", name: "Security" },
      { id: "design", name: "Design" },
      { id: "marketing", name: "Marketing" },
      { id: "sales", name: "Sales" },
    ],
  },
  {
    name: "My vault",
    collections: [
      { id: "personal", name: "Personal" },
      { id: "finance", name: "Finance" },
      { id: "travel", name: "Travel" },
    ],
  },
];

type VaultFilters = {
  search?: string;
  type?: VaultRow["type"];
  vault?: string[];
  collection?: string[];
  folder?: (string | null)[];
  favorite?: boolean;
};

/**
 * Filtering with the form-group model: each chip declares a `key`, owns its own
 * selection, and the table collects them into `table.filterValues()` (a
 * `{ key: value }` object). The model's `filter` reads that object — no per-chip
 * state or `ngModel`. `filters` seeds the initial selection.
 *
 * Shows the range of menu content: a radio group (Type), a checkbox group
 * (Vault), a checkbox group with in-menu search + collapsible sections
 * (Shared folders), and a toggle (Favorites).
 */
@Component({
  selector: "demo-filterable-table",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
    BitTableToolbarComponent,
    FilterMenuModule,
    SearchModule,
    ButtonModule,
    LayoutComponent,
    NgTemplateOutlet,
  ],
  template: `
    <bit-layout>
      <bit-table-v2 [tableDef]="table" [filter]="filter" [presentation]="presentation()">
        <bit-table-toolbar>
          <bit-search class="tw-flex-1" placeholder="Search" aria-label="Search"></bit-search>
          <button bitButton buttonType="primary" type="button" slot="end">New</button>

          <bit-filter-menu key="type" placeholderText="Type" unsetLabel="All">
            @for (option of typeOptions; track option.value) {
              <bit-filter-option [value]="option.value">
                {{ option.label }}
              </bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-divider></bit-filter-divider>

          <bit-filter-menu icon="bwi-vault" key="vault" placeholderText="Vault" multiple>
            @for (option of vaultOptions; track option.value) {
              <bit-filter-option [value]="option.value">
                {{ option.label }}
              </bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-menu
            icon="bwi-shared-folder"
            key="collection"
            placeholderText="Shared folders"
            multiple
          >
            @for (org of collectionOrgs; track org.name) {
              <bit-filter-section [label]="org.name" collapsible>
                @for (collection of org.collections; track collection.id) {
                  <bit-filter-option [value]="collection.id">
                    {{ collection.name }}
                    @for (child of collection.children ?? []; track child.id) {
                      <bit-filter-option [value]="child.id">
                        {{ child.name }}
                        @for (grandchild of child.children ?? []; track grandchild.id) {
                          <bit-filter-option [value]="grandchild.id">
                            {{ grandchild.name }}
                          </bit-filter-option>
                        }
                      </bit-filter-option>
                    }
                  </bit-filter-option>
                }
              </bit-filter-section>
            }
          </bit-filter-menu>

          <bit-filter-toggle
            key="favorite"
            label="Favorites"
            icon="bwi-star"
            iconActive="bwi-star-f"
          ></bit-filter-toggle>
        </bit-table-toolbar>

        <bit-column sortable defaultSort="asc">
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column sortable width="150px">
          <bit-header-cell>Type</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.type; let row">{{ typeName(row.type) }}</bit-cell>
        </bit-column>
        <bit-column width="160px">
          <bit-header-cell>Vault</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.vault; let row">{{ vaultName(row.vault) }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    </bit-layout>
  `,
})
class DemoFilterableTableComponent {
  readonly presentation = input<"table" | "list">("table");

  protected readonly data = signal(VAULT_ROWS);
  protected readonly table = defineTable<VaultRow>(this.data);

  protected readonly filter = (row: VaultRow, f: Partial<VaultFilters>) =>
    (!f.search || row.name.toLowerCase().includes(f.search.toLowerCase())) &&
    (f.type == null || row.type === f.type) &&
    (!f.vault?.length || f.vault.includes(row.vault)) &&
    (!f.collection?.length || f.collection.some((c) => row.collectionIds.includes(c))) &&
    (!f.favorite || row.favorite);

  // Options carry no `count` — the table computes faceted counts automatically
  // (rows matching each option given the other active filters).
  protected readonly typeOptions = VAULT_ITEM_TYPES;

  protected readonly vaultOptions = VAULTS.map((vault) => ({
    value: vault.id,
    label: vault.name,
  }));

  /** Collections grouped by org. The in-menu search narrows them automatically. */
  protected readonly collectionOrgs = COLLECTION_ORGS;

  protected vaultName(id: string): string {
    return VAULTS.find((v) => v.id === id)?.name ?? id;
  }

  protected readonly typeName = typeLabel;
}

type LargeVaultRow = {
  id: number;
  name: string;
  type: VaultItemType;
  vault: string;
  collectionIds: string[];
  folderId: string;
};

type LargeVaultFilters = {
  search?: string;
  type?: VaultItemType;
  vault?: string[];
  collection?: string[];
  folder?: string[];
};

const slug = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-");

const LARGE_ORGS = [
  { id: "acme", name: "Acme Corp", enabled: true },
  { id: "globex", name: "Globex", enabled: true },
  { id: "initech", name: "Initech", enabled: true },
  { id: "hooli", name: "Hooli", enabled: true },
  { id: "umbrella", name: "Umbrella Group", enabled: false },
];

const LARGE_DEPARTMENTS = ["Engineering", "Marketing", "Finance"];
const LARGE_TEAMS = ["Platform", "Mobile", "Data"];

const LARGE_COLLECTION_ORGS = LARGE_ORGS.map((org) => ({
  ...org,
  collections: LARGE_DEPARTMENTS.map((department) => {
    const id = `${org.id}-${slug(department)}`;
    return {
      value: id,
      label: department,
      qualifier: org.name,
      options: LARGE_TEAMS.map((team) => ({
        value: `${id}-${slug(team)}`,
        label: team,
        qualifier: org.name,
      })),
    };
  }),
}));

const LARGE_FOLDER_GROUPS = [
  "Banking",
  "Clients",
  "Family",
  "Health",
  "Home",
  "Insurance",
  "Projects",
  "Travel",
  "Work",
];
const LARGE_FOLDER_YEARS = ["2022", "2023", "2024", "2025"];

const LARGE_FOLDERS: FilterOptionNode[] = [
  { value: "none", label: "Items with no folder" },
  ...LARGE_FOLDER_GROUPS.map((group, i) => ({
    value: slug(group),
    label: group,
    dividerBefore: i === 0,
    options: LARGE_FOLDER_YEARS.map((year) => ({ value: `${slug(group)}-${year}`, label: year })),
  })),
];

const LARGE_ROWS: LargeVaultRow[] = (() => {
  const collections = LARGE_COLLECTION_ORGS.flatMap((org) =>
    org.collections.flatMap((c) => [c.value, ...c.options.map((o) => o.value)]),
  );
  const folders = LARGE_FOLDERS.flatMap((f) => [
    f.value as string,
    ...(f.options ?? []).map((o) => o.value as string),
  ]);
  return Array.from({ length: 180 }, (_, i) => {
    const org = LARGE_ORGS[i % (LARGE_ORGS.length + 1)];
    const collection = collections.filter((c) => org != null && c.startsWith(`${org.id}-`))[i % 12];
    return {
      id: i,
      name: `Item ${i + 1}`,
      type: VAULT_ITEM_TYPES[i % VAULT_ITEM_TYPES.length].value,
      vault: org?.id ?? "mine",
      collectionIds: collection ? [collection] : [],
      folderId: folders[(i * 7) % folders.length],
    };
  });
})();

@Component({
  selector: "demo-labeled-filter-table",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
    BitTableToolbarComponent,
    FilterMenuModule,
    SearchModule,
  ],
  template: `
    <div class="tw-flex tw-flex-col tw-h-[560px]" [style.width.px]="width()">
      <bit-table-v2
        [tableDef]="table"
        [filter]="filter"
        [filters]="applied()"
        presentation="list"
        height="fill"
      >
        <bit-table-toolbar labeledFilterRow [(filtersExpanded)]="expanded">
          <bit-search class="tw-flex-1" placeholder="Search" aria-label="Search"></bit-search>

          <bit-filter-menu
            key="type"
            appearance="button"
            placeholderText="Type"
            unsetLabel="All types"
            [searchable]="false"
          >
            @for (option of typeOptions; track option.value) {
              <bit-filter-option [value]="option.value">{{ option.label }}</bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-menu
            key="vault"
            appearance="button"
            placeholderText="Vault"
            multiple
            [searchable]="false"
          >
            <bit-filter-option [value]="'mine'">My vault</bit-filter-option>
            @for (org of orgs; track org.id) {
              @if (org.enabled) {
                <bit-filter-option [value]="org.id">{{ org.name }}</bit-filter-option>
              } @else {
                <bit-filter-option
                  [value]="org.id"
                  description="Deactivated"
                  [iconTile]="{ icon: 'bwi-exclamation-triangle', variant: 'warning' }"
                  >{{ org.name }}</bit-filter-option
                >
              }
            }
          </bit-filter-menu>

          <bit-filter-menu
            key="collection"
            appearance="button"
            placeholderText="Shared folder"
            multiple
            [searchable]="true"
          >
            @for (org of collectionOrgs; track org.id) {
              <bit-filter-section [label]="org.name" collapsible [options]="org.collections" />
            }
          </bit-filter-menu>

          <bit-filter-menu
            key="folder"
            appearance="button"
            placeholderText="Folder"
            multiple
            [searchable]="true"
            [options]="folders"
          />
        </bit-table-toolbar>

        <bit-column>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    </div>
  `,
})
class DemoLabeledFilterTableComponent {
  readonly width = input(480);
  readonly collapsed = input(false, { transform: booleanAttribute });
  readonly applied = input<Partial<LargeVaultFilters>>({});

  protected readonly expanded = linkedSignal(() => !this.collapsed());

  protected readonly table = defineTable<LargeVaultRow>(signal(LARGE_ROWS));
  protected readonly typeOptions = VAULT_ITEM_TYPES;
  protected readonly orgs = LARGE_ORGS;
  protected readonly collectionOrgs = LARGE_COLLECTION_ORGS;
  protected readonly folders = LARGE_FOLDERS;

  protected readonly filter = (row: LargeVaultRow, f: Partial<LargeVaultFilters>) =>
    (!f.search || row.name.toLowerCase().includes(f.search.toLowerCase())) &&
    (f.type == null || row.type === f.type) &&
    (!f.vault?.length || f.vault.includes(row.vault)) &&
    (!f.collection?.length || f.collection.some((c) => row.collectionIds.includes(c))) &&
    (!f.folder?.length || f.folder.includes(row.folderId));
}

@Component({
  selector: "demo-filter-coachmark-table",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
    BitTableToolbarComponent,
    FilterMenuModule,
    SearchModule,
    ButtonModule,
    PopoverModule,
  ],
  template: `
    <!-- Popup-sized: the chips can't fit, so the toolbar shows the filter button at any viewport. -->
    <div class="tw-flex tw-flex-col" style="width: 380px; height: 600px">
      <bit-table-v2 [tableDef]="table" [filter]="filter" presentation="list" height="fill">
        <bit-table-toolbar
          [(filterDialogOpen)]="filterDialogOpen"
          (filterDialogOpenChange)="$event || endTour()"
        >
          <bit-search class="tw-flex-1" placeholder="Search" aria-label="Search"></bit-search>
          <button bitButton buttonType="primary" type="button" slot="end" (click)="start()">
            Start tour
          </button>

          <bit-filter-menu key="type" placeholderText="Type" unsetLabel="All">
            @for (option of typeOptions; track option.value) {
              <bit-filter-option [value]="option.value">{{ option.label }}</bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-menu icon="bwi-vault" key="vault" placeholderText="Vault" multiple>
            @for (option of vaultOptions; track option.value) {
              <bit-filter-option [value]="option.value">{{ option.label }}</bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-menu
            icon="bwi-shared-folder"
            key="collection"
            placeholderText="Shared folders"
            multiple
          >
            @for (org of collectionOrgs; track org.name) {
              <bit-filter-section [label]="org.name">
                @for (collection of org.collections; track collection.id) {
                  <bit-filter-option [value]="collection.id">{{
                    collection.name
                  }}</bit-filter-option>
                }
              </bit-filter-section>
            }
          </bit-filter-menu>

          <bit-filter-toggle
            key="favorite"
            label="Favorites"
            icon="bwi-star"
            iconActive="bwi-star-f"
          ></bit-filter-toggle>
        </bit-table-toolbar>

        <bit-column sortable defaultSort="asc">
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    </div>

    <bit-popover [title]="'Filters'" (closed)="endTour()" #filtersCoachmark>
      <div>Narrow the list by type or vault.</div>
      <div class="tw-mt-4">
        <button type="button" bitButton buttonType="primary" (click)="next()">Next</button>
      </div>
    </bit-popover>
    <bit-popover [title]="'Vaults'" (closed)="endTour()" #vaultRowCoachmark>
      <div>Show items from one vault at a time.</div>
      <div class="tw-mt-4">
        <button type="button" bitButton buttonType="primary" (click)="endTour()">Done</button>
      </div>
    </bit-popover>
  `,
})
class DemoFilterCoachmarkTableComponent extends DemoFilterableTableComponent {
  private readonly popoverService = inject(PopoverService);
  private readonly toolbar = viewChild.required(BitTableToolbarComponent);
  private readonly filtersCoachmark = viewChild.required<PopoverComponent>("filtersCoachmark");
  private readonly vaultRowCoachmark = viewChild.required<PopoverComponent>("vaultRowCoachmark");
  private ref?: PopoverRef;

  protected readonly filterDialogOpen = signal(false);

  protected start(): void {
    this.ref?.close();
    this.ref = this.popoverService.open(this.filtersCoachmark(), this.toolbar().filterButton, {
      spotlight: true,
      position: "below-end",
    });
  }

  protected next(): void {
    this.ref?.close();
    this.filterDialogOpen.set(true);
    // Waits for the dialog row to render and finish animating in.
    this.ref = this.popoverService.open(
      this.vaultRowCoachmark(),
      this.toolbar().filterRow("vault"),
      { spotlight: true, position: "above-center" },
    );
  }

  protected endTour(): void {
    this.ref?.close();
    this.filterDialogOpen.set(false);
  }
}

/**
 * A toolbar `[rangeLabel]` for the demos: "1–10 of 39 items", with the empty and single-row cases
 * worded on their own. A real consumer builds this from i18n messages.
 */
const itemRangeLabel = ({ start, end, total }: TableRowRange) => {
  if (total === 0) {
    return "0 items";
  }
  if (total === 1) {
    return "1 item";
  }
  return `${start}–${end} of ${total} items`;
};

@Component({
  selector: "demo-kitchen-sink-table",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
    BitTableToolbarComponent,
    BitTablePaginatorComponent,
    FilterMenuModule,
    SearchModule,
    ButtonModule,
    LayoutComponent,
  ],
  template: `
    <bit-layout>
      <bit-table-v2 [tableDef]="table" [filter]="filter">
        <bit-table-toolbar [rangeLabel]="rangeLabel">
          <bit-search class="tw-flex-1" placeholder="Search" aria-label="Search"></bit-search>
          <button
            bitButton
            buttonType="secondary"
            type="button"
            slot="end"
            startIcon="bwi-download"
          >
            Import
          </button>
          <button bitButton buttonType="primary" type="button" slot="end" startIcon="bwi-plus">
            Add
          </button>

          <bit-filter-menu key="type" placeholderText="Type" unsetLabel="All">
            @for (option of typeOptions; track option.value) {
              <bit-filter-option [value]="option.value">
                {{ option.label }}
              </bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-divider></bit-filter-divider>

          <bit-filter-menu icon="bwi-vault" key="vault" placeholderText="Vault" multiple>
            @for (option of vaultOptions; track option.value) {
              <bit-filter-option [value]="option.value">
                {{ option.label }}
              </bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-menu
            icon="bwi-shared-folder"
            key="collection"
            placeholderText="Shared folders"
            multiple
          >
            @for (org of collectionOrgs; track org.name) {
              <bit-filter-section [label]="org.name" collapsible>
                @for (collection of org.collections; track collection.id) {
                  <bit-filter-option [value]="collection.id" [iconTile]="collectionTile" expanded>
                    {{ collection.name }}
                    @for (child of collection.children ?? []; track child.id) {
                      <bit-filter-option [value]="child.id" [iconTile]="collectionTile" expanded>
                        {{ child.name }}
                        @for (grandchild of child.children ?? []; track grandchild.id) {
                          <bit-filter-option [value]="grandchild.id" [iconTile]="collectionTile">
                            {{ grandchild.name }}
                          </bit-filter-option>
                        }
                      </bit-filter-option>
                    }
                  </bit-filter-option>
                }
              </bit-filter-section>
            }
          </bit-filter-menu>

          <bit-filter-menu icon="bwi-folder" key="folder" placeholderText="My folders" multiple>
            <bit-filter-option [value]="null">No folders</bit-filter-option>
            <bit-filter-option-divider></bit-filter-option-divider>
            @for (folder of folders; track folder.id) {
              <bit-filter-option [value]="folder.id" [iconTile]="folderTile(folder.variant)">
                {{ folder.name }}
              </bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-toggle
            key="favorite"
            label="Favorites"
            icon="bwi-star"
            iconActive="bwi-star-f"
          ></bit-filter-toggle>
        </bit-table-toolbar>

        <bit-column sortable defaultSort="asc">
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column sortable width="150px">
          <bit-header-cell>Type</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.type; let row">{{ typeName(row.type) }}</bit-cell>
        </bit-column>
        <bit-column width="160px">
          <bit-header-cell>Vault</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.vault; let row">{{ vaultName(row.vault) }}</bit-cell>
        </bit-column>

        <bit-table-paginator [pageSize]="5" [pageSizeOptions]="pageSizeOptions">
        </bit-table-paginator>
      </bit-table-v2>
    </bit-layout>
  `,
})
class DemoKitchenSinkTableComponent {
  protected readonly data = signal(VAULT_ROWS);
  protected readonly table = defineTable<VaultRow>(this.data);

  protected readonly pageSizeOptions = [5, 10, 25];

  protected readonly rangeLabel = itemRangeLabel;

  protected readonly filter = (row: VaultRow, f: Partial<VaultFilters>) =>
    (!f.search || row.name.toLowerCase().includes(f.search.toLowerCase())) &&
    (f.type == null || row.type === f.type) &&
    (!f.vault?.length || f.vault.includes(row.vault)) &&
    (!f.collection?.length || f.collection.some((c) => row.collectionIds.includes(c))) &&
    // `null` is a real selection here ("No folders"), so match on it rather than skip it.
    (!f.folder?.length || f.folder.includes(row.folderId)) &&
    (!f.favorite || row.favorite);

  protected readonly typeOptions = VAULT_ITEM_TYPES;

  protected readonly vaultOptions = VAULTS.map((vault) => ({
    value: vault.id,
    label: vault.name,
  }));

  protected readonly collectionOrgs = COLLECTION_ORGS;

  protected readonly folders = FOLDERS;

  protected readonly collectionTile: FilterOptionIconTile = {
    icon: "bwi-shared-folder",
    variant: "brand",
  };

  protected folderTile(variant: IconTileVariant): FilterOptionIconTile {
    return { icon: "bwi-tag", variant };
  }

  protected vaultName(id: string): string {
    return VAULTS.find((v) => v.id === id)?.name ?? id;
  }

  protected readonly typeName = typeLabel;
}

/**
 * Search on its own, with no filter chips. A projected `<bit-search>` registers the
 * `search` key with the table the same way a chip registers its own key, so the
 * model's `filter` just reads `f.search` and the "no matching items" state comes for
 * free when a query excludes everything.
 */
@Component({
  selector: "demo-searchable-table",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
    BitTableToolbarComponent,
    SearchModule,
    ButtonModule,
    LayoutComponent,
  ],
  template: `
    <bit-layout>
      <bit-table-v2 [tableDef]="table" [filter]="filter">
        <bit-table-toolbar>
          <bit-search class="tw-flex-1" placeholder="Search" aria-label="Search"></bit-search>
          <button bitButton buttonType="primary" type="button" slot="end">New</button>
        </bit-table-toolbar>

        <bit-column sortable defaultSort="asc">
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column sortable width="150px">
          <bit-header-cell>Type</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.type; let row">{{ typeName(row.type) }}</bit-cell>
        </bit-column>
        <bit-column width="160px">
          <bit-header-cell>Vault</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.vault; let row">{{ vaultName(row.vault) }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    </bit-layout>
  `,
})
class DemoSearchableTableComponent {
  protected readonly data = signal(VAULT_ROWS);
  protected readonly table = defineTable<VaultRow>(this.data);

  protected readonly filter = (row: VaultRow, f: { search?: string }) =>
    !f.search || row.name.toLowerCase().includes(f.search.toLowerCase());

  protected vaultName(id: string): string {
    return VAULTS.find((v) => v.id === id)?.name ?? id;
  }

  protected readonly typeName = typeLabel;
}

/**
 * Sync filters, sort, and pagination to the URL with **`queryParam`** — set it to a
 * namespace and the table mirrors its state to `?<namespace>.*` params. A shared
 * link restores the view; inactive/default facets leave no param behind. The live
 * URL is shown above the table (with `RouterTestingModule` it updates in memory, not
 * the address bar).
 */
@Component({
  selector: "demo-url-sync-table",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
    BitTableToolbarComponent,
    BitTablePaginatorComponent,
    FilterMenuModule,
    SearchModule,
    LayoutComponent,
  ],
  template: `
    <bit-layout>
      <p class="tw-mb-2 tw-font-mono tw-text-sm tw-text-fg-heading">{{ url() }}</p>
      <bit-table-v2 [tableDef]="table" [filter]="filter" queryParam="items">
        <bit-table-toolbar>
          <bit-search class="tw-flex-1" placeholder="Search" aria-label="Search"></bit-search>

          <bit-filter-menu key="type" placeholderText="Type" unsetLabel="All">
            @for (option of typeOptions(); track option.value) {
              <bit-filter-option [value]="option.value">{{ option.label }}</bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-menu icon="bwi-vault" key="vault" placeholderText="Vault" multiple>
            @for (option of vaultOptions(); track option.value) {
              <bit-filter-option [value]="option.value">{{ option.label }}</bit-filter-option>
            }
          </bit-filter-menu>

          <bit-filter-toggle
            key="favorite"
            label="Favorites"
            icon="bwi-star"
            iconActive="bwi-star-f"
          ></bit-filter-toggle>
        </bit-table-toolbar>

        <bit-column sortable defaultSort="asc">
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column sortable width="150px">
          <bit-header-cell>Type</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.type; let row">{{ typeName(row.type) }}</bit-cell>
        </bit-column>
        <bit-column width="160px">
          <bit-header-cell>Vault</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.vault; let row">{{ vaultName(row.vault) }}</bit-cell>
        </bit-column>

        <bit-table-paginator [pageSize]="5" [pageSizeOptions]="[5, 10, 25]" />
      </bit-table-v2>
    </bit-layout>
  `,
})
class DemoUrlSyncTableComponent {
  private readonly router = inject(Router);
  protected readonly data = signal(VAULT_ROWS);
  protected readonly table = defineTable<VaultRow>(this.data);

  /** The live URL, so the synced params are visible as filters/sort/page change. */
  protected readonly url = toSignal(
    this.router.events.pipe(
      rxFilter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected readonly filter = (row: VaultRow, f: Partial<VaultFilters>) =>
    (!f.search || row.name.toLowerCase().includes(f.search.toLowerCase())) &&
    (f.type == null || row.type === f.type) &&
    (!f.vault?.length || f.vault.includes(row.vault)) &&
    (!f.favorite || row.favorite);

  protected readonly typeOptions = computed(() =>
    VAULT_ITEM_TYPES.filter((option) => this.data().some((r) => r.type === option.value)),
  );

  protected readonly vaultOptions = computed(() =>
    VAULTS.map((vault) => ({ value: vault.id, label: vault.name })),
  );

  protected vaultName(id: string): string {
    return VAULTS.find((v) => v.id === id)?.name ?? id;
  }

  protected readonly typeName = typeLabel;
}

type SeatRow = { id: number; name: string; email: string };

const SEAT_ROWS: SeatRow[] = [
  { id: 1, name: "Alex Chen", email: "alex.chen@example.com" },
  { id: 2, name: "Sam Rivera", email: "sam.rivera@example.com" },
  { id: 3, name: "Jordan Park", email: "jordan.park@example.com" },
  { id: 4, name: "Robin Vale", email: "robin.vale@example.com" },
];

@Component({
  selector: "demo-form-table",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
    FormFieldModule,
    InputModule,
    ButtonModule,
    AsyncActionsModule,
  ],
  template: `
    <form [formGroup]="emails" [bitSubmit]="submit">
      <bit-table-v2 [tableDef]="table" [trackBy]="trackBy">
        <bit-column sortable defaultSort="asc">
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Email</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.email; let row">
            <bit-form-field disableMargin>
              <bit-label class="tw-sr-only">Email for {{ row.name }}</bit-label>
              <input bitInput [formControlName]="row.id" />
            </bit-form-field>
          </bit-cell>
        </bit-column>
      </bit-table-v2>

      <button bitButton bitFormButton buttonType="primary" type="submit" class="tw-mt-4">
        Submit
      </button>
    </form>

    @if (submitted(); as json) {
      <pre class="tw-mt-4 tw-text-xs">{{ json }}</pre>
    }
  `,
})
class DemoFormTableComponent {
  protected readonly emails = new FormRecord<FormControl<string>>(
    Object.fromEntries(
      SEAT_ROWS.map((seat) => [seat.id, new FormControl(seat.email, { nonNullable: true })]),
    ),
  );

  protected readonly table = defineTable<SeatRow>(signal(SEAT_ROWS));

  protected readonly trackBy = (_: number, row: SeatRow) => row.id;

  protected readonly submitted = signal<string | undefined>(undefined);

  protected readonly submit = async () => {
    // `bitSubmit` only disables buttons, so lock the fields here.
    this.emails.disable();
    try {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      this.submitted.set(JSON.stringify(this.emails.getRawValue(), null, 2));
    } finally {
      this.emails.enable();
    }
  };
}

type LongLabelRow = { id: number; name: string; collectionIds: string[]; folderId: string };
type LongLabelFilters = { search?: string; collection?: string[]; folder?: string[] };

const LONG_LABEL_ORG = "Bitwarden Design System and Component Library";

const LONG_LABEL_COLLECTIONS = [
  { id: "onboarding", name: "Onboarding materials for new design system contributors" },
  { id: "tokens", name: "Design tokens, themes, and every palette we publish" },
];

const LONG_LABEL_FOLDERS = [
  { id: "household", name: "Household paperwork, warranties, and appliance manuals" },
  { id: "subscriptions", name: "Streaming subscriptions I keep meaning to cancel" },
];

const LONG_LABEL_ROWS: LongLabelRow[] = [
  {
    id: 1,
    name: "Design system handbook",
    collectionIds: ["onboarding"],
    folderId: "household",
  },
  { id: 2, name: "Palette generator", collectionIds: ["tokens"], folderId: "subscriptions" },
  {
    id: 3,
    name: "Contributor checklist",
    collectionIds: ["onboarding", "tokens"],
    folderId: "household",
  },
];

/**
 * Filter options named after real organizations, collections, and folders — long enough that
 * every surface has to truncate them.
 */
@Component({
  selector: "demo-long-label-filters-table",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
    BitTableToolbarComponent,
    FilterMenuModule,
    SearchModule,
    LayoutComponent,
  ],
  template: `
    <bit-layout>
      <bit-table-v2 [tableDef]="table" [filter]="filter" [filters]="seed()">
        <bit-table-toolbar>
          <bit-search class="tw-flex-1" placeholder="Search" aria-label="Search"></bit-search>

          <bit-filter-menu
            key="collection"
            placeholderText="Shared folders"
            icon="bwi-shared-folder"
            multiple
          >
            <bit-filter-section [label]="orgName" collapsible>
              @for (collection of collections; track collection.id) {
                <bit-filter-option [value]="collection.id">
                  {{ collection.name }}
                </bit-filter-option>
              }
            </bit-filter-section>
          </bit-filter-menu>

          <bit-filter-menu icon="bwi-folder" key="folder" placeholderText="My folders" multiple>
            @for (folder of folders; track folder.id) {
              <bit-filter-option [value]="folder.id">{{ folder.name }}</bit-filter-option>
            }
          </bit-filter-menu>
        </bit-table-toolbar>

        <bit-column sortable defaultSort="asc">
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    </bit-layout>
  `,
})
class DemoLongLabelFiltersTableComponent {
  /** Seeds a selection, so the collapsed toolbar's active-filter chips have something to show. */
  readonly applied = input(false);

  protected readonly data = signal(LONG_LABEL_ROWS);
  protected readonly table = defineTable<LongLabelRow>(this.data);

  protected readonly orgName = LONG_LABEL_ORG;
  protected readonly collections = LONG_LABEL_COLLECTIONS;
  protected readonly folders = LONG_LABEL_FOLDERS;

  // `{}` rather than `undefined` when nothing is applied: the input's declared type isn't
  // nullable, and an empty object seeds no chip.
  protected readonly seed = computed<Partial<LongLabelFilters>>(() =>
    this.applied() ? { collection: LONG_LABEL_COLLECTIONS.map((c) => c.id) } : {},
  );

  protected readonly filter = (row: LongLabelRow, f: Partial<LongLabelFilters>) =>
    (!f.search || row.name.toLowerCase().includes(f.search.toLowerCase())) &&
    (!f.collection?.length || f.collection.some((c) => row.collectionIds.includes(c))) &&
    (!f.folder?.length || f.folder.includes(row.folderId));
}

/**
 * The vault items table's shape: a bounded Name, two bounded middle columns, a fluid Folders
 * column the user can hide, and a fixed-width Options column. Folders carries the row's only
 * `fr` track, so hiding it would leave nothing to absorb the remainder.
 */
@Component({
  selector: "demo-bounded-widths-table",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
    BitTableToolbarComponent,
    SearchModule,
    IconButtonModule,
  ],
  template: `
    <bit-table-v2 [tableDef]="table" stateKey="vaultItems">
      <bit-table-toolbar>
        <bit-search class="tw-flex-1" placeholder="Search"></bit-search>
      </bit-table-toolbar>

      <bit-column sortable defaultSort="asc" width="minmax(240px, 480px)">
        <bit-header-cell>Name</bit-header-cell>
        <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
      </bit-column>
      <bit-column removable label="Vault" sortable width="minmax(176px, 280px)">
        <bit-header-cell>Vault</bit-header-cell>
        <bit-cell *bitCellDef="table.columns.vault; let row">{{ vaultName(row.vault) }}</bit-cell>
      </bit-column>
      <bit-column removable label="Type" sortable width="minmax(176px, 280px)">
        <bit-header-cell>Type</bit-header-cell>
        <bit-cell *bitCellDef="table.columns.type; let row">{{ typeName(row.type) }}</bit-cell>
      </bit-column>
      <bit-column removable label="Folders" sortable width="minmax(140px, 1fr)">
        <bit-header-cell>Folders</bit-header-cell>
        <bit-cell *bitCellDef="table.columns.folderId; let row">{{
          folderName(row.folderId)
        }}</bit-cell>
      </bit-column>
      <bit-column width="160px">
        <bit-header-cell><span class="tw-sr-only">Options</span></bit-header-cell>
        <bit-cell *bitCellDef="table.columns.actions; let row">
          <button
            slot="end"
            type="button"
            bitIconButton="bwi-ellipsis-v"
            size="small"
            label="Options"
          ></button>
        </bit-cell>
      </bit-column>
    </bit-table-v2>
  `,
})
class DemoBoundedWidthsTableComponent {
  protected readonly table = defineTable<VaultRow, "actions">(signal(VAULT_ROWS));

  protected vaultName(id: string): string {
    return VAULTS.find((v) => v.id === id)?.name ?? id;
  }

  protected folderName(id: string | null): string {
    return FOLDERS.find((f) => f.id === id)?.name ?? "—";
  }

  protected readonly typeName = typeLabel;
}

/**
 * A transform pins `position: fixed` children to the frame; 7rem is the preview's vertical padding.
 * The inner element scrolls so the pinned bar stays put. `bit-layout` fills the frame.
 * The docs page scrolls on its own, so stories there get a taller fixed frame.
 */
const tableFrameDecorator = componentWrapperDecorator(
  (story) => /* HTML */ `
    <div class="tw-scale-100 tw-h-[calc(100vh-7rem)] [.docs-story_&]:tw-h-[68rem]">
      <div class="tw-relative tw-h-full tw-overflow-auto [&_bit-layout]:tw-h-full">${story}</div>
    </div>
  `,
);

export default {
  title: "Component Library/Table V2",
  decorators: [
    tableFrameDecorator,
    moduleMetadata({
      imports: [
        BitTableV2Component,
        BitColumnComponent,
        BitCellDefDirective,
        BitHeaderCellComponent,
        BitCellComponent,
        BitHeaderRowComponent,
        BitRowComponent,
        BitRowGroupComponent,
        BitTableToolbarComponent,
        BitTablePaginatorComponent,
        BitCellLoadingDirective,
        SkeletonTextComponent,
        DemoStatusColumnComponent,
        DemoFilterableTableComponent,
        DemoLabeledFilterTableComponent,
        DemoFilterCoachmarkTableComponent,
        DemoKitchenSinkTableComponent,
        DemoLongLabelFiltersTableComponent,
        DemoSearchableTableComponent,
        DemoUrlSyncTableComponent,
        DemoFormTableComponent,
        DemoBoundedWidthsTableComponent,
        BulkActionsBarComponent,
        BulkActionComponent,
        BulkAdditionalActionComponent,
        IconTileComponent,
        ChipActionComponent,
        HoverRevealDirective,
        ButtonModule,
        IconButtonModule,
        LayoutComponent,
        PageComponent,
        TypographyModule,
        SearchModule,
        DialogModule,
        RouterTestingModule,
      ],
    }),
    applicationConfig({
      providers: [
        {
          provide: GlobalStateProvider,
          useClass: StorybookGlobalStateProvider,
        },
        {
          provide: StateProvider,
          useClass: StorybookStateProvider,
        },
        // Provided at the application (root) level so dialogs opened via DialogService —
        // which root their injector at the app injector, not the story module — resolve it.
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              ...mockLayoutI18n,
              selectedLowercase: "selected",
              selectionCleared: "Selection cleared",
              clear: "Clear",
              bulkActionsBar: "Bulk actions",
              bulkActionsBarAnnouncement: "__$1__ item(s) selected. Press __$2__ to focus the bar.",
              additionalActions: "Additional actions",
              search: "Search",
              resetSearch: "Reset search",
              clearSearchTooltip: "Clear by clicking here or pressing Esc.",
              viewItemsIn: (name) => `View items in ${name}`,
              back: "Back",
              backTo: (name) => `Back to ${name}`,
              removeItem: (name) => `Remove ${name}`,
              clearFilters: "Clear all filters",
              clearAllFilters: "Clear all filters",
              showMoreFilters: (count) => `Show ${count} more filters`,
              filtersApplied: (count) => `${count} filters applied`,
              nothingToShow: "Nothing to show",
              noMatchingItems: "No matching items",
              noFiltersMatchTerm: (term) => `No filters match \u201c${term}\u201d`,
              clearSearch: "Clear search",
              customize: "Customize",
              customizeYourView: "Customize your view",
              showColumns: "Show columns",
              resetToDefault: "Reset to default",
              oneFilterResult: "1 result",
              filterResults: (count) => `${count} results`,
              selectAllRows: "Select all rows",
              selectRow: "Select row",
              showingItemRange: (start, end, total) => `Showing ${start} - ${end} of ${total}`,
              rowsPerPage: "Rows per page",
              rowsPerPageOption: (count) => `${count} rows per page`,
              itemCount: (count) => `${count} items`,
              all: "All",
              filter: "Filter",
              filters: "Filters",
              done: "Done",
              clearAll: "Clear all",
              showMore: "Show more",
              showMoreCount: (count) => `Show ${count} more`,
              filtersSelected: (count) => `${count} selected`,
              showFilters: "Show filters",
              hideFilters: "Hide filters",
              showFiltersApplied: (count) => `Show filters (${count} applied)`,
              quickFilters: "Quick filters",
              quickFiltersApplied: (count) => `Quick filters, ${count} applied`,
              clearSelection: () => "Clear selection",
              filterSelectedCount: (count) => `${count} selected`,
              previousPage: "Previous page",
              nextPage: "Next page",
              goToPage: "Go to page",
              ofPageCount: (count) => `of ${count}`,
              selectPlaceholder: "-- Select --",
            }),
        },
      ],
    }),
  ],
} as Meta;

type Story = StoryObj;

const basicData = signal<DemoRow[]>(
  [...Array(5).keys()].map((i) => ({
    id: i,
    name: `name-${i}`,
    other: `other-${i}`,
  })),
);

const sparseData = signal<DemoRow[]>([
  { id: 0, name: "name-0", other: "other-0" },
  { id: 1, name: "", other: "other-1" },
  { id: 2, name: "name-2", other: "" },
  { id: 3, name: "", other: "" },
]);

const basicTable = defineTable<DemoRow>(basicData);
const sparseTable = defineTable<DemoRow>(sparseData);
const emptyTable = defineTable<DemoRow>(signal<DemoRow[]>([]));
const loadingTable = defineTable<DemoRow>(signal<DemoRow[]>([]));

export const Default: Story = {
  render: () => ({
    props: {
      table: basicTable,
      sortFn: (a: DemoRow, b: DemoRow) => a.id - b.id,
    },
    template: `
      <bit-table-v2 [tableDef]="table">
        <bit-column sortable defaultSort="asc">
          <bit-header-cell>Id</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
        </bit-column>
        <bit-column sortable>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column sortable [sortFn]="sortFn">
          <bit-header-cell>Other</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

/**
 * The `presentation` input switches between the bordered column grid (`table`)
 * and a `bit-item`-style card list (`list`). Reuses the {@link Filterable} demo
 * so the filtering chrome carries over unchanged — toggle the control to compare.
 */
export const List: Story = {
  args: { presentation: "list" },
  argTypes: {
    presentation: { control: "inline-radio", options: ["table", "list"] },
  },
  render: (args) => ({
    props: args,
    template: `<demo-filterable-table [presentation]="presentation"></demo-filterable-table>`,
  }),
};

export const CustomCell: Story = {
  render: () => ({
    props: { table: basicTable },
    template: `
      <bit-table-v2 [tableDef]="table">
        <bit-column width="80px">
          <bit-header-cell>Id</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Link</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.other; let row">
            <a href="#">{{ row.other }} →</a>
          </bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

/**
 * `width` on `<bit-column>` sets the column's grid track. Use content-independent
 * values so columns align across every row: a fixed length, `1fr` (the default,
 * an equal share of the remainder), or `minmax(min, max)`. Here Id is a fixed
 * `80px`, Name takes the remaining space, and Other is bounded with
 * `minmax(120px, 200px)`. Avoid `max-content` / `min-content` / `auto` — they size
 * per row and drift out of alignment.
 */
export const ColumnSizing: Story = {
  render: () => ({
    props: { table: basicTable },
    template: `
      <bit-table-v2 [tableDef]="table">
        <bit-column width="80px">
          <bit-header-cell>Id (80px)</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Name (1fr)</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column width="minmax(120px, 200px)">
          <bit-header-cell>Other (minmax)</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

const userTable = defineTable<UsersRow>(
  signal([
    { id: 1, name: "Alex Johnson", email: "alex@example.com", starred: true },
    { id: 2, name: "Sam Rivera", email: "sam.rivera@example.com", starred: false },
    { id: 3, name: "Jordan Park", email: "jordan.park@example.com", starred: true },
  ]),
);

/**
 * Rich cells use the slot vocabulary on `<bit-cell>` directly:
 * `slot=start` for a leading icon/tile, default for the title, `slot=secondary`
 * for a subtitle, `slot=end` for a trailing affordance.
 */
export const RichCells: Story = {
  render: () => ({
    props: { table: userTable },
    template: `
      <bit-table-v2 [tableDef]="table">
        <bit-column sortable defaultSort="asc">
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">
            <bit-icon-tile slot="start" icon="bwi-globe" size="sm" />
            {{ row.name }}
            <span slot="secondary">{{ row.email }}</span>
            @if (row.starred) {
              <i slot="end" class="bwi bwi-star-f tw-text-warning"></i>
            }
          </bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>
            <i class="bwi bwi-envelope tw-me-1"></i> Contact
          </bit-header-cell>
          <bit-cell *bitCellDef="table.columns.email; let row">
            {{ row.email }}
            <span slot="secondary">User #{{ row.id }}</span>
          </bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

export const CellFocusRings: Story = {
  render: () => ({
    props: { table: userTable },
    template: /*html*/ `
      <bit-table-v2 [tableDef]="table" [virtualRowHeight]="48" [height]="5">
        <bit-column>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">
            <button
              type="button"
              bit-chip-action
              size="small"
              [label]="row.name + ' with a name long enough to truncate'"
              class="tw-test-focus-visible"
            ></button>
          </bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Actions</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.email; let row">
            <button
              type="button"
              bitIconButton="bwi-ellipsis-v"
              size="small"
              label="Options"
              class="tw-test-focus-visible"
            ></button>
          </bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

/**
 * Each row is a `bitHoverRevealContainer`, so `bitHoverReveal` actions show on row hover or focus.
 */
export const HoverReveal: Story = {
  render: () => ({
    props: { table: userTable },
    template: /*html*/ `
      <bit-table-v2 [tableDef]="table">
        <bit-column>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column width="72px">
          <bit-header-cell><span class="tw-sr-only">Actions</span></bit-header-cell>
          <bit-cell *bitCellDef="table.columns.email; let row">
            <button
              slot="end"
              type="button"
              bitHoverReveal
              bitIconButton="bwi-pencil-square"
              size="small"
              [label]="'Edit ' + row.name"
            ></button>
          </bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

export const EmptyCells: Story = {
  render: () => ({
    props: { table: sparseTable },
    template: `
      <bit-table-v2 [tableDef]="table">
        <bit-column>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">
            <bit-icon-tile slot="start" icon="bwi-globe" size="sm" />
            {{ row.name }}
          </bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Other</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

/**
 * `[displayedColumns]` sets display order; columns it omits aren't rendered even
 * though they're declared. Here `other` is declared but left out. (Omit
 * `[displayedColumns]` entirely to show every column in declaration order.)
 */
export const ReorderedAndHidden: Story = {
  render: () => ({
    props: { table: basicTable, displayed: ["name", "id"] },
    template: `
      <bit-table-v2 [tableDef]="table" [displayedColumns]="displayed">
        <bit-column>
          <bit-header-cell>Id</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Hidden</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

/** A table that opts two of its three columns into the Customize dialog. */
const customizeColumnsTemplate = `
  <bit-table-v2 [tableDef]="table" stateKey="vaultItems">
    <bit-table-toolbar>
      <bit-search class="tw-flex-1" placeholder="Search"></bit-search>
      <button bitButton buttonType="secondary" type="button" slot="end" startIcon="bwi-download">
        Import
      </button>
      <button bitButton buttonType="primary" type="button" slot="end" startIcon="bwi-plus">
        Add
      </button>
    </bit-table-toolbar>
    <bit-column sortable>
      <bit-header-cell>Name</bit-header-cell>
      <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
    </bit-column>
    <bit-column removable label="Id" sortable>
      <bit-header-cell>Id</bit-header-cell>
      <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
    </bit-column>
    <bit-column removable label="Other" sortable>
      <bit-header-cell>Other</bit-header-cell>
      <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
    </bit-column>
  </bit-table-v2>
`;

/**
 * A table opts into the column picker by setting `stateKey` and marking the columns
 * the user may hide. The **Customize** button then appears beside the search input, and
 * each switch in the dialog applies immediately — the table re-lays out behind the scrim.
 *
 * **Import** and **Add** are the host's own page controls, projected through `slot=end` the
 * way the web vault does it. Customize belongs to the table, so it sits to their left.
 */
export const CustomizeColumns: Story = {
  render: () => ({
    props: { table: basicTable },
    template: customizeColumnsTemplate,
  }),
};

/**
 * Turn the named columns off through the Customize dialog. The switch input is `sr-only` under a
 * `pointer-events-none` wrapper — a real user clicks the card's overlay label, which has no
 * queryable role — so the pointer check is skipped and the input clicked directly.
 */
async function hideColumns(canvasElement: HTMLElement, ...labels: string[]) {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  await user.click(await within(canvasElement).findByRole("button", { name: "Customize" }));
  for (const label of labels) {
    await user.click(await screen.findByRole("switch", { name: label }));
  }
  await user.click(await screen.findByRole("button", { name: "Done" }));
}

/**
 * Every column has a bounded max except **Folders**, which supplies the row's only flexible
 * track. Compare with {@link CustomizeColumnsBoundedWidthsHidden}.
 */
export const CustomizeColumnsBoundedWidths: Story = {
  parameters: {
    chromatic: { disableSnapshot: true },
  },
  render: () => ({ template: `<demo-bounded-widths-table />` }),
};

/**
 * The same table with **Folders** hidden. Nothing declared can grow, so the table frees the first
 * column's max — Name stretches and Options stays flush with the row's right edge, instead of the
 * cells stopping short of the row's background and hover fill.
 */
export const CustomizeColumnsBoundedWidthsHidden: Story = {
  render: () => ({ template: `<demo-bounded-widths-table />` }),
  play: ({ canvasElement }) => hideColumns(canvasElement, "Folders"),
};

/**
 * The floor of the feature: everything hideable turned off, leaving only Name and the
 * non-removable Options column. Name takes the whole remainder.
 */
export const CustomizeColumnsBoundedWidthsAllHidden: Story = {
  render: () => ({ template: `<demo-bounded-widths-table />` }),
  play: ({ canvasElement }) => hideColumns(canvasElement, "Vault", "Type", "Folders"),
};

/** The dialog as it opens, with one switch per hideable column. */
export const CustomizeColumnsDialogOpen: Story = {
  render: () => ({
    props: { table: basicTable },
    template: customizeColumnsTemplate,
  }),
  play: async (context) => {
    const canvas = within(context.canvasElement);
    await userEvent.click(await canvas.findByRole("button", { name: "Customize" }));
  },
};

/**
 * Columns can be composed into reusable wrapper components. The inner
 * `<bit-column>` registers itself with the ancestor `<bit-table-v2>` via DI,
 * so the wrapper is transparent — the table sees the inner column directly.
 */
export const WrappedColumn: Story = {
  render: () => ({
    props: { table: basicTable },
    template: `
      <bit-table-v2 [tableDef]="table">
        <bit-column>
          <bit-header-cell>Id</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
        </bit-column>
        <bit-column sortable>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <demo-status-column [table]="table" />
      </bit-table-v2>
    `,
  }),
};

const largeTable = defineTable<DemoRow>(
  signal([...Array(100).keys()].map((i) => ({ id: i, name: `name-${i}`, other: `other-${i}` }))),
);

export const Scrollable: Story = {
  render: () => ({
    props: {
      table: largeTable,
      sortFn: (a: DemoRow, b: DemoRow) => a.id - b.id,
      trackBy: (_: number, item: DemoRow) => item.id,
    },
    template: `
      <bit-layout>
        <bit-table-v2 [tableDef]="table" [virtualRowHeight]="64" [trackBy]="trackBy" [height]="6">
          <bit-column sortable defaultSort="asc">
            <bit-header-cell>Id</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
          </bit-column>
          <bit-column sortable>
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>
          <bit-column sortable [sortFn]="sortFn">
            <bit-header-cell>Other</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
          </bit-column>
        </bit-table-v2>
      </bit-layout>
    `,
  }),
};

type GroupedRow = { id: number; name: string; type: "login" | "card" | "note" };

const GROUP_TYPES = ["login", "card", "note"] as const;

const groupedTable = defineTable<GroupedRow>(
  signal(
    [...Array(90).keys()].map((i) => ({
      id: i + 1,
      name: `Item ${i + 1}`,
      type: GROUP_TYPES[i % 3],
    })),
  ),
);

/**
 * Grouping composes with virtualization. A single scroll viewport renders the
 * interleaved group headers and rows, positioned by a variable-size scroll strategy
 * (headers and rows have different heights). Groups are a `list`-presentation
 * feature; collapsing one drops its rows from the virtual list and the viewport
 * re-measures. `virtualRowHeight` is the row's full advance — for a single-line
 * `list` row that's the `bit-item`-aligned content height plus the row's bottom margin.
 */
export const GroupedVirtualized: Story = {
  render: () => ({
    props: {
      table: groupedTable,
      trackBy: (_: number, item: GroupedRow) => item.id,
      isLogin: (row: GroupedRow) => row.type === "login",
      isCard: (row: GroupedRow) => row.type === "card",
      isNote: (row: GroupedRow) => row.type === "note",
    },
    template: `
      <bit-layout>
        <bit-table-v2
          [tableDef]="table"
          presentation="list"
          [virtualRowHeight]="48"
          [trackBy]="trackBy"
          [height]="8"
        >
          <bit-column sortable defaultSort="asc">
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>

          <bit-row-group collapsible [match]="isLogin">Logins</bit-row-group>
          <bit-row-group collapsible [match]="isCard">Cards</bit-row-group>
          <bit-row-group collapsible [match]="isNote">Notes</bit-row-group>
        </bit-table-v2>
      </bit-layout>
    `,
  }),
};

/**
 * A group's `collapsed` state is a two-way model. A consumer can seed the initial state with
 * `[collapsed]` — here the "Cards" group starts collapsed — and persist user toggles by listening
 * to `(collapsedChange)`.
 */
export const GroupedInitiallyCollapsed: Story = {
  render: () => ({
    props: {
      table: groupedTable,
      trackBy: (_: number, item: GroupedRow) => item.id,
      isLogin: (row: GroupedRow) => row.type === "login",
      isCard: (row: GroupedRow) => row.type === "card",
      isNote: (row: GroupedRow) => row.type === "note",
    },
    template: `
      <bit-layout>
        <bit-table-v2
          [tableDef]="table"
          presentation="list"
          [virtualRowHeight]="48"
          [trackBy]="trackBy"
          [height]="8"
        >
          <bit-column sortable defaultSort="asc">
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>

          <bit-row-group collapsible [match]="isLogin">Logins</bit-row-group>
          <bit-row-group collapsible [collapsed]="true" [match]="isCard">Cards</bit-row-group>
          <bit-row-group collapsible [match]="isNote">Notes</bit-row-group>
        </bit-table-v2>
      </bit-layout>
    `,
  }),
};

const emptyGroupTable = defineTable<GroupedRow>(
  signal(
    [...Array(6).keys()].map((i) => ({
      id: i + 1,
      name: `Note ${i + 1}`,
      // Notes only, so both the "autofill suggestions" and "cards" groups come up empty.
      type: "note" as const,
    })),
  ),
);

/**
 * `[description]` renders explanatory text under a group's header. Pair it with
 * `[hideOnEmpty]="false"` to keep the group on screen when no rows match, so the text stands
 * in for the missing rows. Empty groups otherwise auto-hide, as "Cards" does here.
 */
export const GroupedDescription: Story = {
  render: () => ({
    props: {
      table: emptyGroupTable,
      isAutofill: (row: GroupedRow) => row.type === "login",
      isCard: (row: GroupedRow) => row.type === "card",
      isNote: (row: GroupedRow) => row.type === "note",
    },
    template: `
      <bit-layout>
        <bit-table-v2
          [tableDef]="table"
          presentation="list"
          [virtualRowHeight]="48"
          [height]="8"
        >
          <bit-column>
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>

          <bit-row-group
            [match]="isAutofill"
            [hideOnEmpty]="false"
            description="Save a login item for this site to autofill"
          >
            Autofill suggestions
          </bit-row-group>
          <bit-row-group [match]="isCard">Cards</bit-row-group>
          <bit-row-group [match]="isNote">Notes</bit-row-group>
        </bit-table-v2>
      </bit-layout>
    `,
  }),
};

type WideRow = {
  id: number;
  name: string;
  email: string;
  department: string;
  role: string;
  location: string;
  status: string;
  updated: string;
};

const wideTable = defineTable<WideRow>(
  signal(
    [...Array(50).keys()].map((i) => ({
      id: i + 1,
      name: `Person ${i + 1}`,
      email: `person${i + 1}@example.com`,
      department: ["Engineering", "Design", "Support", "Sales"][i % 4],
      role: ["Member", "Admin", "Owner"][i % 3],
      location: ["Remote", "New York", "Berlin", "Tokyo"][i % 4],
      status: i % 2 === 0 ? "Active" : "Invited",
      updated: `2026-06-${String((i % 28) + 1).padStart(2, "0")}`,
    })),
  ),
);

/**
 * Fixed-width columns whose combined width exceeds the table, in a width-capped
 * container to force horizontal overflow. The header row and body are synced
 * horizontal scroll containers, so scrolling either keeps the columns aligned while
 * the header stays pinned vertically. The same wiring drives the virtualized body —
 * swap in `[virtualRowHeight]` and it holds.
 */
export const ManyColumns: Story = {
  render: () => ({
    props: { table: wideTable },
    template: `
      <div class="tw-max-w-3xl">
        <bit-table-v2 [tableDef]="table" [virtualRowHeight]="48" [height]="8">
          <bit-column width="64px">
            <bit-header-cell>Id</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
          </bit-column>
          <bit-column width="200px" sortable defaultSort="asc">
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>
          <bit-column width="240px">
            <bit-header-cell>Email</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.email; let row">{{ row.email }}</bit-cell>
          </bit-column>
          <bit-column width="160px" sortable>
            <bit-header-cell>Department</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.department; let row">{{ row.department }}</bit-cell>
          </bit-column>
          <bit-column width="140px">
            <bit-header-cell>Role</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.role; let row">{{ row.role }}</bit-cell>
          </bit-column>
          <bit-column width="160px">
            <bit-header-cell>Location</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.location; let row">{{ row.location }}</bit-cell>
          </bit-column>
          <bit-column width="140px" sortable>
            <bit-header-cell>Status</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.status; let row">{{ row.status }}</bit-cell>
          </bit-column>
          <bit-column width="160px" sortable>
            <bit-header-cell>Updated</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.updated; let row">{{ row.updated }}</bit-cell>
          </bit-column>
        </bit-table-v2>
      </div>
    `,
  }),
};

/**
 * `height="fill"` makes the table grow to its container's height and scroll
 * internally, instead of sizing to content. Dropped into a `bit-page` body — a
 * bounded, full-height region — the table fills the main content area with the
 * header pinned. Compare with `Scrollable`, which caps the body at a row count
 * via `[height]`.
 */
export const FillPage: Story = {
  render: () => ({
    props: {
      table: largeTable,
      trackBy: (_: number, item: DemoRow) => item.id,
    },
    template: `
      <bit-layout>
        <bit-page>
          <h1 bitTypography="h1" class="tw-mb-4">Members</h1>
          <bit-table-v2 [tableDef]="table" [virtualRowHeight]="64" [trackBy]="trackBy" height="fill">
            <bit-column sortable defaultSort="asc">
              <bit-header-cell>Id</bit-header-cell>
              <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
            </bit-column>
            <bit-column sortable>
              <bit-header-cell>Name</bit-header-cell>
              <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
            </bit-column>
            <bit-column>
              <bit-header-cell>Other</bit-header-cell>
              <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
            </bit-column>
          </bit-table-v2>
        </bit-page>
      </bit-layout>
    `,
  }),
};

/**
 * A `fill` table whose viewport grows without the window resizing: hiding the block above it hands
 * its height to the table. Rows must still reach the bottom edge afterwards.
 */
export const FillPageResizedViewport: Story = {
  parameters: { chromatic: { disableSnapshot: true } },
  render: () => ({
    props: {
      table: largeTable,
      trackBy: (_: number, item: DemoRow) => item.id,
      blockShown: signal(true),
    },
    template: `
      <bit-layout>
        <bit-page>
          <div class="tw-mb-4 tw-flex tw-items-center tw-gap-4">
            <h1 bitTypography="h1" class="tw-mb-0">Members</h1>
            <button type="button" bitButton (click)="blockShown.set(!blockShown())">
              {{ blockShown() ? "Hide" : "Show" }} block
            </button>
          </div>
          @if (blockShown()) {
            <div class="tw-mb-4 tw-flex tw-h-96 tw-shrink-0 tw-items-center tw-justify-center tw-rounded-xl tw-bg-bg-secondary">
              Content above the table
            </div>
          }
          <bit-table-v2 [tableDef]="table" [virtualRowHeight]="64" [trackBy]="trackBy" height="fill">
            <bit-column>
              <bit-header-cell>Id</bit-header-cell>
              <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
            </bit-column>
            <bit-column>
              <bit-header-cell>Name</bit-header-cell>
              <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
            </bit-column>
          </bit-table-v2>
        </bit-page>
      </bit-layout>
    `,
  }),
};

/**
 * A crowded `fill` table keeps a minimum height instead of shrinking, and the frame scrolls to
 * reach it. The header keeps its full height; the empty state scrolls beneath it.
 */
export const FillCrowdedEmpty: Story = {
  render: () => ({
    props: { table: emptyTable },
    template: `
      <div class="tw-flex tw-flex-col tw-overflow-auto" style="height: 480px">
        <div class="tw-mb-4 tw-flex tw-h-96 tw-shrink-0 tw-items-center tw-justify-center tw-rounded-xl tw-bg-bg-secondary">
          Content above the table
        </div>
        <bit-table-v2 [tableDef]="table" height="fill">
          <bit-column>
            <bit-header-cell>Id</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
          </bit-column>
          <bit-column>
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>
        </bit-table-v2>
      </div>
    `,
  }),
};

/**
 * Filtering with projected filter chips. A radio chip and a toggle chip register
 * with the table automatically when projected in; the table composes their
 * predicates into the rendered rows and shows a "no matching items" state when
 * they exclude everything. See [Filter menu](?path=/docs/component-library-filter-menu--docs).
 */
export const Filterable: Story = {
  render: () => ({
    template: `<demo-filterable-table></demo-filterable-table>`,
  }),
};

/**
 * Coachmarks pointing into the toolbar: the filter button, then a row inside the filter
 * dialog, spotlit above the dialog.
 */
export const FilterCoachmarkTour: Story = {
  render: () => ({
    template: `<demo-filter-coachmark-table></demo-filter-coachmark-table>`,
  }),
  parameters: {
    // Popover positioning is flaky in snapshots, see CL-822
    chromatic: { disableSnapshot: true },
  },
};

/** The open filter surface — the chip's popover, or the responsive dialog. */
async function filterSurface() {
  const surfaces = await screen.findAllByRole("dialog");
  return within(surfaces[surfaces.length - 1]);
}

/**
 * Opens the Shared folders filter, whichever surface the toolbar is showing: the chip's popover
 * when wide, or the collapsed trigger's dialog drilled into Shared folders when narrow. Lets one
 * story snapshot both surfaces across viewports.
 *
 * The names here track the kitchen sink's `placeholderText`, so renaming that chip breaks these
 * queries — anchored so the sibling "My folders" chip can't match instead.
 */
async function openSharedFoldersFilter(canvasElement: HTMLElement): Promise<void> {
  // A wide toolbar shows the chip; a narrow one collapses the row to one icon trigger. The hidden
  // chips inherit `visibility: hidden`, so they are out of the accessibility tree and never match here.
  const trigger = await within(canvasElement).findByRole("button", {
    name: /^(Shared folders|Filters)$/,
  });
  await userEvent.click(trigger);

  if (trigger.getAttribute("aria-label") !== "Filters") {
    return;
  }
  await userEvent.click(
    await (await filterSurface()).findByRole("button", { name: /^Shared folders/ }),
  );
}

/** Searches the open filter surface for a term nothing matches. */
async function searchForNothing(): Promise<void> {
  // By label, not role: `bit-search` renders `type="text"` on Safari, which changes the role.
  await userEvent.type(await (await filterSurface()).findByLabelText("Search"), "zzz");
}

/**
 * The toolbar at full stretch: search, every kind of filter chip, three `slot=end`
 * action buttons, a range label, and a paginator. Useful for checking the responsive behaviour —
 * on a narrow toolbar the chip row collapses into the filter dialog and the action buttons
 * take a full-width row of their own, split evenly.
 */
export const KitchenSink: Story = {
  render: () => ({
    template: `<demo-kitchen-sink-table></demo-kitchen-sink-table>`,
  }),
};

/**
 * The Shared folders filter open, nested three levels deep with an icon tile on every row.
 * Snapshotted at two widths: the chip's popover on a wide toolbar, and the responsive dialog's
 * drill-in on a narrow one.
 */
export const KitchenSinkFilterOpen: Story = {
  render: () => ({
    template: `<demo-kitchen-sink-table></demo-kitchen-sink-table>`,
  }),
  play: async ({ canvasElement }) => {
    await openSharedFoldersFilter(canvasElement);
  },
  parameters: {
    chromatic: { viewports: [390, 1280] },
  },
};

/**
 * The same filter searched for a term nothing matches, so the no-results state renders on both
 * surfaces.
 */
export const KitchenSinkFilterEmpty: Story = {
  render: () => ({
    template: `<demo-kitchen-sink-table></demo-kitchen-sink-table>`,
  }),
  play: async ({ canvasElement }) => {
    await openSharedFoldersFilter(canvasElement);
    await searchForNothing();
  },
  parameters: {
    chromatic: { viewports: [390, 1280] },
  },
};

/**
 * Long option names, with a selection already applied. Nothing here can show a name in full,
 * so each surface truncates and carries a tooltip with the whole thing: the chip triggers, and
 * on a narrow toolbar the dismissible chips on its collapsed row. A multi-select puts one
 * chip on that row per selected option — named for the option alone, led by the filter's icon —
 * so each can be dropped without clearing the rest. Snapshotted at both widths.
 */
export const FilterLongLabelsApplied: Story = {
  render: () => ({
    template: `<demo-long-label-filters-table [applied]="true"></demo-long-label-filters-table>`,
  }),
  parameters: {
    chromatic: { viewports: [390, 1280] },
  },
};

/**
 * The same filters opened: the popover's rows on a wide toolbar, the dialog's row list on a
 * narrow one — where a row shows its label, then as many selected names as fit and a `+N` for
 * the rest.
 * Hovering a row reads out the full text either way.
 */
export const FilterLongLabelsOpen: Story = {
  render: () => ({
    template: `<demo-long-label-filters-table [applied]="true"></demo-long-label-filters-table>`,
  }),
  play: async ({ canvasElement }) => {
    await openSharedFoldersFilter(canvasElement);
  },
  parameters: {
    chromatic: { viewports: [390, 1280] },
  },
};

/**
 * Search with no filter chips — the toolbar holds only `<bit-search>` and an action
 * button. Searching is just another filter key, so nothing else has to be wired up.
 */
export const Searchable: Story = {
  render: () => ({
    template: `<demo-searchable-table></demo-searchable-table>`,
  }),
};

/**
 * Binding `queryParam` syncs filters, sort, and pagination to the URL under that
 * namespace, so a filtered/sorted view is shareable and survives a reload. The
 * live URL is shown above the table.
 */
export const UrlSync: Story = {
  render: () => ({
    template: `<demo-url-sync-table></demo-url-sync-table>`,
  }),
};

/**
 * Configuring `selection` on the model prepends an internal checkbox column and
 * lets `<bit-bulk-actions-bar>` (projected inside the table) read `selectedCount`
 * implicitly via DI; the bar's clear button also clears the selection. No
 * `[selectedCount]` or `(clear)` wiring needed.
 */
export const WithBulkActions: Story = {
  render: () => {
    const table = defineTable<DemoRow>(basicData);
    const noop = () => {
      /* story noop */
    };
    return {
      props: {
        table,
        selection: { multiple: true },
        move: noop,
        archive: noop,
        del: noop,
        exp: noop,
      },
      template: `
        <bit-table-v2 [tableDef]="table" [selection]="selection">
          <bit-bulk-actions-bar>
            <bit-bulk-action [action]="move" icon="bwi-folder" label="Move" />
            <bit-bulk-action [action]="archive" icon="bwi-archive" label="Archive" />
            <bit-bulk-action [action]="del" icon="bwi-trash" label="Delete" />
            <bit-bulk-additional-action [action]="exp" icon="bwi-upload" label="Export" />
          </bit-bulk-actions-bar>

          <bit-column>
            <bit-header-cell>Id</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
          </bit-column>
          <bit-column>
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>
          <bit-column>
            <bit-header-cell>Other</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
          </bit-column>
        </bit-table-v2>
      `,
    };
  },
  play: async ({ canvas }) => {
    // Check the header "select all" box so the bulk actions bar is shown.
    const selectAll = await canvas.findByRole("checkbox", { name: "Select all rows" });
    await userEvent.click(selectAll);
  },
};

/**
 * `selection: { multiple: true }` prepends an internal checkbox column. The
 * header checkbox selects all currently-filtered rows; row checkboxes toggle
 * individually.
 */
export const Selectable: Story = {
  render: () => {
    const table = defineTable<DemoRow>(basicData);
    return {
      props: { table, selection: { multiple: true } },
      template: `
        <bit-table-v2 [tableDef]="table" [selection]="selection">
          <bit-column>
            <bit-header-cell>Id</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
          </bit-column>
          <bit-column>
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>
          <bit-column>
            <bit-header-cell>Other</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
          </bit-column>
        </bit-table-v2>
      `,
    };
  },
};

/**
 * A `canSelect` predicate makes only some rows selectable. Non-selectable rows
 * render no checkbox, and select-all / indeterminate scope to selectable rows
 * only. Here only even-`id` rows are selectable.
 */
export const SelectableSubset: Story = {
  render: () => {
    const table = defineTable<DemoRow>(basicData);
    return {
      props: {
        table,
        selection: { multiple: true, canSelect: (row: DemoRow) => row.id % 2 === 0 },
      },
      template: `
        <bit-table-v2 [tableDef]="table" [selection]="selection">
          <bit-column>
            <bit-header-cell>Id</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
          </bit-column>
          <bit-column>
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>
          <bit-column>
            <bit-header-cell>Other</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
          </bit-column>
        </bit-table-v2>
      `,
    };
  },
};

/** `max` bounds the selection — capped to 3 of 5 rows here. See the docs page. */
export const SelectableCapped: Story = {
  render: () => {
    const table = defineTable<DemoRow>(basicData);
    return {
      props: { table, selection: { multiple: true, max: 3 } },
      template: `
        <bit-table-v2 [tableDef]="table" [selection]="selection">
          <bit-column>
            <bit-header-cell>Id</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
          </bit-column>
          <bit-column>
            <bit-header-cell>Name</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
          </bit-column>
          <bit-column>
            <bit-header-cell>Other</bit-header-cell>
            <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
          </bit-column>
        </bit-table-v2>
      `,
    };
  },
};

/**
 * When no rows render (in column-def mode) — empty data, or a filter that
 * excluded everything — the table shows a default `<bit-status-lockup>`. Project
 * `slot="empty"` to override it with your own empty state.
 */
export const Empty: Story = {
  render: () => ({
    props: { table: emptyTable },
    template: `
      <bit-table-v2 [tableDef]="table">
        <bit-column>
          <bit-header-cell>Id</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

/**
 * When `loading` is true, the table shows skeleton rows (count via `[loadingRows]`)
 * in place of data. Each column renders its `bitCellLoading` template if it has
 * one — here the Id column does — otherwise a default skeleton.
 */
export const Loading: Story = {
  render: () => ({
    props: { table: loadingTable },
    template: `
      <bit-table-v2 [tableDef]="table" [loading]="true" [loadingRows]="4">
        <bit-column width="80px">
          <bit-header-cell>Id</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
          <bit-cell *bitCellLoading><bit-skeleton-text class="tw-w-8"></bit-skeleton-text></bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Other</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
        </bit-column>
      </bit-table-v2>
    `,
  }),
};

const paginatedTable = defineTable<DemoRow>(
  signal([...Array(23).keys()].map((i) => ({ id: i, name: `name-${i}`, other: `other-${i}` }))),
);

/**
 * Project a `<bit-table-paginator>` and the table slices its filtered (and sorted)
 * rows to the page. The paginator owns the page state (`[(pageIndex)]`,
 * `[pageSize]`) and reads the total row count back from the table; the footer
 * shows a page-size select, prev/next, and a page input. See {@link RangeLabel} to show
 * which rows are on screen.
 */
export const Pagination: Story = {
  render: () => ({
    props: {
      table: paginatedTable,
      sortFn: (a: DemoRow, b: DemoRow) => a.id - b.id,
      pageSizeOptions: [5, 10, 25],
    },
    template: `
      <bit-table-v2 [tableDef]="table">
        <bit-column sortable defaultSort="asc" [sortFn]="sortFn">
          <bit-header-cell>Id</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
        </bit-column>
        <bit-column sortable>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Other</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
        </bit-column>
        <bit-table-paginator [pageSize]="10" [pageSizeOptions]="pageSizeOptions"></bit-table-paginator>
      </bit-table-v2>
    `,
  }),
  play: async ({ canvasElement }) => {
    const pageSize = await within(canvasElement).findByRole("combobox", { name: "Rows per page" });
    await expect(pageSize).toHaveAttribute("readonly");
  },
};

/**
 * With a paginator, select-all takes only the current page. Selections on other pages are kept, so
 * the bar's count is the total across pages.
 */
export const PaginatedSelection: Story = {
  render: () => ({
    props: {
      table: paginatedTable,
      selection: { multiple: true },
      noop: () => {
        /* story noop */
      },
    },
    template: `
      <bit-table-v2 [tableDef]="table" [selection]="selection">
        <bit-bulk-actions-bar>
          <bit-bulk-action [action]="noop" icon="bwi-folder" label="Move" />
          <bit-bulk-action [action]="noop" icon="bwi-trash" label="Delete" />
        </bit-bulk-actions-bar>
        <bit-column>
          <bit-header-cell>Id</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-table-paginator [pageSize]="5" [pageSizeOptions]="[5, 10, 25]"></bit-table-paginator>
      </bit-table-v2>
    `,
  }),
  play: async ({ canvas }) => {
    const selectAll = await canvas.findByRole("checkbox", { name: "Select all rows" });
    await userEvent.click(selectAll);
  },
};

const rangeLabelTable = defineTable<DemoRow>(
  signal([...Array(39).keys()].map((i) => ({ id: i, name: `name-${i}`, other: `other-${i}` }))),
);

/**
 * Pass a `[rangeLabel]` function to the `<bit-table-toolbar>` to show which rows are on screen at
 * the end of its filter row, in place of the default "N items" count. It gets the current page's
 * `start`, `end`, and `total` and returns the whole label, so the consumer owns the noun, its
 * plural forms, and the empty case. The `start–end` run is emphasized.
 *
 * Page through to watch the range move; search `name-1` for a shorter list, `name-38` for a single
 * row, or anything unmatched for the empty case.
 */
export const RangeLabel: Story = {
  render: () => ({
    props: {
      table: rangeLabelTable,
      sortFn: (a: DemoRow, b: DemoRow) => a.id - b.id,
      filter: (row: DemoRow, f: { search?: string }) =>
        row.name.toLowerCase().includes((f.search ?? "").trim().toLowerCase()),
      rangeLabel: itemRangeLabel,
    },
    template: `
      <bit-table-v2 [tableDef]="table" [filter]="filter">
        <bit-table-toolbar [rangeLabel]="rangeLabel">
          <bit-search placeholder="Search" aria-label="Search"></bit-search>
        </bit-table-toolbar>
        <bit-column sortable defaultSort="asc" [sortFn]="sortFn">
          <bit-header-cell>Id</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.id; let row">{{ row.id }}</bit-cell>
        </bit-column>
        <bit-column sortable>
          <bit-header-cell>Name</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.name; let row">{{ row.name }}</bit-cell>
        </bit-column>
        <bit-column>
          <bit-header-cell>Other</bit-header-cell>
          <bit-cell *bitCellDef="table.columns.other; let row">{{ row.other }}</bit-cell>
        </bit-column>
        <bit-table-paginator [pageSize]="5" [pageSizeOptions]="[5, 10, 25]"></bit-table-paginator>
      </bit-table-v2>
    `,
  }),
};

/**
 * A table used as a form. Controls live in a `FormRecord` keyed by row id rather than
 * a `FormArray` indexed by position, so sorting can't repoint a cell at the wrong
 * control.
 */
export const FormRecordRows: Story = {
  render: () => ({
    template: `<demo-form-table></demo-form-table>`,
  }),
};

/**
 * Manual mode — for simple presentational tables. Project `<bit-header-row>` /
 * `<bit-row>` directly inside the table; the table provides only the chrome and
 * the cell/row styling. No model, no column registry, no built-in
 * sort / select / virtualization. Use column-def mode if you need any of those.
 */
export const Manual: Story = {
  render: () => ({
    template: `
      <bit-table-v2>
        <bit-header-row>
          <bit-header-cell>Product</bit-header-cell>
          <bit-header-cell>Owner</bit-header-cell>
        </bit-header-row>
        <bit-row>
          <bit-cell>Password Manager</bit-cell>
          <bit-cell>Everyone</bit-cell>
        </bit-row>
        <bit-row>
          <bit-cell>Secrets Manager</bit-cell>
          <bit-cell>Developers</bit-cell>
        </bit-row>
      </bit-table-v2>
    `,
  }),
};

/**
 * The labeled filter row at the default popup width, open: the filter toggle sits beside the
 * search, and the four dropdown buttons share one row.
 */
export const LabeledFilterRow: Story = {
  render: () => ({
    template: `<demo-labeled-filter-table [width]="480"></demo-labeled-filter-table>`,
  }),
};

/** At the narrow popup width the four buttons wrap to two rows of two. */
export const LabeledFilterRowNarrow: Story = {
  render: () => ({
    template: `<demo-labeled-filter-table [width]="380"></demo-labeled-filter-table>`,
  }),
};

const LABELED_APPLIED = {
  type: "login" as VaultItemType,
  vault: ["acme", "umbrella"],
  collection: ["acme-engineering", "globex-finance-data"],
  folder: ["banking", "work-2025"],
};

/**
 * Filters applied with the row open: the dropdown buttons, the toggle's
 * berry, and one removable chip per selection ending with Clear all.
 */
export const LabeledFilterRowApplied: Story = {
  render: () => ({
    props: { applied: LABELED_APPLIED },
    template: `<demo-labeled-filter-table [width]="480" [applied]="applied"></demo-labeled-filter-table>`,
  }),
};

export const LabeledFilterRowAppliedNarrow: Story = {
  render: () => ({
    props: { applied: LABELED_APPLIED },
    template: `<demo-labeled-filter-table [width]="380" [applied]="applied"></demo-labeled-filter-table>`,
  }),
};

const POPUP_EDGE_INSET = 8;

/**
 * Opens the filter `key` and asserts its menu opens directly below that filter's button, 4px
 * clear of it, and stays 8px inside the left and right edges of the story's viewport.
 */
async function expectMenuBelowTrigger(canvasElement: HTMLElement, key: string) {
  const trigger = canvasElement.querySelector<HTMLElement>(
    `bit-filter-menu[key="${key}"] [data-testid="filter-menu-trigger"]`,
  )!;
  await userEvent.click(trigger);
  const panel = await waitFor(async () => {
    const el = document.querySelector<HTMLElement>(".bit-menu-panel");
    await expect(el).not.toBeNull();
    return el!;
  });
  await waitFor(async () => {
    const button = trigger.getBoundingClientRect();
    const menu = panel.getBoundingClientRect();
    await expect(Math.abs(menu.top - (button.bottom + 4))).toBeLessThan(1);
    await expect(menu.left).toBeGreaterThanOrEqual(POPUP_EDGE_INSET - 1);
    await expect(menu.right).toBeLessThanOrEqual(
      document.documentElement.clientWidth - POPUP_EDGE_INSET + 1,
    );
  });
}

/**
 * The menu of a button on the first row opens directly under that button with the applied chips
 * showing, not under the whole filter block.
 */
export const LabeledFilterRowMenuPlacement: Story = {
  render: () => ({
    props: { applied: LABELED_APPLIED },
    template: `<demo-labeled-filter-table [width]="480" [applied]="applied"></demo-labeled-filter-table>`,
  }),
  play: async ({ canvasElement }) => {
    await expectMenuBelowTrigger(canvasElement, "type");
  },
};

/**
 * The menu of a button on the wrapped second row opens under that button, not under the row
 * block, and is never clipped by the left edge.
 */
export const LabeledFilterRowMenuPlacementSecondRow: Story = {
  render: () => ({
    props: { applied: LABELED_APPLIED },
    template: `<demo-labeled-filter-table [width]="380" [applied]="applied"></demo-labeled-filter-table>`,
  }),
  play: async ({ canvasElement }) => {
    await expectMenuBelowTrigger(canvasElement, "folder");
  },
};

/** Collapsed with nothing applied: a plain toggle and no chips. */
export const LabeledFilterRowCollapsed: Story = {
  render: () => ({
    template: `<demo-labeled-filter-table [width]="480" collapsed></demo-labeled-filter-table>`,
  }),
};

/** Collapsed with filters applied: the toggle carries a berry. */
export const LabeledFilterRowCollapsedApplied: Story = {
  render: () => ({
    props: { applied: LABELED_APPLIED },
    template: `<demo-labeled-filter-table [width]="480" collapsed [applied]="applied"></demo-labeled-filter-table>`,
  }),
};

/**
 * Five organizations (one suspended), 60 nested shared folders grouped per organization and 45
 * nested folders. Open the Shared folder or Folder dropdown to see the popover scroll inside its
 * height cap; typing in its search expands the ancestors of each match.
 */
export const LabeledFilterRowLargeData: Story = {
  render: () => ({
    template: `<demo-labeled-filter-table [width]="480"></demo-labeled-filter-table>`,
  }),
  play: async ({ canvasElement }) => {
    const trigger = canvasElement.querySelector<HTMLElement>(
      'bit-filter-menu[key="collection"] [data-testid="filter-menu-trigger"]',
    );
    await userEvent.click(trigger!);
  },
};
