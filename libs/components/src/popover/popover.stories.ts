import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  signal,
  viewChild,
} from "@angular/core";
import { Meta, StoryObj, moduleMetadata } from "@storybook/angular";
import { expect, getByRole, getByTestId, userEvent, waitFor } from "storybook/test";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { BannerComponent } from "../banner";
import { ButtonModule } from "../button";
import { IconComponent } from "../icon/icon.component";
import { IconButtonModule } from "../icon-button";
import { LinkModule } from "../link";
import { I18nMockService } from "../utils/i18n-mock.service";

import { PopoverAnchorForDirective } from "./popover-anchor-for.directive";
import { PopoverRef } from "./popover-ref";
import { PopoverComponent } from "./popover.component";
import { PopoverModule } from "./popover.module";
import { PopoverService } from "./popover.service";

@Component({
  selector: "demo-open-from-code",
  imports: [PopoverModule, ButtonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="tw-h-[400px] tw-mt-32 tw-flex tw-gap-2">
      <button type="button" bitButton buttonType="primary" (click)="open()">Open</button>
      <div
        #target
        class="tw-w-fit tw-p-6 tw-border tw-border-solid tw-border-border-base tw-rounded-lg tw-bg-bg-primary"
      >
        Anchor
      </div>
    </div>

    <bit-popover [title]="'Opened from code'" #popover>
      <div>Opened with <code>PopoverService.open</code>.</div>
      <div class="tw-mt-4">
        <button type="button" bitButton buttonType="secondary" (click)="close()">Close</button>
      </div>
    </bit-popover>
  `,
})
class OpenFromCodeComponent {
  private readonly popoverService = inject(PopoverService);
  private readonly target = viewChild.required("target", { read: ElementRef<HTMLElement> });
  private readonly popover = viewChild.required(PopoverComponent);
  private ref?: PopoverRef;

  protected open(): void {
    this.ref?.close();
    this.ref = this.popoverService.open(this.popover(), this.target, {
      position: "below-center",
      spotlight: true,
    });
  }

  protected close(): void {
    this.ref?.close();
  }
}

export default {
  title: "Component Library/Popover",
  component: PopoverComponent,
  decorators: [
    moduleMetadata({
      imports: [PopoverModule, ButtonModule, IconButtonModule, IconComponent, LinkModule],
      providers: [
        {
          provide: I18nService,
          useFactory: () => {
            return new I18nMockService({
              close: "Close",
              loading: "Loading",
            });
          },
        },
      ],
    }),
  ],
  parameters: {
    design: {
      type: "figma",
      url: "https://www.figma.com/design/Zt3YSeb6E6lebAffrNLa0h/Tailwind-Component-Library?node-id=16329-40852&t=b5tDKylm5sWm2yKo-4",
    },
    // TODO: fix flakiness of popover positioning https://bitwarden.atlassian.net/browse/CL-822
    chromatic: {
      disableSnapshot: true,
    },
  },
  argTypes: {
    position: {
      options: [
        "right-start",
        "right-center",
        "right-end",
        "left-start",
        "left-center",
        "left-end",
        "below-start",
        "below-center",
        "below-end",
        "above-start",
        "above-center",
        "above-end",
      ],
      control: { type: "select" },
    },
  },
  args: {
    position: "right-start",
  },
} as Meta;

type Story = StoryObj<PopoverAnchorForDirective>;

const defaultContent = /*html*/ `
  <bit-popover [title]="'We\\'ve just released a new dashboard'" #myPopover>
    A new and improved dashboard is now live! Enjoy a smoother, more intuitive experience.
  </bit-popover>
`;

const withMediaAndFooterContent = /*html*/ `
  <bit-popover [title]="'We\\'ve just released a new dashboard'" #myPopover>
    <bit-popover-header>
      <div slot="media" class="tw-h-[200px] tw-bg-bg-gray tw-flex tw-items-center tw-justify-center">
        <h1>Media Slot</h1>
      </div>
    </bit-popover-header>
    A new and improved dashboard is now live! Enjoy a smoother, more intuitive experience.
    <bit-popover-footer>
      <div class="tw-flex tw-gap-2">
        <button type="button" bitButton endIcon="bwi-arrow-right" buttonType="secondary">Read more</button>
        <button type="button" bitButton endIcon="bwi-arrow-right" buttonType="primary">Confirm</button>
      </div>
    </bit-popover-footer>
  </bit-popover>
`;

export const Default: Story = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-mt-44 tw-h-[400px]">
        <button
          type="button"
          [bitPopoverTriggerFor]="myPopover"
          #triggerRef="popoverTrigger"
          aria-label="Open popover"
          title="Open popover"
          bitLink
          startIcon="bwi-question-circle"
        ></button>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
    await waitFor(() => expect(getByTestId(document.body, "bit-popover-title")).toHaveFocus());
  },
};

export const WithFooter: Story = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-mt-44 tw-h-[400px]">
        <button
          type="button"
          [bitPopoverTriggerFor]="myPopover"
          #triggerRef="popoverTrigger"
          aria-label="Open popover"
          title="Open popover"
          bitLink
          startIcon="bwi-question-circle"
        ></button>
      </div>
      <bit-popover [title]="'We\\'ve just released a new dashboard'" #myPopover>
        A new and improved dashboard is now live! Enjoy a smoother, more intuitive experience.
        <bit-popover-footer>
          <div class="tw-flex tw-gap-2">
            <button type="button" bitButton endIcon="bwi-arrow-right" buttonType="secondary">Read more</button>
            <button type="button" bitButton endIcon="bwi-arrow-right" buttonType="primary">Confirm</button>
          </div>
        </bit-popover-footer>
      </bit-popover>
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const WithMedia: Story = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-mt-44 tw-h-[400px]">
        <button
          type="button"
          [bitPopoverTriggerFor]="myPopover"
          #triggerRef="popoverTrigger"
          aria-label="Open popover"
          title="Open popover"
          bitLink
          startIcon="bwi-question-circle"
        ></button>
      </div>
      <bit-popover [title]="'We\\'ve just released a new dashboard'" #myPopover>
        <bit-popover-header>
          <div slot="media" class="tw-h-[200px] tw-bg-bg-gray tw-flex tw-items-center tw-justify-center">
            <h1>Media Slot</h1>
          </div>
        </bit-popover-header>
        A new and improved dashboard is now live! Enjoy a smoother, more intuitive experience.
      </bit-popover>
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const WithMediaAndFooter: Story = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-mt-44 tw-h-[500px]">
        <button
          type="button"
          [bitPopoverTriggerFor]="myPopover"
          #triggerRef="popoverTrigger"
          aria-label="Open popover"
          title="Open popover"
          bitLink
          startIcon="bwi-question-circle"
        ></button>
      </div>
      ${withMediaAndFooterContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const Stepper: Story = {
  render: () => ({
    props: {
      step: signal(1),
      nextStep() {
        this.step.update((s: number) => s + 1);
      },
      prevStep() {
        this.step.update((s: number) => s - 1);
      },
    },
    template: /*html*/ `
      <div class="tw-mt-44 tw-h-[500px]">
        <button
          type="button"
          [bitPopoverTriggerFor]="myPopover"
          #triggerRef="popoverTrigger"
          aria-label="Open popover"
          title="Open popover"
          bitLink
          startIcon="bwi-question-circle"
        ></button>
      </div>
      <bit-popover [title]="'We\\'ve just released a new dashboard'" #myPopover>
        <bit-popover-header>
          <div class="tw-h-[200px] tw-bg-bg-gray tw-flex tw-items-center tw-justify-center">
            <h1>Media Slot</h1>
          </div>
        </bit-popover-header>
        <p class="tw-mb-2 tw-mt-0">A new and improved dashboard is now live! Enjoy a smoother, more intuitive experience.</p>
        <ul class="tw-list-none tw-ps-0 tw-mb-2 tw-mt-0">
          <li class="tw-flex tw-items-center tw-gap-2 tw-mb-1">
            <bit-icon name="bwi-check" class="tw-text-fg-success"></bit-icon>
            Upper &amp; lower case letters
          </li>
          <li class="tw-flex tw-items-center tw-gap-2 tw-mb-1">
            <bit-icon name="bwi-close" class="tw-text-fg-danger"></bit-icon>
            A symbol (#$&amp;)
          </li>
          <li class="tw-flex tw-items-center tw-gap-2">
            <bit-icon name="bwi-close" class="tw-text-fg-danger"></bit-icon>
            A longer password
          </li>
        </ul>
        <a href="#" bitLink>Learn more <bit-icon name="bwi-arrow-right"></bit-icon></a>
        <bit-popover-footer>
          <div class="tw-flex tw-items-center tw-justify-between tw-w-full">
            <span class="tw-text-sm">{{ step() }} of 5</span>
            <div class="tw-flex tw-items-center tw-gap-2">
              <button type="button" bitButton buttonType="secondary" [disabled]="step() === 1" (click)="prevStep()">Back</button>
              <button
                type="button"
                bitButton
                buttonType="primary"
                (click)="step() < 5 ? nextStep() : triggerRef.closePopover()"
              >{{ step() === 5 ? 'Finish' : 'Next' }}</button>
            </div>
          </div>
        </bit-popover-footer>
      </bit-popover>
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const RightStart: Story = {
  args: { position: "right-start" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <button
          type="button"
          [bitPopoverTriggerFor]="myPopover"
          #triggerRef="popoverTrigger"
          [position]="'${args.position}'"
          aria-label="Open popover"
          title="Open popover"
          bitLink
          startIcon="bwi-question-circle"
        ></button>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const RightCenter: Story = {
  args: { position: "right-center" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <button
          type="button"
          [bitPopoverTriggerFor]="myPopover"
          #triggerRef="popoverTrigger"
          [position]="'${args.position}'"
          aria-label="Open popover"
          title="Open popover"
          bitLink
          startIcon="bwi-question-circle"
        ></button>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const RightEnd: Story = {
  args: { position: "right-end" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <button
          type="button"
          [bitPopoverTriggerFor]="myPopover"
          #triggerRef="popoverTrigger"
          [position]="'${args.position}'"
          aria-label="Open popover"
          title="Open popover"
          bitLink
          startIcon="bwi-question-circle"
        ></button>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const LeftStart: Story = {
  args: { position: "left-start" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-end">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const LeftCenter: Story = {
  args: { position: "left-center" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-end">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const LeftEnd: Story = {
  args: { position: "left-end" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-end">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const BelowStart: Story = {
  args: { position: "below-start" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-center">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const BelowCenter: Story = {
  args: { position: "below-center" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-center">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const BelowEnd: Story = {
  args: { position: "below-end" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-center">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const AboveStart: Story = {
  args: { position: "above-start" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-center">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const AboveCenter: Story = {
  args: { position: "above-center" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-center">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const AboveEnd: Story = {
  args: { position: "above-end" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-center">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

/**
 * Near the edge of a narrow viewport the panel is pushed back on screen, and its arrow keeps
 * pointing at the trigger. Best viewed at a small viewport.
 */
export const PushedByViewportEdge: Story = {
  args: { position: "above-center" },
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <div class="tw-h-[500px] tw-mt-44">
        <div class="tw-flex tw-justify-end tw-pe-4">
          <button
            type="button"
            [bitPopoverTriggerFor]="myPopover"
            #triggerRef="popoverTrigger"
            [position]="'${args.position}'"
            aria-label="Open popover"
            title="Open popover"
            bitLink
            startIcon="bwi-question-circle"
          ></button>
        </div>
      </div>
      ${defaultContent}
      `,
  }),
  play: async (context) => {
    const canvasEl = context.canvasElement;
    const button = getByRole(canvasEl, "button");
    await userEvent.click(button);
  },
};

export const SpotlightTour: Story = {
  render: () => ({
    props: {
      tourStep: signal<0 | 1 | 2 | 3>(0),
      startTour() {
        this.tourStep.set(1);
      },
      nextTourStep() {
        this.tourStep.update((prev: 0 | 1 | 2 | 3) => (prev < 3 ? ((prev + 1) as 3) : 0));
      },
      skipTour() {
        this.tourStep.set(0);
      },
    },
    template: /*html*/ `
      <div class="tw-h-[600px] tw-mt-32">
        <div class="tw-mb-6">
          <button
            type="button"
            bitButton
            buttonType="primary"
            (click)="startTour()"
          >
            Start Tour
          </button>
        </div>

        <div class="tw-grid tw-grid-cols-3 tw-gap-4">
          <!-- Step 1: Create Button -->
          <div
            class="tw-p-6 tw-border tw-border-solid tw-border-border-base tw-rounded-lg tw-bg-bg-primary tw-text-center"
            [bitPopoverAnchorFor]="step1Popover"
            [popoverOpen]="tourStep() === 1"
            [spotlight]="true"
            [position]="'below-center'"
            #step1Ref="popoverAnchor"
          >
            <bit-icon name="bwi-plus-circle" class="tw-text-4xl tw-text-fg-brand tw-mb-3"></bit-icon>
            <h3 class="tw-text-base tw-font-semibold tw-mb-2">Create</h3>
            <p class="tw-text-sm tw-text-fg-body-subtle tw-mb-0">Add new items</p>
          </div>

          <!-- Step 2: Search Button -->
          <div
            class="tw-p-6 tw-border tw-border-solid tw-border-border-base tw-rounded-lg tw-bg-bg-primary tw-text-center"
            [bitPopoverAnchorFor]="step2Popover"
            [popoverOpen]="tourStep() === 2"
            [spotlight]="true"
            [position]="'below-center'"
            #step2Ref="popoverAnchor"
          >
            <bit-icon name="bwi-search" class="tw-text-4xl tw-text-fg-brand tw-mb-3"></bit-icon>
            <h3 class="tw-text-base tw-font-semibold tw-mb-2">Search</h3>
            <p class="tw-text-sm tw-text-fg-body-subtle tw-mb-0">Find anything</p>
          </div>

          <!-- Step 3: Settings Button -->
          <div
            class="tw-p-6 tw-border tw-border-solid tw-border-border-base tw-rounded-lg tw-bg-bg-primary tw-text-center"
            [bitPopoverAnchorFor]="step3Popover"
            [popoverOpen]="tourStep() === 3"
            [spotlight]="true"
            [position]="'below-center'"
            #step3Ref="popoverAnchor"
          >
            <bit-icon name="bwi-cog" class="tw-text-4xl tw-text-fg-brand tw-mb-3"></bit-icon>
            <h3 class="tw-text-base tw-font-semibold tw-mb-2">Settings</h3>
            <p class="tw-text-sm tw-text-fg-body-subtle tw-mb-0">Configure options</p>
          </div>
        </div>
      </div>

      <!-- Tour Step 1 -->
      <bit-popover [title]="'Step 1: Create Items'" (closed)="skipTour()" #step1Popover>
        <div>Click the <strong>Create</strong> button to add new items to your vault.</div>
        <p class="tw-mt-2 tw-mb-0">This is the primary action for adding passwords, notes, and other secure items.</p>
        <div class="tw-flex tw-gap-2 tw-mt-4">
          <button type="button" bitButton buttonType="primary" (click)="nextTourStep()">Next</button>
          <button type="button" bitButton buttonType="secondary" (click)="skipTour()">Skip Tour</button>
        </div>
      </bit-popover>

      <!-- Tour Step 2 -->
      <bit-popover [title]="'Step 2: Search'" (closed)="skipTour()" #step2Popover>
        <div>Use the <strong>Search</strong> feature to quickly find any item in your vault.</div>
        <p class="tw-mt-2 tw-mb-0">Search works across all your items, folders, and collections.</p>
        <div class="tw-flex tw-gap-2 tw-mt-4">
          <button type="button" bitButton buttonType="primary" (click)="nextTourStep()">Next</button>
          <button type="button" bitButton buttonType="secondary" (click)="skipTour()">Skip Tour</button>
        </div>
      </bit-popover>

      <!-- Tour Step 3 -->
      <bit-popover [title]="'Step 3: Settings'" (closed)="skipTour()" #step3Popover>
        <div>Access <strong>Settings</strong> to customize your experience and manage your account.</div>
        <p class="tw-mt-2 tw-mb-0">You can update preferences, security options, and more.</p>
        <div class="tw-flex tw-gap-2 tw-mt-4">
          <button type="button" bitButton buttonType="primary" (click)="nextTourStep()">Finish Tour</button>
          <button type="button" bitButton buttonType="secondary" (click)="skipTour()">Skip Tour</button>
        </div>
      </bit-popover>
      `,
  }),
};

export const MultipleSpotlights: Story = {
  render: () => ({
    props: {
      popover1Open: false,
      popover2Open: false,
      openBoth() {
        this.popover1Open = true;
        this.popover2Open = true;
      },
      closeBoth() {
        this.popover1Open = false;
        this.popover2Open = false;
      },
    },
    template: /*html*/ `
      <div class="tw-h-[600px] tw-mt-32">
        <div class="tw-mb-6 tw-flex tw-gap-2">
          <button
            type="button"
            bitButton
            buttonType="primary"
            (click)="openBoth()"
          >
            Open Both
          </button>
          <button
            type="button"
            bitButton
            buttonType="secondary"
            (click)="closeBoth()"
          >
            Close Both
          </button>
        </div>

        <div class="tw-grid tw-grid-cols-2 tw-gap-8">
          <!-- Popover 1 -->
          <div
            class="tw-p-8 tw-border tw-border-solid tw-border-border-base tw-rounded-lg tw-bg-bg-primary tw-text-center"
            [bitPopoverAnchorFor]="popover1"
            [(popoverOpen)]="popover1Open"
            [spotlight]="true"
            [position]="'below-center'"
          >
            <bit-icon name="bwi-star" class="tw-text-4xl tw-text-fg-brand tw-mb-3"></bit-icon>
            <h3 class="tw-text-base tw-font-semibold tw-mb-2">Feature 1</h3>
            <p class="tw-text-sm tw-text-fg-body-subtle tw-mb-0">First feature card</p>
          </div>

          <!-- Popover 2 -->
          <div
            class="tw-p-8 tw-border tw-border-solid tw-border-border-base tw-rounded-lg tw-bg-bg-primary tw-text-center"
            [bitPopoverAnchorFor]="popover2"
            [(popoverOpen)]="popover2Open"
            [spotlight]="true"
            [position]="'below-center'"
          >
            <bit-icon name="bwi-heart" class="tw-text-4xl tw-text-fg-brand tw-mb-3"></bit-icon>
            <h3 class="tw-text-base tw-font-semibold tw-mb-2">Feature 2</h3>
            <p class="tw-text-sm tw-text-fg-body-subtle tw-mb-0">Second feature card</p>
          </div>
        </div>
      </div>

      <!-- Popover 1 Content -->
      <bit-popover [title]="'Feature 1'" #popover1>
        <div>This is the first popover with spotlight.</div>
        <p class="tw-mt-2 tw-mb-0">All spotlight popovers are automatically grouped, so only one can be open at a time.</p>
        <div class="tw-flex tw-gap-2 tw-mt-4">
          <button type="button" bitButton buttonType="secondary" (click)="popover1Open = false">Close</button>
        </div>
      </bit-popover>

      <!-- Popover 2 Content -->
      <bit-popover [title]="'Feature 2'" #popover2>
        <div>This is the second popover with spotlight.</div>
        <p class="tw-mt-2 tw-mb-0">When you opened both, Feature 1 automatically closed because spotlight popovers are grouped.</p>
        <div class="tw-flex tw-gap-2 tw-mt-4">
          <button type="button" bitButton buttonType="secondary" (click)="popover2Open = false">Close</button>
        </div>
      </bit-popover>
      `,
  }),
};

export const SpotlightFollowsLayoutShift: Story = {
  decorators: [moduleMetadata({ imports: [BannerComponent] })],
  render: () => ({
    props: {
      bannerVisible: signal(false),
      toggleBanner() {
        this.bannerVisible.update((visible: boolean) => !visible);
      },
    },
    template: /*html*/ `
      <div class="tw-h-[600px] tw-mt-32">
        @if (bannerVisible()) {
          <bit-banner class="tw-block tw-mb-6">Banner above the anchor</bit-banner>
        }
        <div
          class="tw-p-8 tw-border tw-border-solid tw-border-border-base tw-rounded-lg tw-bg-bg-primary tw-text-center"
          [bitPopoverAnchorFor]="popover"
          [popoverOpen]="true"
          [spotlight]="true"
          [position]="'below-center'"
        >
          <h3 class="tw-text-base tw-font-semibold tw-mb-2">Anchor</h3>
          <p class="tw-text-sm tw-text-fg-body-subtle tw-mb-0">Moves when the banner toggles</p>
        </div>
      </div>

      <bit-popover [title]="'Layout shift'" #popover>
        <div>The spotlight and popover follow the anchor when it moves without resizing.</div>
        <div class="tw-flex tw-gap-2 tw-mt-4">
          <button type="button" bitButton buttonType="primary" (click)="toggleBanner()">Toggle banner</button>
        </div>
      </bit-popover>
      `,
  }),
};

export const OpenFromCode: Story = {
  decorators: [moduleMetadata({ imports: [OpenFromCodeComponent] })],
  render: () => ({
    template: `<demo-open-from-code />`,
  }),
};
