import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DesktopSettings } from "../../src/desktop/settings";
import { expect, SshRequestOrigin, test } from "../../src/desktop/ssh-agent";
import { disableFlags, FeatureFlag } from "../../src/feature-flags";
import { LoginPage } from "../../src/login";
import { isSupportedBySsh, prepareKeys, SshKey, SshKeyType } from "../../src/ssh/keys";
import { SshClient } from "../../src/ssh/ssh-client";
import { SshServer } from "../../src/ssh/ssh-server";

/**
 * Test the desktop SSH agent with a real openssh server.
 */

const VAULT_URL = /#\/vault/;
// ssh exits 255 when it cannot log in, e.g. because the agent refused to sign.
const SSH_LOGIN_FAILED = 255;
const SIGNED_CONTENTS = "signed by the Bitwarden SSH agent\n";
const KEY_TYPES = Object.values(SshKeyType);
// The types ssh can use. The others are skipped, because ssh cannot even list them.
const USABLE_KEY_TYPES = KEY_TYPES.filter(isSupportedBySsh);
const SKIP_REASON = "The installed OpenSSH does not support this key type";

let dir: string;
// One server per host key type, started on first use.
const servers = new Map<SshKeyType, SshServer>();
let keys: Map<SshKeyType, SshKey>;
let ssh: SshClient;

test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "bw-ssh-e2e-"));
});

test.afterAll(() => {
  servers.forEach((server) => server.stop());
  rmSync(dir, { recursive: true, force: true });
});

test.beforeEach(async ({ app, window, agentSocket }) => {
  // The redesigned vault's onboarding opens dialogs after login, over or under approvals.
  await disableFlags(window, [FeatureFlag.VFO1Foundation]);

  const login = new LoginPage(window);
  await login.logIn();
  await login.waitForVault(VAULT_URL);

  const settings = new DesktopSettings(app, window);
  await settings.open();
  await settings.enableSshAgent();
  await settings.close();

  // The agent starts and loads the vault's keys asynchronously after the setting is saved.
  await expect
    .poll(
      async () => {
        keys = prepareKeys((await SshClient.listAgentKeys(agentSocket)).stdout, dir);
        return keys.size;
      },
      {
        message:
          "The test account needs an ED25519, an ECDSA P-256, P-384 and P-521, an RSA and an ML-DSA-44 + Ed25519 SSH key",
      },
    )
    .toBe(USABLE_KEY_TYPES.length);

  ssh = new SshClient(dir, agentSocket, await serverWith(SshKeyType.Ed25519));
});

const keyOf = (type: SshKeyType) => keys.get(type)!;

/** The server with a `hostKeyType` host key, trusting the keys the account's vault holds. */
async function serverWith(hostKeyType: SshKeyType): Promise<SshServer> {
  const existing = servers.get(hostKeyType);
  if (existing != null) {
    return existing;
  }

  const server = await SshServer.start(dir, [...keys.values()], hostKeyType);
  servers.set(hostKeyType, server);
  return server;
}

for (const type of KEY_TYPES) {
  test.describe(type, () => {
    test.skip(!USABLE_KEY_TYPES.includes(type), SKIP_REASON);

    test("authenticates to an ssh server", async ({ approval }) => {
      const key = keyOf(type);

      // When ssh logs in with the key, and the user authorizes it
      const login = ssh.login(key);
      await approval.authorize(key, SshRequestOrigin.Local);

      // Then the server accepts the agent's signature
      const result = await login;
      expect(result.code, result.stderr).toBe(0);
    });

    test("signs a file", async ({ approval }) => {
      const key = keyOf(type);
      const file = join(dir, `signed-${type}.txt`);
      writeFileSync(file, SIGNED_CONTENTS);

      // When ssh-keygen signs a file with the key, and the user authorizes it
      const sign = ssh.signFile(key, file);
      await approval.authorize(key, SshRequestOrigin.Local);
      const signed = await sign;
      expect(signed.code, signed.stderr).toBe(0);

      // Then the signature verifies against the key
      const verified = await ssh.verifyFile(key, file, SIGNED_CONTENTS);
      expect(verified.code, verified.stderr).toBe(0);
    });

    test("authenticates through a forwarded agent", async ({ approval }) => {
      const key = keyOf(type);

      // When ssh logs in with agent forwarding, and from there logs in again
      const login = ssh.loginForwarded(key);

      // Then the user authorizes the first login, and the second as forwarded
      await approval.authorize(key, SshRequestOrigin.Local);
      await approval.authorize(key, SshRequestOrigin.Forwarded);

      const result = await login;
      expect(result.code, result.stderr).toBe(0);
    });
  });
}

// The agent parses the server's host key from each session bind, so every host key type
// must work, for a direct and a forwarded login.
for (const hostKeyType of KEY_TYPES) {
  test.describe(`${hostKeyType} host key`, () => {
    test.skip(!USABLE_KEY_TYPES.includes(hostKeyType), SKIP_REASON);

    test("authenticates through a forwarded agent", async ({ approval, agentSocket }) => {
      const key = keyOf(SshKeyType.Ed25519);
      const client = new SshClient(dir, agentSocket, await serverWith(hostKeyType));

      // When ssh logs in with agent forwarding, and from there logs in again
      const login = client.loginForwarded(key);

      // Then the user authorizes the first login, and the second as forwarded
      await approval.authorize(key, SshRequestOrigin.Local);
      await approval.authorize(key, SshRequestOrigin.Forwarded);

      const result = await login;
      expect(result.code, result.stderr).toBe(0);
    });
  });
}

test("refuses to authenticate when the user denies the request", async ({ approval }) => {
  const key = keyOf(SshKeyType.Ed25519);

  // When ssh logs in with the key, and the user denies it
  const login = ssh.login(key);
  await approval.deny(key, SshRequestOrigin.Local);

  // Then the server never sees a signature
  const result = await login;
  expect(result.code).toBe(SSH_LOGIN_FAILED);
});
