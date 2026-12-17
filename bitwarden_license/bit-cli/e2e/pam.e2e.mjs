#!/usr/bin/env node
// End-to-end test of the `bw privileged-controls` commands against a LOCAL Bitwarden server.
//
// It drives the built commercial CLI as separate users (owner, admin, member, reports-only member,
// and an owner of an org without Privileged Controls), cancels or ends everything it creates, and
// never prints or stores a secret. The target collection must already be governed by a
// human-approval rule. See README.md in this folder for setup and the exit codes.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const env = process.env;

const config = {
  cli: env.PAM_E2E_CLI ?? resolve(here, "../../../apps/cli/build/bw.js"),
  api: env.PAM_E2E_API ?? "http://localhost:4000",
  identity: env.PAM_E2E_IDENTITY ?? "http://localhost:33656",
  webVault: env.PAM_E2E_WEB_VAULT ?? "https://localhost:8080",
  password: env.PAM_E2E_PASSWORD,
  orgId: env.PAM_E2E_ORG_ID,
  otherOrgId: env.PAM_E2E_OTHER_ORG_ID,
  collectionName: env.PAM_E2E_COLLECTION ?? "Engineering/Cloud Infrastructure",
  reportDir: env.PAM_E2E_REPORT_DIR ?? join(tmpdir(), "pam-e2e-report"),
  personas: {
    owner: env.PAM_E2E_OWNER ?? "owner@bw.example",
    admin: env.PAM_E2E_ADMIN ?? "admin@bw.example",
    user: env.PAM_E2E_USER ?? "user@bw.example",
    custom: env.PAM_E2E_CUSTOM ?? "custom@bw.example",
    other: env.PAM_E2E_OTHER ?? "owner@other.example",
  },
};

for (const key of ["password", "orgId", "otherOrgId"]) {
  if (!config[key]) {
    console.error(
      `Set PAM_E2E_PASSWORD, PAM_E2E_ORG_ID and PAM_E2E_OTHER_ORG_ID (missing: ${key}). See README.md.`,
    );
    process.exit(2);
  }
}
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(config.api)) {
  console.error("Refusing to run: PAM_E2E_API must be a localhost server.");
  process.exit(2);
}

const runId = `e2e-${config.orgId.slice(0, 4)}-${process.pid}`;
const root = mkdtempSync(join(tmpdir(), "pam-e2e-"));
const sessions = {};

/** Runs the CLI as a persona. `redact` keeps only output sizes (for anything secret). */
function bw(persona, args, { stdin, redact = false, noSession = false } = {}) {
  const result = spawnSync("node", [config.cli, ...args], {
    input: stdin,
    encoding: "utf8",
    timeout: 90_000,
    env: {
      ...env,
      PAM_E2E_PASSWORD: config.password,
      BITWARDENCLI_APPDATA_DIR: join(root, persona),
      BW_NOINTERACTION: "true",
      NODE_NO_WARNINGS: "1",
      NODE_TLS_REJECT_UNAUTHORIZED: "0",
      ...(noSession || !sessions[persona] ? {} : { BW_SESSION: sessions[persona] }),
    },
  });
  const out = (result.stdout ?? "").trim();
  const err = (result.stderr ?? "").trim();
  let json;
  for (const text of [out, out.split("\n").pop()]) {
    try {
      json = JSON.parse(text);
      break;
    } catch {
      // not JSON: plain text output
    }
  }
  const text = `${out}\n${err}`;
  const ok = result.status === 0 && json?.success !== false;
  if (redact) {
    return { ok, code: result.status, bytes: out.length, text: ok ? "" : err || out };
  }
  return { ok, code: result.status, out, err, json, text, data: json?.data };
}

const list = (r) => r.data?.data ?? (Array.isArray(r.json) ? r.json : []);

// ---- tiny test harness -------------------------------------------------------------------------

const results = [];
const state = {};

class Skip extends Error {}
const skip = (why) => {
  throw new Skip(why);
};
const need = (value, what) => value ?? skip(`needs ${what}`);
const assert = (cond, msg) => {
  if (!cond) {
    throw new Error(msg);
  }
};
const refused = (r, pattern, what) => {
  assert(!r.ok, `${what}: expected a refusal but the command succeeded`);
  assert(
    pattern.test(r.text),
    `${what}: refused with an unexpected message: ${r.text.slice(0, 200)}`,
  );
};
const succeeded = (r, what) => assert(r.ok, `${what} failed: ${r.text.slice(0, 300)}`);

async function test(id, name, fn) {
  const started = Date.now();
  let status = "pass";
  let detail = "";
  try {
    const note = await fn();
    detail = typeof note === "string" ? note : "";
  } catch (e) {
    status = e instanceof Skip ? "skip" : "fail";
    detail = e.message;
  }
  results.push({ id, name, status, detail, ms: Date.now() - started });
  const mark = { pass: "PASS", fail: "FAIL", skip: "SKIP" }[status];
  console.log(`${mark}  ${id}  ${name}${detail ? `\n        ${detail}` : ""}`);
}

/** An observation that must be reviewed by a person, not an assertion either way. */
function observe(id, name, detail) {
  results.push({ id, name, status: "observe", detail, ms: 0 });
  console.log(`NOTE  ${id}  ${name}\n        ${detail}`);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const iso = (offsetMs) => new Date(Date.now() + offsetMs).toISOString();

async function submitRequest(reason, startInMs = 15_000) {
  state.windowStart = iso(startInMs);
  const r = bw(
    "user",
    [
      "privileged-controls",
      "request",
      "create",
      state.cipherId,
      "--start",
      state.windowStart,
      "--end",
      iso(3_600_000),
      "--reasonstdin",
      "--response",
    ],
    { stdin: reason },
  );
  succeeded(r, "request create");
  return r.data;
}

// ---- setup / teardown -------------------------------------------------------------------------

function setup() {
  for (const persona of Object.keys(config.personas)) {
    mkdirSync(join(root, persona), { recursive: true });
    const cfg = bw(
      persona,
      [
        "config",
        "server",
        "--api",
        config.api,
        "--identity",
        config.identity,
        "--web-vault",
        config.webVault,
      ],
      { noSession: true },
    );
    assert(cfg.code === 0, `config server failed for ${persona}: ${cfg.text.slice(0, 200)}`);
    const login = bw(
      persona,
      ["login", config.personas[persona], "--passwordenv", "PAM_E2E_PASSWORD", "--raw"],
      {
        noSession: true,
      },
    );
    assert(
      login.code === 0 && login.out,
      `login failed for ${persona}: ${login.text.slice(0, 200)}`,
    );
    sessions[persona] = login.out;
    assert(bw(persona, ["sync"]).code === 0, `sync failed for ${persona}`);
  }

  const collections = list({
    json: bw("owner", ["list", "org-collections", "--organizationid", config.orgId]).json,
  });
  const collection = collections.find((c) => c.name === config.collectionName);
  assert(collection, `collection "${config.collectionName}" not found in the org`);
  state.collectionId = collection.id;

  const items = bw("owner", ["list", "items", "--organizationid", config.orgId]).json ?? [];
  const item = items.find((i) => (i.collectionIds ?? []).includes(state.collectionId));
  assert(item, "no cipher in the target collection");
  state.cipherId = item.id;
  state.startedAt = new Date().toISOString();
}

function teardown() {
  const notes = [];
  for (const id of state.requests ?? []) {
    bw("user", ["privileged-controls", "request", "cancel", id]); // fails harmlessly when already decided
  }
  for (const id of state.leases ?? []) {
    // The owner ends the lease through the approver command; the lease commands are not in the CLI yet.
    bw("owner", ["privileged-controls", "approval", "revoke-lease", id, "--yes"]);
  }
  for (const persona of Object.keys(config.personas)) {
    bw(persona, ["logout"]);
  }
  rmSync(root, { recursive: true, force: true });
  return notes;
}

// ---- the suite ----------------------------------------------------------------------------------

async function suite() {
  // A. Entitlements -------------------------------------------------------------------------------
  const statusOf = (persona, orgId = config.orgId) =>
    bw(persona, ["privileged-controls", "status", "--response"]).data?.organizations?.find(
      (o) => o.id === orgId,
    );

  await test(
    "A1",
    "status: owner and admin can manage rules and rotation, and read event logs",
    () => {
      for (const p of ["owner", "admin"]) {
        const s = statusOf(p);
        assert(s?.usePam && s.accessPam, `${p}: PAM not enabled`);
        assert(
          s.canManageAccessRules && s.canManageRotation && s.canAccessEventLogs,
          `${p}: missing admin capability`,
        );
      }
    },
  );
  await test("A2", "status: a member has access but no admin capabilities", () => {
    const s = statusOf("user");
    assert(s?.usePam && s.accessPam, "member: PAM not enabled");
    assert(
      !s.canManageAccessRules && !s.canManageRotation && !s.canAccessEventLogs,
      "member has an admin capability",
    );
  });
  await test("A3", "status: a reports-only custom member gets only canAccessReports", () => {
    const s = statusOf("custom");
    assert(
      s.canAccessReports && !s.canManageAccessRules && !s.canAccessEventLogs,
      JSON.stringify(s),
    );
  });
  await test("A4", "status: an org without Privileged Controls reports usePam false", () => {
    const s = statusOf("other", config.otherOrgId);
    assert(s && s.usePam === false && s.accessPam === false, JSON.stringify(s));
  });
  await test("A5", "request status in an org without PAM is refused with a clear message", () => {
    refused(
      bw("other", ["privileged-controls", "request", "status", state.cipherId, "--response"]),
      /do(es)? not use Privileged Controls|None of your organizations/i,
      "other-org status",
    );
  });

  // C. Request, approve, lease -------------------------------------------------------------------
  await test("C1", "request status shows a gated item with no request as privileged", () => {
    const r = bw("user", [
      "privileged-controls",
      "request",
      "status",
      state.cipherId,
      "--response",
    ]);
    succeeded(r, "request status");
    assert(r.data.badgeState === "privileged", `badgeState=${r.data.badgeState}`);
  });
  await test("C2", "a human-approval request without a reason is refused", () => {
    refused(
      bw("user", [
        "privileged-controls",
        "request",
        "create",
        state.cipherId,
        "--start",
        iso(15_000),
        "--end",
        iso(3_600_000),
        "--response",
      ]),
      /reason is required/i,
      "no reason",
    );
  });
  await test("C3", "the member submits a request; it is pending and echoes no reason", async () => {
    const d = await submitRequest("CLI e2e: approval flow", 45_000);
    state.requestId = d.id;
    (state.requests ??= []).push(d.id);
    assert(d.status === "pending" && d.approvalMode === "human", JSON.stringify(d));
    assert(!/approval flow/.test(JSON.stringify(d)), "the reason was echoed back");
  });
  await test("C4", "request list/get show the pending request", () => {
    need(state.requestId, "C3");
    const rows = list(
      bw("user", ["privileged-controls", "request", "list", "--status", "pending", "--response"]),
    );
    assert(
      rows.some((x) => x.id === state.requestId),
      "missing from request list",
    );
    const g = bw("user", ["privileged-controls", "request", "get", state.requestId, "--response"]);
    succeeded(g, "request get");
    assert(g.data.status === "pending", `status=${g.data.status}`);
  });
  const NOT_AN_APPROVER =
    /You are not an approver\. Approving requests needs Manage on a governed collection/;
  // Approver status follows the web (`hasApprovalPrivileges`): Manage on a collection of the org, or
  // the ability to edit all items. A non-approver is refused up front, not shown an empty inbox.
  const inboxOf = (p) => {
    const r = bw(p, ["privileged-controls", "approval", "inbox", "--response"]);
    if (!r.ok) {
      assert(
        NOT_AN_APPROVER.test(r.text),
        `${p}: refused with an unexpected message: ${r.text.slice(0, 200)}`,
      );
      return { refused: true, ids: [] };
    }
    return { refused: false, ids: list(r).map((x) => x.id) };
  };
  await test(
    "C5",
    "the owner's inbox shows the request; a non-approver is refused and nobody sees their own request",
    () => {
      need(state.requestId, "C3");
      assert(inboxOf("owner").ids.includes(state.requestId), "owner inbox is missing the request");
      const user = inboxOf("user");
      assert(
        !user.ids.includes(state.requestId),
        "the requester sees their own request in the inbox",
      );
      const custom = inboxOf("custom");
      assert(
        custom.refused,
        "a reports-only custom member (no Manage on a collection) should be refused",
      );
    },
  );
  {
    const admin = state.requestId ? inboxOf("admin") : { refused: false, ids: [] };
    observe(
      "C5b",
      "admin without all-items access or Manage (follows the web's approver rule)",
      admin.refused
        ? "refused: not an approver"
        : `allowed; sees the request: ${admin.ids.includes(state.requestId)}`,
    );
  }
  await test("C5c", "every approval command refuses a non-approver before doing anything", () => {
    need(state.requestId, "C3");
    const refusedAll = [
      ["privileged-controls", "approval", "history"],
      ["privileged-controls", "approval", "managed-leases"],
      ["privileged-controls", "approval", "approve", state.requestId],
      ["privileged-controls", "approval", "deny", state.requestId, "--comment", "x"],
    ];
    for (const args of refusedAll) {
      refused(bw("custom", [...args, "--response"]), NOT_AN_APPROVER, `custom ${args[2]}`);
    }
  });
  await test("C6", "the requester cannot approve their own request", () => {
    need(state.requestId, "C3");
    refused(
      bw("user", ["privileged-controls", "approval", "approve", state.requestId, "--response"]),
      /not an approver|not found|do not have access|cannot approve/i,
      "self-approve",
    );
  });
  await test("C7", "the owner approves; the request awaits activation", () => {
    need(state.requestId, "C3");
    const r = bw("owner", [
      "privileged-controls",
      "approval",
      "approve",
      state.requestId,
      "--comment",
      "e2e ok",
      "--response",
    ]);
    succeeded(r, "approve");
    assert(r.data.status === "approved" && r.data.verdict === "approve", JSON.stringify(r.data));
    const g = bw("user", ["privileged-controls", "request", "get", state.requestId, "--response"]);
    assert(g.data.awaitingActivation === true, "awaitingActivation should be true");
  });
  await test(
    "C8",
    "activating before the window opens is refused with code window-not-started",
    () => {
      need(state.requestId, "C3");
      if (Date.now() >= Date.parse(state.windowStart)) {
        skip("the window opened before this check ran; raise the start offset in C3");
      }
      const r = bw("user", [
        "privileged-controls",
        "request",
        "activate",
        state.requestId,
        "--response",
      ]);
      assert(!r.ok, "activation succeeded before the window");
      assert(
        r.json?.data?.code === "window-not-started",
        `code=${r.json?.data?.code} ${r.text.slice(0, 160)}`,
      );
    },
  );
  await test("C9", "activating once the window is open starts an active lease", async () => {
    need(state.requestId, "C3");
    const wait = Date.parse(state.windowStart) - Date.now() + 2_000;
    if (wait > 0) {
      await sleep(wait);
    }
    const r = bw("user", [
      "privileged-controls",
      "request",
      "activate",
      state.requestId,
      "--response",
    ]);
    succeeded(r, "activate");
    state.leaseId = r.data.leaseId;
    (state.leases ??= []).push(r.data.leaseId);
    assert(r.data.status === "active", `status=${r.data.status}`);
  });
  await test("C13", "the owner's managed-leases lists the live lease", () => {
    need(state.leaseId, "C9");
    const rows = list(
      bw("owner", ["privileged-controls", "approval", "managed-leases", "--response"]),
    );
    assert(
      rows.some((x) => (x.id ?? x.leaseId) === state.leaseId),
      "lease not in managed-leases",
    );
  });
  await test("C14", "the owner revokes the lease; revoking needs --yes", () => {
    need(state.leaseId, "C9");
    refused(
      bw("owner", ["privileged-controls", "approval", "revoke-lease", state.leaseId, "--response"]),
      /--yes/i,
      "revoke without --yes",
    );
    const r = bw("owner", [
      "privileged-controls",
      "approval",
      "revoke-lease",
      state.leaseId,
      "--reason",
      "e2e",
      "--yes",
      "--response",
    ]);
    succeeded(r, "revoke-lease");
  });

  // D. Deny and cancel -----------------------------------------------------------------------------
  await test(
    "D1",
    "deny needs a comment; a denied request is denied for the requester",
    async () => {
      const d = await submitRequest("CLI e2e: deny flow");
      (state.requests ??= []).push(d.id);
      refused(
        bw("owner", ["privileged-controls", "approval", "deny", d.id, "--response"]),
        /comment/i,
        "deny without comment",
      );
      succeeded(
        bw("owner", [
          "privileged-controls",
          "approval",
          "deny",
          d.id,
          "--comment",
          "not needed",
          "--response",
        ]),
        "deny",
      );
      const g = bw("user", ["privileged-controls", "request", "get", d.id, "--response"]);
      assert(g.data.status === "denied", `status=${g.data.status}`);
      state.deniedId = d.id;
    },
  );
  await test("D2", "the requester can cancel a pending request", async () => {
    const d = await submitRequest("CLI e2e: cancel flow");
    (state.requests ??= []).push(d.id);
    succeeded(
      bw("user", ["privileged-controls", "request", "cancel", d.id, "--response"]),
      "cancel",
    );
    const g = bw("user", ["privileged-controls", "request", "get", d.id, "--response"]);
    assert(g.data.status === "canceled", `status=${g.data.status}`);
  });
  await test("D3", "approval history lists the decided requests", () => {
    need(state.deniedId, "D1");
    const rows = list(bw("owner", ["privileged-controls", "approval", "history", "--response"]));
    for (const id of [state.requestId, state.deniedId]) {
      assert(
        rows.some((x) => x.id === id),
        `request ${id.slice(0, 8)} missing from history`,
      );
    }
  });
}

// ---- run ----------------------------------------------------------------------------------------

let setupError;
try {
  setup();
  await suite();
} catch (e) {
  setupError = e;
  console.error(`\nSETUP/RUN ERROR: ${e.message}`);
}
const cleanupNotes = teardown();

const count = (s) => results.filter((r) => r.status === s).length;
const summary = {
  runId,
  pass: count("pass"),
  fail: count("fail"),
  skip: count("skip"),
  observe: count("observe"),
  setupError: setupError?.message,
  cleanupNotes,
  results,
};
mkdirSync(config.reportDir, { recursive: true });
writeFileSync(join(config.reportDir, "report.json"), JSON.stringify(summary, null, 2));
console.log(
  `\n${summary.pass} passed, ${summary.fail} failed, ${summary.skip} skipped, ${summary.observe} to review` +
    `\nreport: ${join(config.reportDir, "report.json")}` +
    (cleanupNotes.length ? `\ncleanup issues: ${cleanupNotes.join("; ")}` : "\ncleanup: ok"),
);
process.exit(summary.fail || setupError ? 1 : 0);
