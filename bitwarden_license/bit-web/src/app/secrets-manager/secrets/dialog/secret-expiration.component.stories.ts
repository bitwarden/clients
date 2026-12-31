import { importProvidersFrom } from "@angular/core";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { PreloadedEnglishI18nModule } from "@bitwarden/web-vault/app/core/tests";

import { SecretExpirationComponent } from "./secret-expiration.component";

const DAY = 24 * 60 * 60 * 1000;

/** `savedDate` is the date already on the secret when the dialog opens, if any. */
function render(savedDate: string | null) {
  return () => ({
    // Named so it cannot collide with a field of the component itself.
    props: { hostControl: new FormControl<string | null>(savedDate) },
    template: `
      <div class="tw-max-w-md">
        <sm-secret-expiration [formControl]="hostControl" [touched]="hostControl.touched" />
        <p class="tw-text-muted tw-text-sm">
          Sent to the server: <code data-testid="host-value">{{ hostControl.value ?? "null" }}</code>
          (valid: <span data-testid="host-valid">{{ hostControl.valid }}</span>)
        </p>
      </div>
    `,
  });
}

export default {
  title: "Web/Secrets Manager/Secret Expiration",
  component: SecretExpirationComponent,
  decorators: [
    applicationConfig({ providers: [importProvidersFrom(PreloadedEnglishI18nModule)] }),
    moduleMetadata({ imports: [ReactiveFormsModule, SecretExpirationComponent] }),
  ],
} as Meta<SecretExpirationComponent>;

type Story = StoryObj<SecretExpirationComponent>;

/** A new secret, or one that never expires. */
export const NoExpiration: Story = { render: render(null) };

/** Editing a secret that expires in 45 days. */
export const SavedDate: Story = {
  render: render(new Date(Date.now() + 45 * DAY).toISOString()),
};

/** Editing a secret that expired 10 days ago. The form stays valid until the date is changed. */
export const Expired: Story = {
  render: render(new Date(Date.now() - 10 * DAY).toISOString()),
};
