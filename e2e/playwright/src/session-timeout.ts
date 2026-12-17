import { Page } from "@playwright/test";

import { automationDriver } from "./automation-driver";

// Test-side shape of `ActivityCapability` (libs/automation-driver).
type ActivityCapability = {
  list(): Promise<Record<string, number>>;
  set(userId: string, activeAt: number): Promise<void>;
};

// Test-side shape of `VaultTimeoutCapability` (libs/automation-driver).
type VaultTimeoutCapability = {
  set(userId: string, timeout: VaultTimeout): Promise<void>;
  setAction(userId: string, action: VaultTimeoutAction): Promise<void>;
  inject_system_event(event: SystemEvent): Promise<void>;
};

/** Minutes without activity, or one of the named timeouts in `VaultTimeoutStringType`. */
export type VaultTimeout = number | "never" | "onRestart" | "onLocked" | "onSleep" | "onIdle";

export type VaultTimeoutAction = "lock" | "logOut";

/** Operating system events, by the command name desktop's main process sends. */
export const SystemEvent = Object.freeze({
  Lock: "systemLocked",
  Sleep: "systemSuspended",
  Idle: "systemIdle",
} as const);
export type SystemEvent = (typeof SystemEvent)[keyof typeof SystemEvent];

// Test-side shape of the part of `LockCapability` (libs/automation-driver) used to find a user id.
type LockCapability = {
  listUsers(): Promise<{ userId: string; email: string }[]>;
};

async function userIdOf(page: Page, email: string): Promise<string> {
  const users = await automationDriver<LockCapability>(page, "lock").listUsers();
  const user = users.find((candidate) => candidate.email === email);

  if (user == null) {
    throw new Error(`The client holds no account for ${email}.`);
  }

  return user.userId;
}

/** Last activity of `email` in the client `page` belongs to, in milliseconds since the Unix epoch. */
export async function getLastActivityForUser(
  page: Page,
  email: string,
): Promise<number | undefined> {
  const userId = await userIdOf(page, email);
  const activity = await automationDriver<ActivityCapability>(page, "activity").list();

  return activity[userId];
}

/** Sets the last activity of `email` in the client `page` belongs to. */
export async function setLastActivityForUser(page: Page, email: string, activeAt: number) {
  const userId = await userIdOf(page, email);
  await automationDriver<ActivityCapability>(page, "activity").set(userId, activeAt);
}

/** Sets the session timeout of `email` in the client `page` belongs to. */
export async function setVaultTimeout(page: Page, email: string, timeout: VaultTimeout) {
  const userId = await userIdOf(page, email);
  await automationDriver<VaultTimeoutCapability>(page, "vaultTimeout").set(userId, timeout);
}

/** Sets what the session timeout of `email` does in the client `page` belongs to. */
export async function setVaultTimeoutAction(page: Page, email: string, action: VaultTimeoutAction) {
  const userId = await userIdOf(page, email);
  await automationDriver<VaultTimeoutCapability>(page, "vaultTimeout").setAction(userId, action);
}

/** Reports an operating system event to the client `page` belongs to. */
export async function emitSystemEvent(page: Page, event: SystemEvent) {
  await automationDriver<VaultTimeoutCapability>(page, "vaultTimeout").inject_system_event(event);
}
