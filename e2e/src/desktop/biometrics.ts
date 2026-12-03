import { browser } from "@wdio/globals";

import { automationDriver, RemoteCapability } from "../automation-driver";
import { poll } from "../poll";

export const BiometricRequestType = Object.freeze({
  Authenticate: "authenticate",
  Unlock: "unlock",
} as const);
export type BiometricRequestType = (typeof BiometricRequestType)[keyof typeof BiometricRequestType];

export type BiometricRequest = { id: string; type: BiometricRequestType; userId?: string };

const AUTOMATION_BIOMETRICS_ENV = "USE_AUTOMATION_BIOMETRICS";
const CAPABILITY = "biometrics";
const STATE_CAPABILITY = "state";
const REQUEST_TIMEOUT_MS = 15_000;
const ENROLL_TIMEOUT_MS = 15_000;

// `BiometricsStatus.Available` (libs/key-management): for a user, the key is stored.
const STATUS_AVAILABLE = 0;
// `ACCOUNT_ACTIVE_ACCOUNT_ID` (libs/common/src/auth/services/account.service.ts).
const ACTIVE_ACCOUNT_ID = { stateName: "account", key: "activeAccountId" };

// Test-side shapes of `BiometricsCapability` and `StateCapability` (libs/automation-driver).
type BiometricsCapability = {
  setStatus(status: number): Promise<void>;
  listPending(): Promise<BiometricRequest[]>;
  approve(id?: string): Promise<void>;
  deny(id?: string): Promise<void>;
};
type StateCapability = {
  readGlobal(address: typeof ACTIVE_ACCOUNT_ID): Promise<unknown>;
};

/**
 * Drives the fake biometrics through the renderer's automation driver
 * (libs/automation-driver/src/capabilities/biometrics.ts). Every biometric prompt the app
 * raises waits in the fake until it is approved or denied here.
 */
export class Biometrics {
  private biometrics: RemoteCapability<BiometricsCapability>;
  private state: RemoteCapability<StateCapability>;

  constructor(private driver: WebdriverIO.Browser) {
    this.biometrics = automationDriver(driver, CAPABILITY);
    this.state = automationDriver(driver, STATE_CAPABILITY);
  }

  /** Sets the reported `BiometricsStatus` (libs/key-management), e.g. 0 for Available. */
  async setStatus(status: number) {
    await this.biometrics.setStatus(status);
  }

  async listPending(): Promise<BiometricRequest[]> {
    return this.biometrics.listPending();
  }

  /** Approves the request with `id`, or every pending request. */
  async approve(id?: string) {
    await this.biometrics.approve(id);
  }

  /** Denies the request with `id`, or every pending request. */
  async deny(id?: string) {
    await this.biometrics.deny(id);
  }

  /**
   * Waits until the active user's key is stored. The settings toggle checks at once, but
   * enrolling finishes asynchronously; locking before that makes it fail silently.
   */
  async waitUntilEnrolled() {
    const userId = await this.state.readGlobal(ACTIVE_ACCOUNT_ID);

    await poll(
      () =>
        this.driver.execute(
          (id) => (window as any).ipc.keyManagement.biometric.getBiometricsStatusForUser(id),
          userId,
        ),
      (status) => status === STATUS_AVAILABLE,
      { timeout: ENROLL_TIMEOUT_MS, message: "biometric enrollment to complete" },
    );
  }

  /** Waits for the app to raise a prompt of `type`, then approves it, like a user touching the sensor. */
  async approveNext(type: BiometricRequestType) {
    const request = await poll(
      async () => (await this.listPending()).find((pending) => pending.type === type),
      (pending) => pending != null,
      { timeout: REQUEST_TIMEOUT_MS, message: `a ${type} biometric request` },
    );

    await this.approve(request!.id);
  }
}

/**
 * The {@link Biometrics} of the app window. The fake itself is switched on by the environment the
 * app starts with, which wdio.desktop.conf.ts sets for this spec; without it the suite fails
 * up front instead of waiting for prompts that never come.
 */
export function useBiometrics(driver: WebdriverIO.Browser = browser): Biometrics {
  before(() => {
    if (!process.env[AUTOMATION_BIOMETRICS_ENV]) {
      throw new Error(`Add this spec to DESKTOP_SPEC_ENV to set ${AUTOMATION_BIOMETRICS_ENV}.`);
    }
  });

  return new Biometrics(driver);
}
