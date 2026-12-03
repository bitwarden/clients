import { browser } from "@wdio/globals";
import { remote } from "webdriverio";

import { hasSeederAccount, seederAccount } from "../credentials";
import { IS_DEV_SERVER, WEB_VAULT_URL } from "../server";

import { Play } from "./play";
import { PLAY_ID_HEADER, SeederApi } from "./seeder-api";

export type PlayHandle = {
  /** This test's server-side data, deleted once the test ends. */
  readonly play: Play;
  /** Opens a browser with a session of its own, e.g. to sign in a second user beside `browser`. */
  newBrowser(): Promise<WebdriverIO.Browser>;
};

type PlayState = { play: Play; browsers: WebdriverIO.Browser[] };

/**
 * Tags the browser's requests to the vault with the play id, so a server tracking play ids
 * (see e2e/README.md) records what the client creates, such as an account registered through
 * the UI, and `play.clean` deletes it. Continuing an intercepted request replaces its headers,
 * so the originals are carried over. This is not `driver.mock`, which also intercepts responses
 * and hands the page back none of their headers.
 */
async function tagRequests(driver: WebdriverIO.Browser, playId: string) {
  const { protocol, hostname, port } = new URL(WEB_VAULT_URL);
  const { intercept } = await driver.networkAddIntercept({
    phases: ["beforeRequestSent"],
    urlPatterns: [{ type: "pattern", protocol: protocol.replace(":", ""), hostname, port }],
  });
  await driver.sessionSubscribe({ events: ["network.beforeRequestSent"] });

  driver.on("network.beforeRequestSent", ({ request, intercepts, isBlocked }) => {
    if (!isBlocked || !intercepts?.includes(intercept)) {
      return;
    }

    void driver.networkContinueRequest({
      request: request.request,
      headers: [
        ...request.headers,
        { name: PLAY_ID_HEADER, value: { type: "string", value: playId } },
      ],
    });
  });
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Why this run cannot seed, if it cannot. */
function seedingUnavailable(): string | undefined {
  // CI drives a deployed vault with no SeederApi in reach.
  if (!hasSeederAccount()) {
    return "No SeederApi account configured, see e2e/README.md.";
  }

  // A local SeederApi writes to the local database, where a deployed vault never looks.
  if (!IS_DEV_SERVER && LOOPBACK_HOSTS.has(new URL(seederAccount().url).hostname)) {
    return `A local SeederApi cannot seed ${WEB_VAULT_URL}; set E2E_SEEDER_URL to its own.`;
  }

  return undefined;
}

/**
 * Registers the hooks for web tests that seed data: skips the suite when seeding is unavailable,
 * and gives each test its own play. The web suite's root hook restarts the browser
 * first, which would otherwise drop the request tagging.
 */
export function usePlay(): PlayHandle {
  let state: PlayState | undefined;

  const current = (): PlayState => {
    if (state == null) {
      throw new Error("The play exists only while a test runs.");
    }
    return state;
  };

  before(function () {
    const reason = seedingUnavailable();
    if (reason != null) {
      // eslint-disable-next-line no-console -- Mocha's skip carries no reason
      console.warn(`Skipping: ${reason}`);
      this.skip();
    }
  });

  beforeEach(async () => {
    const play = new Play(new SeederApi());
    await tagRequests(browser, play.id);
    state = { play, browsers: [] };
  });

  afterEach(async () => {
    const { play, browsers } = current();
    state = undefined;

    await Promise.all(browsers.map((extra) => extra.deleteSession()));
    await play.clean();
  });

  return {
    get play() {
      return current().play;
    },
    async newBrowser() {
      const { play, browsers } = current();
      const { hostname, port, path, protocol, baseUrl } = browser.options;
      const extra = await remote({
        hostname,
        port,
        path,
        protocol,
        baseUrl,
        capabilities: browser.requestedCapabilities,
      });
      browsers.push(extra);
      await tagRequests(extra, play.id);

      return extra;
    },
  };
}
