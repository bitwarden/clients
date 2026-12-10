import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from "@angular/forms";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { Meta, StoryObj, moduleMetadata } from "@storybook/angular";

import { BackgroundLeftIllustration, BusinessWelcome } from "@bitwarden/assets/svg";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { BadgeModule } from "../../badge";
import { ButtonModule } from "../../button";
import { CardComponent } from "../../card";
import { FormFieldModule } from "../../form-field";
import { IconButtonModule } from "../../icon-button";
import { IconTileComponent } from "../../icon-tile";
import { InputModule } from "../../input";
import { SectionComponent, SectionHeaderComponent } from "../../section";
import { SvgComponent } from "../../svg";
import { TabsModule } from "../../tabs";
import { TypographyModule } from "../../typography";
import { I18nMockService } from "../../utils/i18n-mock.service";
import { DialogModule } from "../dialog.module";
import { DialogHeaderImageSize } from "../directives/dialog-header-image.directive";

import { DialogComponent } from "./dialog.component";

export default {
  title: "Component Library/Dialogs/Dialog",
  component: DialogComponent,
  decorators: [
    moduleMetadata({
      imports: [
        DialogModule,
        BadgeModule,
        ButtonModule,
        IconButtonModule,
        IconTileComponent,
        SvgComponent,
        TabsModule,
        NoopAnimationsModule,
        SectionComponent,
        SectionHeaderComponent,
        CardComponent,
        TypographyModule,
        FormsModule,
        ReactiveFormsModule,
        FormFieldModule,
        InputModule,
      ],
      providers: [
        {
          provide: I18nService,
          useFactory: () => {
            return new I18nMockService({
              back: "Back",
              close: "Close",
              loading: "Loading",
              more: "More",
            });
          },
        },
      ],
    }),
  ],
  args: {
    loading: false,
    dialogSize: "small",
    disableAnimations: true,
  },
  argTypes: {
    background: {
      options: ["alt", "default"],
      control: { type: "radio" },
      table: {
        defaultValue: "default",
      },
    },
    disableAnimations: {
      control: { type: "boolean" },
    },
  },
  parameters: {
    design: {
      type: "figma",
      url: "https://www.figma.com/design/Zt3YSeb6E6lebAffrNLa0h/Tailwind-Component-Library?node-id=16329-30495&t=b5tDKylm5sWm2yKo-4",
    },
  },
} as Meta;

type Story = StoryObj<DialogComponent & { title: string }>;

export const Default: Story = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <bit-dialog [dialogSize]="dialogSize" [title]="title" [subtitle]="subtitle" [loading]="loading" [disableAnimations]="disableAnimations">
        <ng-container bitDialogHeaderEnd>
          <span bitBadge variant="success">Foobar</span>
        </ng-container>

        <ng-container bitDialogContent>Dialog body text goes here.</ng-container>
        <ng-container bitDialogFooter>
          <button type="button" bitButton buttonType="primary" [disabled]="loading">Save</button>
          <button type="button" bitButton buttonType="secondary" [disabled]="loading">Cancel</button>
          <button
            type="button"
            [disabled]="loading"
            class="tw-ms-auto"
            bitIconButton="bwi-trash"
            buttonType="dangerGhost"
            size="default"
            label="Delete"></button>
        </ng-container>
      </bit-dialog>
    `,
  }),
  args: {
    dialogSize: "default",
    title: "Default",
    subtitle: "Subtitle",
  },
};

export const Small: Story = {
  ...Default,
  args: {
    dialogSize: "small",
    title: "Small",
  },
};

export const LongTitle: Story = {
  ...Default,
  args: {
    dialogSize: "small",
    title: "Incredibly_Super_Long_Title_That_Should_Be_Truncated",
    subtitle: "Incredibly_Super_Long_Subtitle_That_Should_Also_Be_Truncated_After_Two_Lines",
  },
};

export const LongTitleSentence: Story = {
  ...Default,
  args: {
    dialogSize: "small",
    title: "Very Long Sentence That Should Be Truncated After Two Lines",
    subtitle: "A long subtitle sentence that should also be truncated after two lines of text",
  },
};

export const Large: Story = {
  ...Default,
  args: {
    dialogSize: "large",
    title: "Large",
  },
};

export const Loading: Story = {
  ...Default,
  args: {
    dialogSize: "large",
    loading: true,
    title: "Loading",
  },
};

export const ScrollingContent: Story = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <bit-dialog title="Scrolling Example" [background]="background" [dialogSize]="dialogSize" [loading]="loading" [disableAnimations]="disableAnimations">
        <span bitDialogContent>
          Dialog body text goes here.<br />
          <ng-container *ngFor="let _ of [].constructor(100)">
            repeating lines of characters <br />
          </ng-container>
          end of sequence!
        </span>
        <ng-container bitDialogFooter>
          <button type="button" bitButton buttonType="primary" [disabled]="loading">Save</button>
          <button type="button" bitButton buttonType="secondary" [disabled]="loading">Cancel</button>
        </ng-container>
      </bit-dialog>
    `,
  }),
  args: {
    dialogSize: "small",
    disableAnimations: true,
  },
};

export const TabContent: Story = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <bit-dialog title="Tab Content Example" [background]="background" [dialogSize]="dialogSize" [disableAnimations]="disableAnimations">
        <span bitDialogContent>
          <bit-tab-group>
              <bit-tab label="First Tab">
                @for (i of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20]; track i) {
                  <p bitTypography="body1">First Tab Content {{ i }}</p>
                }
              </bit-tab>
              <bit-tab label="Second Tab">Second Tab Content</bit-tab>
              <bit-tab label="Third Tab">Third Tab Content</bit-tab>
          </bit-tab-group>
        </span>
        <ng-container bitDialogFooter>
          <button type="button" bitButton buttonType="primary" [disabled]="loading">Save</button>
          <button type="button" bitButton buttonType="secondary" [disabled]="loading">Cancel</button>
        </ng-container>
      </bit-dialog>
    `,
  }),
  args: {
    dialogSize: "large",
    disableAnimations: true,
  },
  parameters: {
    docs: {
      storyDescription: `An example of using the \`bitTabGroup\` component within the Dialog.`,
    },
  },
};

export const WithCards: Story = {
  render: (args) => ({
    props: {
      formObj: new FormGroup({
        name: new FormControl(""),
      }),
      ...args,
    },
    template: /*html*/ `
      <form [formGroup]="formObj" bit-dialog [dialogSize]="dialogSize" [background]="background" [title]="title" [subtitle]="subtitle" [loading]="loading" [disableAnimations]="disableAnimations">
        <ng-container bitDialogContent>
          <bit-section>
            <bit-section-header>
              <h2 bitTypography="h6">
                Foo
              </h2>
              <button type="button" label="Favorite" bitIconButton="bwi-star" size="small" slot="end"></button>
            </bit-section-header>
            <bit-card>
              <bit-form-field>
                <bit-label>Label</bit-label>
                <input bitInput formControlName="name" />
                <bit-hint>Optional Hint</bit-hint>
              </bit-form-field>
              <bit-form-field disableMargin>
                <bit-label>Label</bit-label>
                <input bitInput formControlName="name" />
                <bit-hint>Optional Hint</bit-hint>
              </bit-form-field>
            </bit-card>
          </bit-section>
          <bit-section>
            <bit-section-header>
              <h2 bitTypography="h6">
                Bar
              </h2>
              <button label="Favorite" type="button" bitIconButton="bwi-star" size="small" slot="end"></button>
            </bit-section-header>
            <bit-card>
              <bit-form-field>
                <bit-label>Label</bit-label>
                <input bitInput formControlName="name" />
                <bit-hint>Optional Hint</bit-hint>
              </bit-form-field>
              <bit-form-field disableMargin>
                <bit-label>Label</bit-label>
                <input bitInput formControlName="name" />
                <bit-hint>Optional Hint</bit-hint>
              </bit-form-field>
            </bit-card>
          </bit-section>
        </ng-container>
        <ng-container bitDialogFooter>
          <button type="submit" bitButton buttonType="primary" [disabled]="loading">Save</button>
          <button type="button" bitButton buttonType="secondary" [disabled]="loading">Cancel</button>
          <button
            type="button"
            [disabled]="loading"
            class="tw-ms-auto"
            bitIconButton="bwi-trash"
            buttonType="dangerGhost"
            size="default"
            label="Delete"></button>
        </ng-container>
      </form>
    `,
  }),
  args: {
    dialogSize: "default",
    title: "Default",
    subtitle: "Subtitle",
    background: "alt",
    disableAnimations: true,
  },
};

export const WithoutFooter: Story = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <bit-dialog [dialogSize]="dialogSize" [title]="title" [subtitle]="subtitle" [loading]="loading" [disableAnimations]="disableAnimations" background="alt">
        <ng-container bitDialogContent>Dialog body text goes here.</ng-container>
      </bit-dialog>
    `,
  }),
  args: {
    dialogSize: "default",
    title: "Without Footer",
  },
};

export const HeaderEnd: Story = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <bit-dialog
        [dialogSize]="dialogSize"
        [title]="title"
        [subtitle]="subtitle"
        [loading]="loading"
        [disableAnimations]="disableAnimations">

        <ng-container bitDialogHeaderEnd>
          <span bitBadge>Archived</span>
        </ng-container>

        <ng-container bitDialogContent>Dialog body text goes here.</ng-container>
        <ng-container bitDialogFooter>
          <button type="button" bitButton buttonType="primary" [disabled]="loading">Save</button>
          <button type="button" bitButton buttonType="secondary" [disabled]="loading">Cancel</button>
          <button
            type="button"
            [disabled]="loading"
            class="tw-ms-auto"
            bitIconButton="bwi-trash"
            buttonType="dangerGhost"
            size="default"
            label="Delete"></button>
        </ng-container>
      </bit-dialog>
    `,
  }),
  args: {
    dialogSize: "small",
    title: "Very Long Title That Should Be Truncated After Two Lines To Test Header End Slot",
    subtitle: "Subtitle",
  },
};

type HeaderStartStory = StoryObj<
  DialogComponent & { title: string; backButton: boolean; iconTile: boolean }
>;

const HeaderStartTemplate: HeaderStartStory = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <bit-dialog
        [dialogSize]="dialogSize"
        [title]="title"
        [subtitle]="subtitle"
        [disableAnimations]="disableAnimations">
        @if (backButton) {
          <button
            slot="start"
            type="button"
            bitIconButton="bwi-angle-left"
            buttonType="primaryGhost"
            label="Back"></button>
        }
        @if (iconTile) {
          <bit-icon-tile slot="start" icon="bwi-clock" />
        }
        <ng-container bitDialogHeaderEnd>
          <span bitBadge variant="success">On</span>
        </ng-container>
        <ng-container bitDialogContent>Dialog body text goes here.</ng-container>
      </bit-dialog>
    `,
  }),
  args: {
    dialogSize: "default",
    title: "Heading",
    subtitle: "Some helper text here",
  },
};

export const IconTile: HeaderStartStory = {
  ...HeaderStartTemplate,
  args: { ...HeaderStartTemplate.args, iconTile: true },
};

export const IconTileWithoutSubtitle: HeaderStartStory = {
  ...HeaderStartTemplate,
  args: { ...IconTile.args, subtitle: undefined },
};

export const BackButton: HeaderStartStory = {
  ...HeaderStartTemplate,
  args: { ...HeaderStartTemplate.args, backButton: true },
};

export const BackButtonAndIconTile: HeaderStartStory = {
  ...HeaderStartTemplate,
  args: { ...HeaderStartTemplate.args, backButton: true, iconTile: true },
};

type ImageHeaderStory = StoryObj<DialogComponent & { imageSize: DialogHeaderImageSize }>;

export const ImageHeader: ImageHeaderStory = {
  render: (args) => ({
    props: args,
    template: /*html*/ `
      <bit-dialog [dialogSize]="dialogSize" [disableAnimations]="disableAnimations">
        <img [bitDialogHeaderImage]="imageSize" src="/new-experience/new-experience.light.png" alt="" />
        <div bitDialogContent>
          <h2 bitDialogTitleContainer bitTypography="h3">Welcome to Bitwarden</h2>
          <p bitTypography="body1" class="tw-mb-0">Dialog body text goes here.</p>
        </div>
        <ng-container bitDialogFooter>
          <button type="button" bitButton buttonType="primary">Get started</button>
        </ng-container>
      </bit-dialog>
    `,
  }),
  args: {
    dialogSize: "default",
    imageSize: "short",
  },
};

export const ImageHeaderTall: ImageHeaderStory = {
  ...ImageHeader,
  args: { ...ImageHeader.args, imageSize: "tall" },
};

export const ImageHeaderSvg: ImageHeaderStory = {
  render: (args) => ({
    props: { ...args, illustration: BackgroundLeftIllustration },
    template: /*html*/ `
      <bit-dialog [dialogSize]="dialogSize" [disableAnimations]="disableAnimations">
        <bit-svg [bitDialogHeaderImage]="imageSize" [content]="illustration" />
        <div bitDialogContent>
          <h2 bitDialogTitleContainer bitTypography="h3">Welcome to Bitwarden</h2>
          <p bitTypography="body1" class="tw-mb-0">Dialog body text goes here.</p>
        </div>
      </bit-dialog>
    `,
  }),
  args: { ...ImageHeader.args },
};

export const ImageHeaderCustomContent: Story = {
  render: (args) => ({
    props: { ...args, illustration: BusinessWelcome },
    template: /*html*/ `
      <bit-dialog [dialogSize]="dialogSize" [disableAnimations]="disableAnimations">
        <div bitDialogHeaderImage class="tw-flex tw-items-center tw-justify-center tw-bg-bg-accent-primary-soft">
          <bit-svg [content]="illustration" class="tw-w-24" />
        </div>
        <div bitDialogContent>
          <h2 bitDialogTitleContainer bitTypography="h3">Your free trial has ended</h2>
          <p bitTypography="body1" class="tw-mb-0">Dialog body text goes here.</p>
        </div>
      </bit-dialog>
    `,
  }),
  args: {
    dialogSize: "default",
  },
};
