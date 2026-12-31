// This test skips all the initialization of the background script and just
// focuses on making sure we don't accidentally delete the initialization of
// background vault syncing. This has happened before!
describe("MainBackground sync task scheduling", () => {
  it("includes code to schedule the sync interval task", () => {
    // Get the bootstrap method source code as string
    const { default: MainBackground } = jest.requireActual("./main.background");
    const bootstrapSource = MainBackground.prototype.bootstrap.toString();

    // Check that the source includes the critical sync interval scheduling code
    expect(bootstrapSource).toContain("this.backgroundSyncService.init();");
  });
});

describe("MainBackground vault timeout notice", () => {
  it("records a lock through the lock service's on-lock hook", () => {
    const { default: MainBackground } = jest.requireActual("./main.background");
    const source = MainBackground.toString();

    expect(source).toContain("this.lockService.registerOnLockAction(");
    expect(source).toContain("this.vaultTimeoutNoticeService.recordLock(");
  });

  // A timeout logout must be recorded before the account switch changes who is active, and before
  // anything in logout that can throw, or the popup has nothing to show when it next opens.
  it("records a logout before uploading events and before switching accounts", () => {
    const { default: MainBackground } = jest.requireActual("./main.background");
    const logoutSource = MainBackground.prototype.logout.toString();

    const record = logoutSource.indexOf("vaultTimeoutNoticeService.recordLogout(");
    expect(record).toBeGreaterThan(-1);
    expect(record).toBeLessThan(logoutSource.indexOf("uploadEvents("));
    expect(record).toBeLessThan(logoutSource.indexOf("switchAccount("));
  });
});
