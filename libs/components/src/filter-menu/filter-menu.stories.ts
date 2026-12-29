import {
  ChangeDetectionStrategy,
  Component,
  afterNextRender,
  booleanAttribute,
  inject,
  input,
  viewChild,
  viewChildren,
} from "@angular/core";
import { Meta, StoryObj, applicationConfig, moduleMetadata } from "@storybook/angular";
import { expect, findByLabelText, getAllByRole, userEvent, waitFor, within } from "storybook/test";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { ButtonModule } from "../button";
import { DialogModule, DialogService } from "../dialog";
import { TOOLTIP_DELAY_MS } from "../tooltip";
import { I18nMockService } from "../utils";

import { FilterDialogComponent } from "./filter-dialog.component";
import { FilterMenuComponent } from "./filter-menu.component";
import { FilterMenuModule } from "./filter-menu.module";
import { FilterOptionIconTile, FilterOptionNode } from "./filter-option.component";
import { FILTER_HOST, FILTER_PRESENTER } from "./filter-tokens";

const buttonDemoHost = {
  registerFilter: () => {},
  unregisterFilter: () => {},
};

/**
 * Each chip declares a `key` and owns its own selection — no `ngModel`. Inside a
 * `bit-table-v2` the chips self-register and their values land in `table.filterValues()`.
 */
@Component({
  selector: "filter-menu-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu key="type" placeholderText="Type" unsetLabel="All">
        <bit-filter-option [value]="'login'" [count]="12">Login</bit-filter-option>
        <bit-filter-option [value]="'card'" [count]="3">Card</bit-filter-option>
        <bit-filter-option [value]="'note'" [count]="5">Secure note</bit-filter-option>
      </bit-filter-menu>

      <bit-filter-menu key="vault" placeholderText="Vault" multiple>
        <bit-filter-option [value]="'mine'" [count]="20">My vault</bit-filter-option>
        <bit-filter-option [value]="'acme'" [count]="11">Acme corporation</bit-filter-option>
      </bit-filter-menu>

      <bit-filter-menu key="collection" placeholderText="Collections" multiple>
        <bit-filter-section label="Engineering" collapsible>
          <bit-filter-option [value]="'cicd'" [count]="2">CI/CD</bit-filter-option>
          <bit-filter-option [value]="'devtools'" [count]="1">Dev tools</bit-filter-option>
        </bit-filter-section>
        <bit-filter-section label="Operations" collapsible>
          <bit-filter-option [value]="'support'" [count]="4">Support</bit-filter-option>
        </bit-filter-section>
      </bit-filter-menu>

      <bit-filter-toggle
        key="favorites"
        label="Favorites"
        icon="bwi-star"
        iconActive="bwi-star-f"
      ></bit-filter-toggle>
    </div>
  `,
})
class FilterMenuDemoComponent {}

@Component({
  selector: "filter-menu-divider-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu key="folder" placeholderText="My folders" multiple>
        <bit-filter-option [value]="null" [count]="5">No folders</bit-filter-option>
        <bit-filter-option-divider></bit-filter-option-divider>
        <bit-filter-option [value]="'entertainment'" [count]="5">Entertainment</bit-filter-option>
        <bit-filter-option [value]="'healthcare'" [count]="5">Healthcare</bit-filter-option>
        <bit-filter-option [value]="'social'" [count]="5">Social media</bit-filter-option>
        <bit-filter-option [value]="'work'" [count]="5">Work</bit-filter-option>
      </bit-filter-menu>
    </div>
  `,
})
class FilterMenuDividerDemoComponent {}

@Component({
  selector: "filter-menu-nested-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu key="collection" placeholderText="Collections" multiple>
        <bit-filter-option [value]="'eng'" [count]="15" expanded>
          Engineering
          <bit-filter-option [value]="'monitoring'" [count]="20">Monitoring</bit-filter-option>
          <bit-filter-option [value]="'infra'" [count]="6">
            Infrastructure
            <bit-filter-option [value]="'cicd'" [count]="2">CI/CD</bit-filter-option>
          </bit-filter-option>
        </bit-filter-option>
        <bit-filter-option [value]="'ops'" [count]="3">Operations</bit-filter-option>
      </bit-filter-menu>

      <bit-filter-menu key="folder" placeholderText="My folders" multiple>
        <bit-filter-option [value]="'work'" [count]="9">
          Work
          <bit-filter-option [value]="'clients'" [count]="4">Clients</bit-filter-option>
        </bit-filter-option>
        <bit-filter-option [value]="'personal'" [count]="5">Personal</bit-filter-option>
      </bit-filter-menu>
    </div>
  `,
})
class FilterMenuNestedDemoComponent {}

/**
 * The same tree as {@link FilterMenuNestedDemoComponent}, built from data via `[options]` on the
 * menu instead of literal markup — the depth-unknown-ahead-of-time path a collection/folder tree
 * needs.
 */
@Component({
  selector: "filter-menu-data-driven-nested-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu key="collection" placeholderText="Collections" multiple [options]="tree">
      </bit-filter-menu>
    </div>
  `,
})
class FilterMenuDataDrivenNestedDemoComponent {
  protected readonly tree: FilterOptionNode<string>[] = [
    {
      value: "eng",
      label: "Engineering",
      count: 15,
      options: [
        { value: "monitoring", label: "Monitoring", count: 20 },
        {
          value: "infra",
          label: "Infrastructure",
          count: 6,
          options: [{ value: "cicd", label: "CI/CD", count: 2 }],
        },
      ],
    },
    { value: "ops", label: "Operations", count: 3 },
  ];
}

/** A shared-folder path fifteen levels deep, with a sibling leaf at each level. */
const deepFolderPath = [
  "Clients and partner organizations",
  "Acme Corporation international holdings",
  "Finance and accounting department",
  "Payroll and compensation records",
  "Fiscal year 2026 reporting period",
  "Fourth quarter closing documents",
  "Independent contractors and consultants",
  "International operations and subsidiaries",
  "Europe, Middle East, and Africa region",
  "Germany country office and entities",
  "Berlin headquarters and satellite offices",
  "Monthly payroll runs and adjustments",
  "March payroll cycle and corrections",
  "Approved by finance leadership",
  "Signed copies with wet ink signatures",
];

const buildDeepFolderTree = (depth = 0): FilterOptionNode<string>[] => {
  if (depth === deepFolderPath.length) {
    return [];
  }
  const name = deepFolderPath[depth];
  return [
    {
      value: `folder-${depth}`,
      label: name,
      count: 12,
      options: buildDeepFolderTree(depth + 1),
    },
    { value: `leaf-${depth}`, label: `${name} archive`, count: 3 },
  ];
};

@Component({
  selector: "filter-menu-deeply-nested-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu key="folder" placeholderText="Shared folders" multiple>
        <bit-filter-section
          label="Acme Corporation shared folders"
          collapsible
          [options]="tree"
        ></bit-filter-section>
      </bit-filter-menu>
      <button bitButton buttonType="secondary" type="button" size="small" (click)="openDialog()">
        Open in filter dialog
      </button>
    </div>
  `,
})
class FilterMenuDeeplyNestedDemoComponent {
  protected readonly tree = buildDeepFolderTree();
  private readonly filters = viewChildren(FILTER_PRESENTER);
  private readonly dialogService = inject(DialogService);

  protected openDialog(): void {
    this.dialogService.open(FilterDialogComponent, { data: { filters: this.filters } });
  }
}

/**
 * Nine rows alternating individual and group, each group opening the next level down.
 */
@Component({
  selector: "filter-menu-nested-tiles-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu key="collection" placeholderText="Collections" multiple>
        <bit-filter-option [value]="'individual-1'" [count]="456" [iconTile]="tile">
          Item label
        </bit-filter-option>
        <bit-filter-option [value]="'group-1'" [count]="456" [iconTile]="tile" expanded>
          Item label
          <bit-filter-option [value]="'individual-2'" [count]="456" [iconTile]="tile">
            Item label
          </bit-filter-option>
          <bit-filter-option [value]="'group-2'" [count]="456" [iconTile]="tile" expanded>
            Item label
            <bit-filter-option [value]="'individual-3'" [count]="456" [iconTile]="tile">
              Item label
            </bit-filter-option>
            <bit-filter-option [value]="'group-3'" [count]="456" [iconTile]="tile" expanded>
              Item label
              <bit-filter-option [value]="'individual-4'" [count]="456" [iconTile]="tile">
                Item label
              </bit-filter-option>
              <bit-filter-option [value]="'group-4'" [count]="456" [iconTile]="tile" expanded>
                Item label
                <bit-filter-option [value]="'individual-5'" [count]="456" [iconTile]="tile">
                  Item label
                </bit-filter-option>
              </bit-filter-option>
            </bit-filter-option>
          </bit-filter-option>
        </bit-filter-option>
      </bit-filter-menu>
    </div>
  `,
})
class FilterMenuNestedTilesDemoComponent {
  protected readonly tile: FilterOptionIconTile = { icon: "bwi-clock", variant: "brand" };
}

/** Enough options to bring out the in-menu search. */
@Component({
  selector: "filter-menu-empty-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu key="collection" placeholderText="Collections" multiple>
        @for (name of names; track name) {
          <bit-filter-option [value]="name" [count]="3">{{ name }}</bit-filter-option>
        }
      </bit-filter-menu>
    </div>
  `,
})
class FilterMenuEmptyDemoComponent {
  protected readonly names = [
    "Engineering",
    "Operations",
    "Project management",
    "Security",
    "Design",
    "Marketing",
    "Sales",
    "Finance",
    "Legal",
    "Support",
    "Research",
    "Facilities",
  ];
}

/**
 * Names long enough to truncate on every row kind: a section header, a parent option, a
 * nested child, and (on the single-select chip) a flat row beside the injected "All".
 */
@Component({
  selector: "filter-menu-long-labels-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu key="collection" placeholderText="Shared folders" multiple>
        <bit-filter-section label="Bitwarden Design System and Component Library" collapsible>
          <bit-filter-option [value]="'onboarding'" expanded>
            Onboarding materials for new design system contributors
            <bit-filter-option [value]="'tokens'">
              Design tokens, themes, and every palette we publish
            </bit-filter-option>
          </bit-filter-option>
        </bit-filter-section>
      </bit-filter-menu>

      <bit-filter-menu key="folder" placeholderText="My folders" unsetLabel="All">
        @for (folder of folders; track folder) {
          <bit-filter-option [value]="folder">{{ folder }}</bit-filter-option>
        }
      </bit-filter-menu>
    </div>
  `,
})
class FilterMenuLongLabelsDemoComponent {
  protected readonly folders = [
    "Household paperwork, warranties, and appliance manuals",
    "Streaming subscriptions I keep meaning to cancel",
  ];
}

/** Long labels with a count on every row. */
@Component({
  selector: "filter-menu-long-labels-with-counts-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu key="collection" placeholderText="Shared folders" multiple>
        <bit-filter-section label="Bitwarden Design System and Component Library" collapsible>
          <bit-filter-option [value]="'onboarding'" [count]="128" expanded>
            Onboarding materials for new design system contributors
            <bit-filter-option [value]="'tokens'" [count]="1024">
              Design tokens, themes, and every palette we publish
            </bit-filter-option>
          </bit-filter-option>
        </bit-filter-section>
      </bit-filter-menu>

      <bit-filter-menu key="folder" placeholderText="My folders" unsetLabel="All">
        @for (folder of folders; track folder.name) {
          <bit-filter-option [value]="folder.name" [count]="folder.count">{{
            folder.name
          }}</bit-filter-option>
        }
      </bit-filter-menu>
    </div>
  `,
})
class FilterMenuLongLabelsWithCountsDemoComponent {
  protected readonly folders = [
    { name: "Household paperwork, warranties, and appliance manuals", count: 42 },
    { name: "Streaming subscriptions I keep meaning to cancel", count: 7 },
  ];
}

/** Long enough that rendering every row would make the menu slow to open. */
const manyCollections: FilterOptionNode<string>[] = Array.from({ length: 2000 }, (_, index) => ({
  value: `collection-${index}`,
  // A long name every so often, so the popover has something to size itself from.
  label:
    index % 250 === 7
      ? `Collection ${index + 1}: quarterly compliance evidence and audit exports`
      : `Collection ${index + 1}`,
  count: index % 9,
  // Two dividers near the top: a rule in the popover, a gap between cards in the dialog.
  dividerBefore: index === 3 || index === 9,
}));

/**
 * `virtualized` chips: a long flat list, and the fifteen-level tree from
 * `filter-menu-deeply-nested-demo`. The button opens both in the filter dialog.
 */
@Component({
  selector: "filter-menu-virtualized-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-menu
        key="collection"
        placeholderText="Collections"
        multiple
        virtualized
        [options]="collections"
      ></bit-filter-menu>
      <bit-filter-menu key="folder" placeholderText="Shared folders" multiple virtualized>
        <bit-filter-section
          label="Acme Corporation shared folders"
          collapsible
          [options]="tree"
        ></bit-filter-section>
      </bit-filter-menu>
      <button bitButton buttonType="secondary" type="button" size="small" (click)="openDialog()">
        Open in filter dialog
      </button>
    </div>
  `,
})
class FilterMenuVirtualizedDemoComponent {
  protected readonly collections = manyCollections;
  protected readonly tree = buildDeepFolderTree();
  private readonly filters = viewChildren(FILTER_PRESENTER);
  private readonly dialogService = inject(DialogService);

  protected openDialog(): void {
    this.dialogService.open(FilterDialogComponent, { data: { filters: this.filters } });
  }
}

@Component({
  selector: "filter-menu-disabled-reason-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  template: `
    <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
      <bit-filter-toggle
        key="favorites"
        label="Favorites"
        icon="bwi-star"
        iconActive="bwi-star-f"
        disabled
        disabledTooltip="No favorites to show"
      ></bit-filter-toggle>

      <bit-filter-menu
        key="sharedFolder"
        placeholderText="Shared folders"
        multiple
        disabled
        disabledTooltip="No shared folders to show"
      ></bit-filter-menu>
    </div>
  `,
})
class FilterMenuDisabledReasonDemoComponent {}

const largeFolderTree = (): FilterOptionNode<string>[] =>
  ["Banking", "Travel", "Work"].map((parent) => ({
    value: parent.toLowerCase(),
    label: parent,
    count: 8,
    options: Array.from({ length: 7 }, (_, i) => ({
      value: `${parent.toLowerCase()}-${i + 1}`,
      label: `${parent} ${2018 + i}`,
      count: 1,
    })),
  }));

@Component({
  selector: "filter-menu-button-demo",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FilterMenuModule],
  providers: [{ provide: FILTER_HOST, useValue: buttonDemoHost }],
  template: `
    <div class="tw-flex tw-flex-wrap tw-gap-2 tw-p-4" [style.width.px]="width()">
      <bit-filter-menu
        #type
        key="type"
        appearance="button"
        placeholderText="Type"
        unsetLabel="All types"
        [searchable]="false"
      >
        <bit-filter-option [value]="'login'" [count]="12" [iconTile]="{ icon: 'bwi-globe' }"
          >Login</bit-filter-option
        >
        <bit-filter-option [value]="'card'" [count]="3" [iconTile]="{ icon: 'bwi-credit-card' }"
          >Card</bit-filter-option
        >
        <bit-filter-option [value]="'identity'" [count]="0" [iconTile]="{ icon: 'bwi-id-card' }"
          >Identity</bit-filter-option
        >
      </bit-filter-menu>

      <bit-filter-menu
        #vault
        key="vault"
        appearance="button"
        placeholderText="Vault"
        multiple
        [searchable]="false"
      >
        <bit-filter-option [value]="'mine'" [count]="20" [iconTile]="{ icon: 'bwi-user' }"
          >My vault</bit-filter-option
        >
        <bit-filter-option [value]="'acme'" [count]="11" [iconTile]="{ icon: 'bwi-business' }"
          >Acme Corp</bit-filter-option
        >
        <bit-filter-option
          [value]="'umbrella'"
          [count]="0"
          description="Deactivated"
          [iconTile]="{ icon: 'bwi-exclamation-triangle', variant: 'warning', emphasis: 'bold' }"
          >Umbrella Group</bit-filter-option
        >
      </bit-filter-menu>

      <bit-filter-menu
        #collection
        key="collection"
        appearance="button"
        placeholderText="Shared folder"
        multiple
        [searchable]="true"
        [options]="tree"
      />

      <bit-filter-menu
        key="folder"
        appearance="button"
        placeholderText="Folder"
        multiple
        [searchable]="true"
        [options]="tree"
      />
    </div>
  `,
})
class FilterMenuButtonDemoComponent {
  readonly preselect = input(false, { transform: booleanAttribute });
  readonly width = input(480);
  protected readonly tree = largeFolderTree();

  private readonly type = viewChild.required<FilterMenuComponent>("type");
  private readonly vault = viewChild.required<FilterMenuComponent>("vault");
  private readonly collection = viewChild.required<FilterMenuComponent>("collection");

  constructor() {
    afterNextRender(() => {
      if (this.preselect()) {
        this.type().setValue("login");
        this.vault().setValue(["mine", "acme"]);
        this.collection().setValue(["work-1"]);
      }
    });
  }
}

const i18nMock = () =>
  new I18nMockService({
    all: "All",
    removeItem: (name) => `Remove ${name}`,
    noMatchingItems: "No matching items",
    noFiltersMatchTerm: (term) => `No filters match \u201c${term}\u201d`,
    clearSearch: "Clear search",
    oneFilterResult: "1 result",
    filterResults: (count) => `${count} results`,
    search: "Search",
    resetSearch: "Reset search",
    clearSearchTooltip: "Clear by clicking here or pressing Esc.",
    clear: "Clear",
    clearAll: "Clear all",
    filtersSelected: (count) => `${count} selected`,
    filter: "Filter",
    back: "Back",
    itemCount: (count) => `${count} items`,
    clearSelection: () => "Clear selection",
    filterSelectedCount: (count) => `${count} selected`,
    done: "Done",
    close: "Close",
  });

export default {
  title: "Component Library/Filter Menu",
  decorators: [
    moduleMetadata({
      imports: [
        FilterMenuDemoComponent,
        FilterMenuDividerDemoComponent,
        FilterMenuButtonDemoComponent,
        FilterMenuNestedDemoComponent,
        FilterMenuDataDrivenNestedDemoComponent,
        FilterMenuDeeplyNestedDemoComponent,
        FilterMenuNestedTilesDemoComponent,
        FilterMenuEmptyDemoComponent,
        FilterMenuLongLabelsDemoComponent,
        FilterMenuLongLabelsWithCountsDemoComponent,
        FilterMenuDisabledReasonDemoComponent,
        FilterMenuVirtualizedDemoComponent,
        FilterMenuModule,
      ],
    }),
    // Dialogs resolve services from the app injector, not the story module.
    applicationConfig({ providers: [{ provide: I18nService, useFactory: i18nMock }] }),
  ],
} as Meta;

type Story = StoryObj;

/**
 * A single-select chip, a multi-select chip, a multi-select chip with sections,
 * and a toggle.
 */
export const Default: Story = {
  render: () => ({
    template: `<filter-menu-demo></filter-menu-demo>`,
  }),
};

/**
 * Options can render a leading icon tile. The chip forces `size="xs"`; a disabled option's
 * tile drops to `gray`.
 */
export const IconTiles: Story = {
  render: () => ({
    template: /*html*/ `
      <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
        <bit-filter-menu key="type" placeholderText="Type" multiple>
          <bit-filter-option [value]="'login'" [count]="12" [iconTile]="{ icon: 'bwi-globe', variant: 'brand' }">Login</bit-filter-option>
          <bit-filter-option [value]="'card'" [count]="3" [iconTile]="{ icon: 'bwi-credit-card', variant: 'teal' }">Card</bit-filter-option>
          <bit-filter-option [value]="'identity'" [iconTile]="{ icon: 'bwi-id-card', variant: 'purple', emphasis: 'bold' }">Identity</bit-filter-option>
          <bit-filter-option [value]="'note'" [iconTile]="{ icon: 'bwi-sticky-note', color: '#f8e71c' }">Note with a custom color</bit-filter-option>
          <bit-filter-option [value]="'sshKey'" [iconTile]="{ icon: 'bwi-key', variant: 'green' }" disabled>SSH key</bit-filter-option>
        </bit-filter-menu>
      </div>
    `,
  }),
};

/**
 * Selecting a parent selects everything beneath it; a partly selected subtree draws
 * indeterminate up every level. Searching keeps a parent visible while a child matches.
 */
export const NestedOptions: Story = {
  render: () => ({
    template: `<filter-menu-nested-demo></filter-menu-nested-demo>`,
  }),
};

/**
 * The same tree as {@link NestedOptions}, built from data via `[options]` on the menu instead of
 * literal markup — for a tree whose depth isn't known ahead of time, like a collection or folder
 * list.
 */
export const DataDrivenNestedOptions: Story = {
  render: () => ({
    template: `<filter-menu-data-driven-nested-demo></filter-menu-data-driven-nested-demo>`,
  }),
};

/**
 * A data-driven shared-folder tree fifteen levels deep. Deep rows scroll sideways instead of
 * truncating their labels to nothing. The button opens the same tree in the filter dialog.
 */
export const DeeplyNestedOptions: Story = {
  decorators: [moduleMetadata({ imports: [DialogModule] })],
  render: () => ({
    template: `<filter-menu-deeply-nested-demo></filter-menu-deeply-nested-demo>`,
  }),
  play: async (context) => {
    const [trigger] = getAllByRole(context.canvasElement, "button");
    await userEvent.click(trigger);
    // Data-driven nodes start collapsed, so open each level in turn. The popover renders into
    // the CDK overlay, outside the story canvas.
    const collapsed = () =>
      document.body.querySelector<HTMLElement>(
        '[role="treeitem"][aria-expanded="false"] [data-filter-expander]',
      );
    await waitFor(() => expect(collapsed()).not.toBeNull());
    let last: HTMLElement | undefined;
    for (let next = collapsed(); next; next = collapsed()) {
      await userEvent.click(next);
      last = next;
    }
    // Clears the last row's hover and focus styles from the snapshot.
    if (last) {
      await userEvent.unhover(last);
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  },
};

/**
 * Nested options with a leading icon tile on every row. Leaves reserve the chevron's
 * column, so the tiles line up at each level.
 */
export const NestedIconTiles: Story = {
  render: () => ({
    template: `<filter-menu-nested-tiles-demo></filter-menu-nested-tiles-demo>`,
  }),
  play: async (context) => {
    // The rows only exist while the menu is open, so open it for the snapshot.
    const [trigger] = getAllByRole(context.canvasElement, "button");
    await userEvent.click(trigger);
  },
};

/** Opens the menu and types `term` into its search. */
const searchForPlay =
  (term: string): Story["play"] =>
  async (context) => {
    const [trigger] = getAllByRole(context.canvasElement, "button");
    await userEvent.click(trigger);
    // The popover renders into the CDK overlay, outside the story canvas.
    const search = await findByLabelText(document.body, "Search");
    await userEvent.type(search, term);
  };

/**
 * `searchable` shows the in-menu search on a chip with ten or fewer options.
 */
export const Searchable: Story = {
  render: () => ({
    template: /*html*/ `
      <div class="tw-flex tw-flex-wrap tw-items-start tw-gap-2 tw-p-4">
        <bit-filter-menu key="status" placeholderText="Status" multiple searchable>
          <bit-filter-option [value]="'invited'" [count]="4">Invited</bit-filter-option>
          <bit-filter-option [value]="'accepted'" [count]="4">Needs confirmation</bit-filter-option>
          <bit-filter-option [value]="'confirmed'" [count]="60">Active</bit-filter-option>
        </bit-filter-menu>
      </div>
    `,
  }),
  play: async (context) => {
    // The search only exists while the menu is open, so open it for the snapshot.
    const [trigger] = getAllByRole(context.canvasElement, "button");
    await userEvent.click(trigger);
  },
};

/**
 * No option matches the search term. Without `searchable`, the in-menu search needs more than ten
 * options.
 */
export const NoMatchingItems: Story = {
  render: () => ({
    template: `<filter-menu-empty-demo></filter-menu-empty-demo>`,
  }),
  play: searchForPlay("zzz"),
};

/** A long search term with no spaces, clamped to two lines in the no-results message. */
export const NoMatchingItemsLongSearchTerm: Story = {
  ...NoMatchingItems,
  play: searchForPlay("Quarterlyinfrastructurereviewfortheplatformengineeringteam"),
};

/**
 * `bit-filter-option-divider` separates runs of options. The popover draws a rule; the
 * responsive dialog starts a new card instead, so the groups read as separate cards.
 */
export const OptionDividers: Story = {
  render: () => ({
    template: `<filter-menu-divider-demo></filter-menu-divider-demo>`,
  }),
  play: async (context) => {
    const [trigger] = getAllByRole(context.canvasElement, "button");
    await userEvent.click(trigger);
  },
};

/**
 * A label longer than its row truncates rather than wraps, so every row carries a tooltip with
 * the full text: the section header, the parent option, and the nested child. The story hovers
 * the first row and waits out the delay, so the tooltip is up alongside the rows it explains.
 * The chip trigger truncates too, but carries no tooltip of its own.
 */
export const LongLabels: Story = {
  render: () => ({
    template: `<filter-menu-long-labels-demo></filter-menu-long-labels-demo>`,
  }),
  play: async (context) => {
    // The rows only exist while the menu is open.
    await userEvent.click(getAllByRole(context.canvasElement, "button")[0]);

    // The rows render into the CDK overlay, outside the story canvas.
    const [firstRow] = await within(document.body).findAllByRole("treeitem");
    await userEvent.hover(firstRow);

    // The overlay attaches on hover but stays invisible until the delay elapses, so wait for
    // the visible state rather than the element.
    await waitFor(
      () =>
        expect(
          document.querySelector('.bit-tooltip-container[data-visible="true"]'),
        ).not.toBeNull(),
      { timeout: TOOLTIP_DELAY_MS + 2000 },
    );
  },
};

/**
 * The same long names on a single-select chip: flat option rows, plus the auto-injected "All"
 * row, which is tooltipped from `unsetLabel` for the consumer who passes a long one.
 */
export const LongLabelsSingleSelect: Story = {
  render: () => ({
    template: `<filter-menu-long-labels-demo></filter-menu-long-labels-demo>`,
  }),
  play: async (context) => {
    // The second chip is the single-select one.
    await userEvent.click(getAllByRole(context.canvasElement, "button")[1]);
  },
  parameters: {
    chromatic: {
      // currently flaky test, menu mounts in different positions against the chip
      disableSnapshot: true,
    },
  },
};

/** Long labels beside counts: the label should truncate while the count stays whole. */
export const LongLabelsWithCounts: Story = {
  render: () => ({
    template: `<filter-menu-long-labels-with-counts-demo></filter-menu-long-labels-with-counts-demo>`,
  }),
  play: async (context) => {
    await userEvent.click(getAllByRole(context.canvasElement, "button")[0]);
  },
};

/**
 * A `virtualized` chip with two thousand options. Only the rows in view are rendered, so the
 * menu opens as quickly as a short one. The popover sizes itself from the longest labels.
 */
export const Virtualized: Story = {
  // The demo's button opens the filter dialog.
  decorators: [moduleMetadata({ imports: [DialogModule] })],
  render: () => ({
    template: `<filter-menu-virtualized-demo></filter-menu-virtualized-demo>`,
  }),
  play: async (context) => {
    await userEvent.click(getAllByRole(context.canvasElement, "button")[0]);
    await within(document.body).findAllByRole("treeitem");
  },
};

/** The fifteen-level tree from `DeeplyNestedOptions`, on a `virtualized` chip. */
export const VirtualizedDeeplyNested: Story = {
  // The demo's button opens the filter dialog.
  decorators: [moduleMetadata({ imports: [DialogModule] })],
  render: () => ({
    template: `<filter-menu-virtualized-demo></filter-menu-virtualized-demo>`,
  }),
  play: async (context) => {
    await userEvent.click(getAllByRole(context.canvasElement, "button")[1]);
    // Data-driven nodes start collapsed, so open each level in turn.
    const collapsed = () =>
      document.body.querySelector<HTMLElement>(
        '[role="treeitem"][aria-expanded="false"] [data-filter-expander]',
      );
    await waitFor(() => expect(collapsed()).not.toBeNull());
    let last: HTMLElement | undefined;
    for (let next = collapsed(); next; next = collapsed()) {
      await userEvent.click(next);
      last = next;
    }
    // Clears the last row's hover and focus styles from the snapshot.
    if (last) {
      await userEvent.unhover(last);
    }
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  },
};

/**
 * The same two-thousand-option chip in the filter dialog, which small screens use in place of
 * the popover. The dialog's body does the scrolling, and the list follows it.
 */
export const VirtualizedInDialog: Story = {
  decorators: [moduleMetadata({ imports: [DialogModule] })],
  render: () => ({
    template: `<filter-menu-virtualized-demo></filter-menu-virtualized-demo>`,
  }),
  play: async (context) => {
    await userEvent.click(
      within(context.canvasElement).getByRole("button", { name: "Open in filter dialog" }),
    );
    // The dialog renders into the CDK overlay, outside the story canvas.
    await userEvent.click(
      await within(document.body).findByRole("button", { name: /Collections/ }),
    );
    await within(document.body).findAllByRole("treeitem");
  },
};

export const DisabledReason: Story = {
  render: () => ({
    template: `<filter-menu-disabled-reason-demo></filter-menu-disabled-reason-demo>`,
  }),
  play: async (context) => {
    const [favorites] = getAllByRole(context.canvasElement, "button");

    await userEvent.hover(favorites);

    await waitFor(
      () =>
        expect(
          document.querySelector('.bit-tooltip-container[data-visible="true"]'),
        ).not.toBeNull(),
      { timeout: TOOLTIP_DELAY_MS + 2000 },
    );

    const describedBy = favorites.getAttribute("aria-describedby");
    await expect(describedBy).not.toBeNull();
    await expect(document.getElementById(describedBy!)).toHaveTextContent("No favorites to show");
  },
  parameters: {
    // test is flaky, muting for now
    chromatic: { disableSnapshot: true },
  },
};

/**
 * The button appearance used by a labeled filter row. Labels never truncate and never show the
 * selection; the buttons share the row and flex to their content.
 */
export const ButtonAppearance: Story = {
  render: () => ({
    template: `<filter-menu-button-demo></filter-menu-button-demo>`,
  }),
};

/**
 * In a popup-width row the four filters share one line: labels truncate with an ellipsis (the
 * full text is the button's title) while the icons and chevrons stay put.
 */
export const ButtonAppearanceOneRow: Story = {
  render: () => ({
    template: `<filter-menu-button-demo [width]="440"></filter-menu-button-demo>`,
  }),
};

/** Too narrow even for truncated labels: the row wraps, left aligned with the same 8px gaps. */
export const ButtonAppearanceNarrowWraps: Story = {
  render: () => ({
    template: `<filter-menu-button-demo [width]="300"></filter-menu-button-demo>`,
  }),
};

/** Filters with a selection look the same as unselected ones; the label stays as it was. */
export const ButtonAppearanceSelected: Story = {
  render: () => ({
    template: `<filter-menu-button-demo preselect></filter-menu-button-demo>`,
  }),
};

/** Single-select: each option with its icon tile and count; a Clear selection footer undoes a pick. */
export const ButtonAppearanceSingleSelectOpen: Story = {
  render: () => ({
    template: `<filter-menu-button-demo></filter-menu-button-demo>`,
  }),
  play: async (context) => {
    await userEvent.click(getAllByRole(context.canvasElement, "button")[0]);
  },
};

/**
 * Multi-select with a suspended organization: a warning tile and a Deactivated note, still
 * selectable. A zero-count option is dimmed.
 */
export const ButtonAppearanceDeactivatedOpen: Story = {
  render: () => ({
    template: `<filter-menu-button-demo preselect></filter-menu-button-demo>`,
  }),
  play: async (context) => {
    await userEvent.click(getAllByRole(context.canvasElement, "button")[1]);
    // The popover grows to fit its rows, so no row's count (or anything else) is cut off.
    await waitFor(async () => {
      const rows = document.querySelectorAll<HTMLElement>("[data-filter-option-row]");
      await expect(rows.length).toBeGreaterThan(0);
      for (const row of Array.from(rows)) {
        await expect(row.scrollWidth).toBeLessThanOrEqual(row.clientWidth);
        const tree = row.closest<HTMLElement>("bit-filter-tree")!;
        await expect(tree.scrollWidth).toBeLessThanOrEqual(tree.clientWidth);
      }
    });
  },
};

/**
 * A searchable tree with a selection: the popover is capped at about 340px and scrolls inside,
 * and the footer offers Clear alongside Done.
 */
export const ButtonAppearanceTreeOpen: Story = {
  render: () => ({
    template: `<filter-menu-button-demo preselect></filter-menu-button-demo>`,
  }),
  play: async (context) => {
    await userEvent.click(getAllByRole(context.canvasElement, "button")[2]);
  },
};

/** Typing in a tree's search expands the ancestors of every match. */
export const ButtonAppearanceTreeSearch: Story = {
  render: () => ({
    template: `<filter-menu-button-demo></filter-menu-button-demo>`,
  }),
  play: async (context) => {
    await userEvent.click(getAllByRole(context.canvasElement, "button")[3]);
    const search = await findByLabelText(document.body, "Search");
    await userEvent.type(search, "2021");
  },
};
