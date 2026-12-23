export type PremiumUpgradeNudgeImage = "totp";

export interface PremiumUpgradeNudgeOptions {
  titleKey: string;
  descriptionKey: string;
  unlockedFeatureKeys?: string[];
  image?: PremiumUpgradeNudgeImage;
  checkoutFeatureNameKey?: string; // read only by the external-checkout service; web ignores it
  /**
   * Lets a backdrop click or Escape close the nudge on the browser extension, where it is
   * otherwise closable only through its buttons. Other clients always allow it.
   */
  closeOnBackdropClick?: boolean;
}

export abstract class PremiumUpgradeNudgeService {
  /**
   * Determines if the user has a Premium subscription or should be shown an upgrade nudge.
   * @param options The options for the premium upgrade nudge.
   * @returns A promise that resolves to true if the user has Premium, false if the nudge is shown.
   */
  abstract hasPremiumOrShowUpgradeNudge(
    options: PremiumUpgradeNudgeOptions,
    onDismissed?: () => void,
  ): Promise<boolean>;

  /**
   * Starts the Premium upgrade straight away, without showing the nudge first. For a surface
   * that already explains the upgrade and gives its own call to action, such as a locked page's
   * upgrade button. Callers only offer it to users without Premium.
   * @param checkoutFeatureNameKey The i18n key naming the feature being unlocked, used by the
   * external-checkout service to describe a pending upgrade; web ignores it.
   */
  abstract openPremiumCheckout(checkoutFeatureNameKey?: string): Promise<void>;
}
