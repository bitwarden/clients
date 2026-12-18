import { DOCUMENT } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { FormsModule, ReactiveFormsModule } from "@angular/forms";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { RouterTestingModule } from "@angular/router/testing";
import { Meta, StoryObj, moduleMetadata } from "@storybook/angular";
import { expect, userEvent, waitFor, within } from "storybook/test";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { formatArgsForCodeSnippet } from "@bitwarden/storybook";

import { ButtonModule } from "../button";
import { DialogModule, DialogService } from "../dialog";
import { InputModule } from "../input/input.module";
import { I18nMockService } from "../utils/i18n-mock.service";
import { KeyboardShortcutService } from "../utils/keyboard-shortcut";

import { SearchComponent } from "./search.component";

export default {
  title: "Component Library/Form/Search",
  component: SearchComponent,
  decorators: [
    moduleMetadata({
      imports: [InputModule, FormsModule, ReactiveFormsModule],
      providers: [
        {
          provide: I18nService,
          useFactory: () => {
            return new I18nMockService({
              search: "Search",
              resetSearch: "Reset search",
              clearSearchTooltip: "Clear by clicking here or pressing Esc.",
              close: "Close",
              keyEscape: "Esc",
              keyControl: "Ctrl",
              keyCommand: "Command",
            });
          },
        },
      ],
    }),
  ],
  args: {
    placeholder: "search",
    disabled: false,
  },
} as Meta;

type Story = StoryObj<SearchComponent>;

export const Default: Story = {
  render: (args) => ({
    props: args,
    template: `
      <bit-search [(ngModel)]="searchText"${formatArgsForCodeSnippet<SearchComponent>(args)}></bit-search>
    `,
  }),
  args: {},
};

export const WithShortcutHints: Story = {
  render: (args) => ({
    props: args,
    template: `
      <bit-search [(ngModel)]="searchText"${formatArgsForCodeSnippet<SearchComponent>(args)}></bit-search>
    `,
  }),
  args: {
    useKeyShortcuts: true,
  },
};

// Fakes only the platform; listeners hit the real document. The service is re-provided per story
// because the root instance would resolve the real DOCUMENT.
const makeDoc = (platform: string) =>
  ({
    defaultView: { navigator: { platform } },
    addEventListener: document.addEventListener.bind(document),
    removeEventListener: document.removeEventListener.bind(document),
  }) as unknown as Document;

const platformProviders = (platform: string) => [
  { provide: DOCUMENT, useValue: makeDoc(platform) },
  KeyboardShortcutService,
];

@Component({
  selector: "bw-windows-search-story",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SearchComponent],
  template: `<bit-search [useKeyShortcuts]="true"></bit-search>`,
  providers: platformProviders("Win32"),
})
class WindowsSearchStoryComponent {}

@Component({
  selector: "bw-mac-search-story",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SearchComponent],
  template: `<bit-search [useKeyShortcuts]="true"></bit-search>`,
  providers: platformProviders("MacIntel"),
})
class MacSearchStoryComponent {}

export const WithShortcutHintsWindows: Story = {
  decorators: [moduleMetadata({ imports: [WindowsSearchStoryComponent] })],
  render: () => ({ template: `<bw-windows-search-story></bw-windows-search-story>` }),
};

export const WithShortcutHintsMac: Story = {
  decorators: [moduleMetadata({ imports: [MacSearchStoryComponent] })],
  render: () => ({ template: `<bw-mac-search-story></bw-mac-search-story>` }),
};

@Component({
  selector: "bw-dialog-search-story",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SearchComponent, ButtonModule],
  template: `
    <bit-search [useKeyShortcuts]="true" placeholder="Page search" />
    <div class="tw-mt-4 tw-flex tw-gap-2">
      <button bitButton type="button" (click)="openDialogWithSearch()">
        Open dialog with a search
      </button>
      <button bitButton type="button" (click)="openDialogWithoutSearch()">
        Open dialog without a search
      </button>
    </div>
  `,
})
class DialogSearchStoryComponent {
  private dialogService = inject(DialogService);

  openDialogWithSearch() {
    this.dialogService.open(DialogWithSearchComponent);
  }

  openDialogWithoutSearch() {
    this.dialogService.open(DialogWithoutSearchComponent);
  }
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SearchComponent, DialogModule, ButtonModule],
  template: `
    <bit-dialog title="Dialog">
      <span bitDialogContent>
        <bit-search [useKeyShortcuts]="true" placeholder="Dialog search" />
      </span>
      <ng-container bitDialogFooter>
        <button type="button" bitButton buttonType="secondary" bitDialogClose>Close</button>
      </ng-container>
    </bit-dialog>
  `,
})
class DialogWithSearchComponent {}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DialogModule, ButtonModule],
  template: `
    <bit-dialog title="Dialog">
      <span bitDialogContent>No search in here.</span>
      <ng-container bitDialogFooter>
        <button type="button" bitButton buttonType="secondary" bitDialogClose>Close</button>
      </ng-container>
    </bit-dialog>
  `,
})
class DialogWithoutSearchComponent {}

/**
 * ⌘/Ctrl+F is a noop for any search behind an open dialog — the browser's native find opens
 * instead. With the dialog that has no search, nothing takes the shortcut at all; with the dialog
 * that has one, the search inside it still responds. Closing either restores the page search.
 */
export const WithDialogOpen: Story = {
  parameters: {
    // Nothing renders until a button is clicked, so there is no state worth snapshotting.
    chromatic: { disableSnapshot: true },
  },
  decorators: [
    moduleMetadata({
      imports: [DialogSearchStoryComponent, NoopAnimationsModule, RouterTestingModule],
      providers: [DialogService],
    }),
  ],
  render: () => ({ template: `<bw-dialog-search-story></bw-dialog-search-story>` }),
};

const FRUITS = ["Apple", "Apricot", "Banana", "Blackberry", "Cherry", "Grape", "Mango", "Orange"];

@Component({
  selector: "bw-combobox-search-story",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SearchComponent, FormsModule],
  template: `
    <bit-search
      placeholder="Search fruit"
      autocomplete="off"
      ariaControls="search-story-listbox"
      [ariaExpanded]="expanded()"
      [ariaActiveDescendant]="activeId()"
      [ngModel]="query()"
      (ngModelChange)="onQuery($event)"
      (keydown)="onKeydown($event)"
      (focusout)="open.set(false)"
    />
    <ul
      id="search-story-listbox"
      role="listbox"
      aria-label="Fruit"
      [hidden]="!expanded()"
      class="tw-m-0 tw-mt-1 tw-list-none tw-rounded-lg tw-border tw-border-solid tw-border-border-base tw-bg-bg-primary tw-p-1 tw-shadow-lg"
    >
      @for (option of results(); track option; let i = $index) {
        <!-- Focus stays on the input; mousedown is prevented so clicking an option doesn't blur it. -->
        <li
          role="option"
          [id]="optionId(i)"
          [attr.aria-selected]="i === active()"
          [class.tw-bg-bg-brand-softer]="i === active()"
          class="tw-cursor-pointer tw-rounded-md tw-px-3 tw-py-2 tw-text-fg-heading hover:tw-bg-bg-secondary"
          (mousedown)="$event.preventDefault()"
          (click)="choose(option)"
        >
          {{ option }}
        </li>
      }
    </ul>
  `,
})
class ComboboxSearchStoryComponent {
  protected readonly query = signal("");
  protected readonly open = signal(false);
  protected readonly active = signal(-1);

  protected readonly results = computed(() => {
    const query = this.query().trim().toLowerCase();
    return query ? FRUITS.filter((fruit) => fruit.toLowerCase().includes(query)) : [];
  });
  protected readonly expanded = computed(() => this.open() && this.results().length > 0);
  protected readonly activeId = computed(() =>
    this.expanded() && this.active() >= 0 ? this.optionId(this.active()) : undefined,
  );

  protected optionId(index: number) {
    return `search-story-option-${index}`;
  }

  protected onQuery(query: string) {
    this.query.set(query);
    this.active.set(-1);
    this.open.set(true);
  }

  protected choose(option: string) {
    this.query.set(option);
    this.open.set(false);
    this.active.set(-1);
  }

  protected onKeydown(event: KeyboardEvent) {
    const count = this.results().length;
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        this.open.set(true);
        if (count > 0) {
          const step = event.key === "ArrowDown" ? 1 : -1;
          // With nothing active, Up wraps to the last option and Down starts at the first.
          const from = this.active() < 0 && step < 0 ? 0 : this.active();
          this.active.set((from + step + count) % count);
        }
        break;
      }
      case "Enter":
        if (this.expanded() && this.active() >= 0) {
          event.preventDefault();
          this.choose(this.results()[this.active()]);
        }
        break;
      // Reaches here only once the field is empty; bit-search handles the Escape that clears it.
      case "Escape":
        this.open.set(false);
        this.active.set(-1);
        break;
    }
  }
}

/**
 * The consumer renders the listbox, filters it and handles the arrow keys, Enter and Escape on the
 * `bit-search` host. `bit-search` only puts the combobox attributes on its input.
 */
export const Combobox: Story = {
  decorators: [moduleMetadata({ imports: [ComboboxSearchStoryComponent] })],
  render: () => ({ template: `<bw-combobox-search-story></bw-combobox-search-story>` }),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByRole("combobox");

    await expect(input).toHaveAttribute("aria-autocomplete", "list");
    await expect(input).toHaveAttribute("aria-controls", "search-story-listbox");
    await expect(input).toHaveAttribute("aria-expanded", "false");
    await expect(input).not.toHaveAttribute("aria-activedescendant");

    await userEvent.type(input, "ap");
    await waitFor(() => expect(input).toHaveAttribute("aria-expanded", "true"));
    await expect(input).not.toHaveAttribute("aria-activedescendant");

    await userEvent.keyboard("{ArrowDown}");

    const [first] = within(canvas.getByRole("listbox")).getAllByRole("option");
    await waitFor(() => expect(input).toHaveAttribute("aria-activedescendant", first.id));
    await expect(first).toHaveAttribute("aria-selected", "true");
  },
};
