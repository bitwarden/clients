import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { applicationConfig, Meta, moduleMetadata, StoryObj } from "@storybook/angular";
import { NEVER, Observable, of } from "rxjs";
import { userEvent, within } from "storybook/test";

import { SecretView } from "@bitwarden/bit-sm";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DIALOG_DATA, DialogRef, ToastService } from "@bitwarden/components";

import { SecretDetailState } from "./secret-detail.service";
import { SecretViewDialogComponent } from "./secret-view-dialog.component";

const secret = Object.assign(new SecretView(), {
  id: "00000000-0000-4000-8000-000000000001",
  name: "EXAMPLE_API_TOKEN",
  value: "example-value-not-a-real-secret",
  note: "Placeholder note for the example service.",
});

function withSecret(secret$: Observable<SecretDetailState>) {
  return [
    moduleMetadata({
      providers: [
        { provide: DIALOG_DATA, useValue: { secret$ } },
        { provide: DialogRef, useValue: { close: () => {} } },
        { provide: PlatformUtilsService, useValue: { copyToClipboard: () => {} } },
        { provide: ToastService, useValue: { showToast: () => {} } },
      ],
    }),
  ];
}

export default {
  title: "Desktop/Secrets Manager/Secret View Dialog",
  component: SecretViewDialogComponent,
  decorators: [applicationConfig({ providers: [provideNoopAnimations()] })],
} as Meta<SecretViewDialogComponent>;

type Story = StoryObj<SecretViewDialogComponent>;

/** The value is masked until the user reveals it. */
export const Default: Story = { decorators: withSecret(of({ status: "loaded", secret })) };

export const Revealed: Story = {
  decorators: withSecret(of({ status: "loaded", secret })),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Toggle visibility" }));
  },
};

/** Notes are hidden when the secret has none. */
export const WithoutNotes: Story = {
  decorators: withSecret(
    of({ status: "loaded", secret: Object.assign(new SecretView(), secret, { note: "" }) }),
  ),
};

export const Loading: Story = { decorators: withSecret(NEVER) };

export const LoadFailed: Story = { decorators: withSecret(of({ status: "error" })) };
