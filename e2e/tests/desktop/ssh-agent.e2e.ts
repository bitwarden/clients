import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { browser, expect } from "@wdio/globals";

import { useDesktop } from "../../src/desktop/fixtures";
import { DesktopSettings } from "../../src/desktop/settings";
import { SshRequestOrigin, useSshAgent } from "../../src/desktop/ssh-agent";
import { disableFlags, FeatureFlag } from "../../src/feature-flags";
import { LoginPage } from "../../src/login";
import { poll } from "../../src/poll";
import { prepareKeys, SshKey, SshKeyType } from "../../src/ssh/keys";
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

let dir: string;
// One server per host key type, started on first use.
const servers = new Map<SshKeyType, SshServer>();
let keys: Map<SshKeyType, SshKey>;
let ssh: SshClient;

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

describe("ssh agent", () => {
  useDesktop();
  const agent = useSshAgent();

  // The app and its signed-in vault are shared by the whole file; each test only answers approvals.
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "bw-ssh-e2e-"));

    // The redesigned vault's onboarding opens dialogs after login, over or under approvals.
    await disableFlags(browser, [FeatureFlag.VFO1Foundation]);

    const login = new LoginPage(browser);
    await login.logIn();
    await login.waitForVault(VAULT_URL);

    const settings = new DesktopSettings(browser);
    await settings.open();
    await settings.enableSshAgent();
    await settings.close();

    // The agent starts and loads the vault's keys asynchronously after the setting is saved.
    keys = await poll(
      async () => prepareKeys((await SshClient.listAgentKeys(agent.agentSocket)).stdout, dir),
      (listed) => listed.size === KEY_TYPES.length,
      { message: "the test account to hold an ED25519, an ECDSA and an RSA SSH key" },
    );

    ssh = new SshClient(dir, agent.agentSocket, await serverWith(SshKeyType.Ed25519));
  });

  after(() => {
    servers.forEach((server) => server.stop());
    rmSync(dir, { recursive: true, force: true });
  });

  for (const type of KEY_TYPES) {
    describe(type, () => {
      it("authenticates to an ssh server", async () => {
        const key = keyOf(type);

        // When ssh logs in with the key, and the user authorizes it
        const login = ssh.login(key);
        await agent.approval.authorize(key, SshRequestOrigin.Local);

        // Then the server accepts the agent's signature
        expect(await login).toMatchObject({ code: 0 });
      });

      it("signs a file", async () => {
        const key = keyOf(type);
        const file = join(dir, `signed-${type}.txt`);
        writeFileSync(file, SIGNED_CONTENTS);

        // When ssh-keygen signs a file with the key, and the user authorizes it
        const sign = ssh.signFile(key, file);
        await agent.approval.authorize(key, SshRequestOrigin.Local);
        expect(await sign).toMatchObject({ code: 0 });

        // Then the signature verifies against the key
        expect(await ssh.verifyFile(key, file, SIGNED_CONTENTS)).toMatchObject({ code: 0 });
      });

      it("authenticates through a forwarded agent", async () => {
        const key = keyOf(type);

        // When ssh logs in with agent forwarding, and from there logs in again
        const login = ssh.loginForwarded(key);

        // Then the user authorizes the first login, and the second as forwarded
        await agent.approval.authorize(key, SshRequestOrigin.Local);
        await agent.approval.authorize(key, SshRequestOrigin.Forwarded);

        expect(await login).toMatchObject({ code: 0 });
      });
    });
  }

  // The agent parses the server's host key from each session bind, so every host key type
  // must work, for a direct and a forwarded login.
  for (const hostKeyType of KEY_TYPES) {
    describe(`${hostKeyType} host key`, () => {
      it("authenticates through a forwarded agent", async () => {
        const key = keyOf(SshKeyType.Ed25519);
        const client = new SshClient(dir, agent.agentSocket, await serverWith(hostKeyType));

        // When ssh logs in with agent forwarding, and from there logs in again
        const login = client.loginForwarded(key);

        // Then the user authorizes the first login, and the second as forwarded
        await agent.approval.authorize(key, SshRequestOrigin.Local);
        await agent.approval.authorize(key, SshRequestOrigin.Forwarded);

        expect(await login).toMatchObject({ code: 0 });
      });
    });
  }

  it("refuses to authenticate when the user denies the request", async () => {
    const key = keyOf(SshKeyType.Ed25519);

    // When ssh logs in with the key, and the user denies it
    const login = ssh.login(key);
    await agent.approval.deny(key, SshRequestOrigin.Local);

    // Then the server never sees a signature
    expect(await login).toMatchObject({ code: SSH_LOGIN_FAILED });
  });
});
