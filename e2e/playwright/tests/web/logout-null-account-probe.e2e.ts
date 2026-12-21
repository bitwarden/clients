// TESTING ONLY - DO NOT COMMIT. Finds the subscribers that throw "Null or undefined account" on logout.
import { CDPSession, Page, test } from "@playwright/test";

import { logInToWebVault } from "../../src/login";
import { logOut } from "../../src/web/account-menu";

const MESSAGE = "Null or undefined account";
const LOGIN_URL = /#\/login/;
const VAULT_URL = /#\/vault/;

// Walks from the throwing subscriber to the final observer and returns each callback's source.
const WALK_SUBSCRIBERS = `(() => {
  const out = [];
  let s = this;
  for (let i = 0; i < 40 && s != null; i++) {
    const next = s.partialObserver?.next ?? s.destination?.partialObserver?.next;
    if (typeof next === "function") {
      out.push(String(next).replace(/\\s+/g, " ").slice(0, 400));
      break;
    }
    s = s.destination;
  }
  return out.join(" || ") || "(no observer found)";
})()`;

async function hookExceptions(page: Page, sink: string[]): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Debugger.enable");
  await cdp.send("Debugger.setPauseOnExceptions", { state: "all" });
  cdp.on("Debugger.paused", async (event) => {
    try {
      const description: string = event.data?.description ?? "";
      if (description.includes(MESSAGE)) {
        for (const frame of event.callFrames.slice(1, 6)) {
          const { result } = await cdp.send("Debugger.evaluateOnCallFrame", {
            callFrameId: frame.callFrameId,
            expression: WALK_SUBSCRIBERS,
            returnByValue: true,
          });
          if (result.value && result.value !== "(no observer found)") {
            sink.push(`${frame.functionName || "(anon)"} -> ${result.value}`);
            break;
          }
        }
      }
    } finally {
      await cdp.send("Debugger.resume").catch(() => {});
    }
  });
  return cdp;
}

async function logOutAndCount(page: Page, label: string) {
  const errors: string[] = [];
  const observers: string[] = [];
  const onConsole = (m: { text(): string }) => {
    if (m.text().includes(MESSAGE)) {
      errors.push(m.text().split("\n")[0]);
    }
  };
  page.on("console", onConsole);
  const cdp = await hookExceptions(page, observers);

  await logOut(page);
  await page.waitForURL(LOGIN_URL);
  await page.waitForLoadState("networkidle");

  page.off("console", onConsole);
  await cdp.detach();
  // eslint-disable-next-line no-console
  console.log(
    `\n=== ${label}: ${errors.length} console errors, ${observers.length} throws\n` +
      [...new Set(observers)]
        .map((o) => `  ${observers.filter((x) => x === o).length}x ${o}`)
        .join("\n"),
  );
}

test("logout from vault and from settings/security/password", async ({ page }) => {
  test.setTimeout(240_000);

  await logInToWebVault(page);
  await page.waitForURL(VAULT_URL, { timeout: 60_000 });
  await logOutAndCount(page, "logout from vault");

  await logInToWebVault(page);
  await page.waitForURL(VAULT_URL, { timeout: 60_000 });
  await page.goto("/#/settings/security/password");
  await page.getByRole("heading", { level: 1 }).first().waitFor();
  await logOutAndCount(page, "logout from settings/security/password");
});
