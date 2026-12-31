import { signal } from "@angular/core";
import { Meta, StoryObj, moduleMetadata } from "@storybook/angular";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import {
  OnePasswordInlineAuthUi,
  OnePasswordInlineScreen,
} from "./direct/onepassword/onepassword-inline-auth-ui";
import { ImportControlsOnePasswordLoginComponent } from "./import-controls-onepassword-login.component";

const storyFor = (stage: OnePasswordInlineScreen): Story => ({ args: { stage } });

export default {
  title: "Tools/Import/Controls/1Password login",
  component: ImportControlsOnePasswordLoginComponent,
  decorators: [
    moduleMetadata({
      providers: [
        // The card only registers how to answer; nothing is running to talk to.
        {
          provide: OnePasswordInlineAuthUi,
          useValue: { registerAnswerer: (): void => undefined, busy: signal(false) },
        },
        {
          provide: I18nService,
          useFactory: () =>
            new I18nMockService({
              // Resolved by every field and the spinner components themselves.
              required: "required",
              loading: "Loading",
              toggleVisibility: "Toggle visibility",
              inputRequired: "This field is required.",
              secretKey: "Secret key",
              password: "Password",
              verificationCode: "Verification code",
              secretKeyIsRequired: "Secret key is required.",
              passwordIsRequired: "Password is required.",
              enterValidSecretKey: "Enter a valid secret key.",
              verificationCodeRequired: "Verification code is required.",
              enterValidVerificationCode: "Enter a valid verification code.",
              onePasswordSsoCodeDidNotWork:
                "That code didn't work. Check your other device for a new one.",
              onePasswordSsoLogInTitle: "Log in with SSO",
              onePasswordSsoSwitchToSignInPage:
                "Switch to the SSO sign-in page to finish importing into Bitwarden.",
            }),
        },
      ],
    }),
  ],
} as Meta<ImportControlsOnePasswordLoginComponent>;

type Story = StoryObj<ImportControlsOnePasswordLoginComponent>;

/** Figma 5531:78763: both fields masked, each with its own show/hide toggle. */
export const SecretKeyAndPassword: Story = storyFor({ kind: "credentials", secretKey: "" });

/** 1Password refused the Secret Key: it stays in the field and shows "Enter a valid secret key." */
export const SecretKeyRefused: Story = storyFor({
  kind: "credentials",
  secretKey: "A3-AAAAAA-AAAAAAAAAAAAAAAAAAAAAAAAAA",
  rejection: { field: "secretKey", message: "Enter a valid secret key." },
});

/** Figma 5531:78775: the two-step verification code. */
export const VerificationCode: Story = storyFor({ kind: "code", previousCodeRejected: false });

/** 1Password refused the code: the field shows "Enter a valid verification code." */
export const VerificationCodeRefused: Story = storyFor({
  kind: "code",
  previousCodeRejected: true,
});

/** Not in Figma. The identity provider's sign-in is open in another window. */
export const SsoSignIn: Story = storyFor({ kind: "ssoLogin" });

/** Not in Figma. The code another signed-in device shows to approve this one. */
export const DeviceApprovalCode: Story = storyFor({ kind: "ssoCode", previousCodeRejected: false });

/** Not in Figma. The other device showed a new code after a wrong one. */
export const DeviceApprovalCodeRefused: Story = storyFor({
  kind: "ssoCode",
  previousCodeRejected: true,
});
