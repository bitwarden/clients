import { Locator, Page } from "@playwright/test";

const PASSWORD_TOGGLE = "toggle-password";
const REVEALED_PASSWORD = "login-password-color";

/** A login item opened from the web vault. */
export class VaultItem {
  /** Holds the password twice: once a character at a time, and once for screen readers. */
  readonly revealedPassword: Locator;

  constructor(
    private readonly page: Page,
    private readonly cipherId: string,
  ) {
    this.revealedPassword = page.getByTestId(REVEALED_PASSWORD);
  }

  /** Opens the item through the vault's deep link; neither vault layout's row has a test id. */
  async open() {
    await this.page.goto(`/#/vault?itemId=${this.cipherId}`);
  }

  async revealPassword() {
    await this.page.getByTestId(PASSWORD_TOGGLE).click();
  }
}
