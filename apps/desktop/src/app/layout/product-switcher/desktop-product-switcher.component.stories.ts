import { ChangeDetectionStrategy, Component, importProvidersFrom } from "@angular/core";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { RouterModule } from "@angular/router";
import { applicationConfig, Decorator, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { of } from "rxjs";
import { userEvent, within } from "storybook/test";

import { PasswordManagerLogo } from "@bitwarden/assets/svg";
import {
  LayoutComponent,
  NavigationModule,
  StorybookGlobalStateProvider,
} from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";

import {
  DESKTOP_PRODUCTS,
  DesktopProduct,
  DesktopProductSwitcherComponent,
} from "./desktop-product-switcher.component";

@Component({
  selector: "story-content",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StoryContentComponent {}

const secretsManager: DesktopProduct = {
  name: "secretsManager",
  icon: "bwi-cli",
  route: "/secrets-manager",
};

/** Routes the story's hash so the switcher reads that product as active. */
const atRoute =
  (hash: string): Decorator =>
  (story) => {
    window.location.hash = hash;
    return story();
  };

export default {
  title: "Desktop/Layout/Product Switcher",
  component: DesktopProductSwitcherComponent,
  decorators: [
    moduleMetadata({
      imports: [LayoutComponent, NavigationModule],
      providers: [{ provide: DESKTOP_PRODUCTS, useValue: of([secretsManager]) }],
    }),
    applicationConfig({
      providers: [
        provideNoopAnimations(),
        importProvidersFrom(
          RouterModule.forRoot([{ path: "**", component: StoryContentComponent }], {
            useHash: true,
          }),
        ),
        { provide: GlobalStateProvider, useClass: StorybookGlobalStateProvider },
      ],
    }),
  ],
  render: () => ({
    props: { logo: PasswordManagerLogo },
    template: `
      <bit-layout>
        <bit-side-nav>
          <bit-nav-logo [openIcon]="logo" route="." label="Bitwarden"></bit-nav-logo>
          <ng-container slot="product-switcher"><app-product-switcher /></ng-container>
          <bit-nav-item text="All items" icon="bwi-list"></bit-nav-item>
        </bit-side-nav>
        <router-outlet></router-outlet>
      </bit-layout>
    `,
  }),
} as Meta<DesktopProductSwitcherComponent>;

type Story = StoryObj<DesktopProductSwitcherComponent>;

export const PasswordManager: Story = { decorators: [atRoute("#/vault")] };

export const SecretsManager: Story = { decorators: [atRoute("#/secrets-manager")] };

export const MenuOpen: Story = {
  decorators: [atRoute("#/vault")],
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Switch products" }));
  },
};
