import { importProvidersFrom } from "@angular/core";
import { RouterModule } from "@angular/router";
import {
  applicationConfig,
  componentWrapperDecorator,
  Meta,
  moduleMetadata,
  StoryObj,
} from "@storybook/angular";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { GlobalStateProvider } from "@bitwarden/state";

import { NavigationModule } from "../navigation";
import { SideNavService } from "../navigation/side-nav.service";
import { I18nMockService } from "../utils/i18n-mock.service";
import { StorybookGlobalStateProvider } from "../utils/state-mock";

import { TreeViewComponent } from "./tree-view.component";
import { TreeViewNode } from "./tree-view.models";

const folder = (
  id: string,
  label: string,
  count?: number,
  children?: TreeViewNode[],
): TreeViewNode => ({ id, label, count, children, icon: "bwi-folder" });

const defaultNodes: TreeViewNode[] = [
  folder("work", "Work", 12, [
    folder("clients", "Clients", 8, [folder("acme", "Acme", 5), folder("globex", "Globex", 3)]),
    folder("tools", "Tools", 4),
  ]),
  folder("personal", "Personal", 6, [folder("travel", "Travel", 2)]),
  folder("finance", "Finance", 1),
  folder("none", "No folder", 9),
];

const filterableNodes: TreeViewNode[] = Array.from({ length: 6 }, (_, i) =>
  folder(
    `group-${i}`,
    `Group ${i + 1}`,
    20,
    Array.from({ length: 4 }, (_, j) => folder(`group-${i}-${j}`, `Folder ${i + 1}.${j + 1}`, j)),
  ),
);

/** 500 folders over 5 levels, with a branching factor that keeps every level populated. */
const largeNodes: TreeViewNode[] = (() => {
  const result: TreeViewNode[] = [];
  let created = 0;
  const build = (prefix: string, level: number): TreeViewNode[] => {
    const siblings: TreeViewNode[] = [];
    const width = level === 1 ? 5 : 4;
    for (let i = 0; i < width && created < 500; i++) {
      created++;
      const id = `${prefix}${i}`;
      const node = folder(id, `Folder ${id}`, (created % 40) + 1);
      if (level < 5) {
        node.children = build(`${id}-`, level + 1);
      }
      siblings.push(node);
    }
    return siblings;
  };
  while (created < 500) {
    result.push(...build(`r${result.length}-`, 1));
  }
  return result;
})();

const longLabelNodes: TreeViewNode[] = [
  folder("long1", "A folder with a very long name that cannot possibly fit in the side nav", 12, [
    folder("long2", "Another extremely long folder name nested beneath the first", 3, [
      folder("long3", "Third level label that also overflows the available width of the row", 1),
    ]),
  ]),
  folder("short", "Short", 2),
];

export default {
  title: "Component Library/Tree View",
  component: TreeViewComponent,
  decorators: [moduleMetadata({ imports: [TreeViewComponent] })],
  args: {
    nodes: defaultNodes,
    ariaLabel: "Folders",
    selectedId: null,
    navigation: false,
    expandedIds: [],
    revealId: null,
    filterable: false,
    rail: false,
    filterLabel: "Filter folders",
    filterPlaceholder: "Filter folders",
    emptyText: "No folders yet",
    noMatchText: "No folders match",
  },
} as Meta<TreeViewComponent>;

type Story = StoryObj<TreeViewComponent>;

export const Default: Story = {
  args: { selectedId: "acme", expandedIds: ["work", "clients"] },
};

export const Navigation: Story = {
  args: { navigation: true, selectedId: "acme", revealId: "acme", expandedIds: ["work"] },
  decorators: [
    componentWrapperDecorator(
      (story) => `<div class="tw-bg-bg-nav tw-w-[296px] tw-p-2">${story}</div>`,
    ),
  ],
};

/**
 * The tree lives inside a `bit-nav-group`, which draws the single vertical divider. Top-level rows
 * line up with sibling `bit-nav-item`s and each level indents like nested nav groups.
 */
export const InsideNavGroup: Story = {
  args: {
    navigation: true,
    selectedId: "cicd",
    expandedIds: ["eng", "cicd"],
    nodes: [
      folder("eng", "Engineering", undefined, [
        folder("cicd", "CI/CD", undefined, [folder("a", "Folder A"), folder("b", "Folder B")]),
        folder("dev", "Dev tools"),
        folder("infra", "Infrastructure"),
      ]),
    ],
  },
  decorators: [
    moduleMetadata({ imports: [NavigationModule, RouterModule] }),
    applicationConfig({
      providers: [
        importProvidersFrom(
          RouterModule.forRoot([{ path: "**", children: [] }], { useHash: true }),
        ),
        { provide: GlobalStateProvider, useClass: StorybookGlobalStateProvider },
        {
          provide: SideNavService,
          useFactory: () => {
            const service = new SideNavService();
            service.open.set(true);
            return service;
          },
        },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({ submenu: "submenu", toggleCollapse: "toggle collapse" }),
        },
      ],
    }),
  ],
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-bg-bg-nav tw-w-[296px] tw-p-2">
        <bit-nav-group text="My folders" icon="bwi-folder" [open]="true">
          <bit-tree-view
            [nodes]="nodes"
            [ariaLabel]="ariaLabel"
            [navigation]="navigation"
            [selectedId]="selectedId"
            [expandedIds]="expandedIds"
          ></bit-tree-view>
        </bit-nav-group>
      </div>
    `,
  }),
};

export const CollapsedParentOfSelection: Story = {
  args: { navigation: true, selectedId: "acme", expandedIds: [] },
  decorators: [
    componentWrapperDecorator(
      (story) => `<div class="tw-bg-bg-nav tw-w-[296px] tw-p-2">${story}</div>`,
    ),
  ],
};

/** The collapsed side nav shows only the top-level folders. Nested folders need the nav opened. */
export const Rail: Story = {
  args: { navigation: true, rail: true, selectedId: "acme" },
  decorators: [
    componentWrapperDecorator(
      (story) => `<div class="tw-bg-bg-nav tw-w-14 tw-p-2 tw-min-h-80">${story}</div>`,
    ),
  ],
};

export const Empty: Story = {
  args: { nodes: [] },
};

export const Filterable: Story = {
  args: { nodes: filterableNodes, filterable: true },
};

export const Large: Story = {
  args: { nodes: largeNodes, filterable: true },
};

export const LongLabels: Story = {
  args: { nodes: longLabelNodes, expandedIds: ["long1", "long2"] },
  decorators: [componentWrapperDecorator((story) => `<div class="tw-w-[296px]">${story}</div>`)],
};
