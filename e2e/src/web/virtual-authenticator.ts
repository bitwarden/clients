/**
 * A software authenticator attached to the browser through the WebDriver WebAuthn extension.
 * It answers `navigator.credentials` calls without prompts, and supports the PRF extension the
 * vault needs to derive its encryption key. Chrome only.
 */
export class VirtualAuthenticator {
  private constructor(
    private driver: WebdriverIO.Browser,
    private id: string,
  ) {}

  static async attach(driver: WebdriverIO.Browser): Promise<VirtualAuthenticator> {
    // Resident keys: login with passkey asks for a discoverable credential, without an email.
    const id = await driver.addVirtualAuthenticator("ctap2", "internal", true, true, true, true, [
      "prf",
    ]);

    return new VirtualAuthenticator(driver, id);
  }

  async detach() {
    await this.driver.removeVirtualAuthenticator(this.id);
  }
}
