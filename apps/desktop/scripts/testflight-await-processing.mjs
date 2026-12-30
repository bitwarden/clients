// Waits for App Store Connect to finish processing an uploaded build, then sets its TestFlight
// "What to Test" text. The macOS job uploads with `--skip_waiting_for_build_processing`, so this
// runs on a Linux runner instead of keeping a macOS runner idle while Apple processes the build.
//
// Required environment:
//   ASC_KEY_ID, ASC_ISSUER_ID, ASC_PRIVATE_KEY  App Store Connect API key (PEM contents)
//   BUNDLE_ID     App bundle identifier, e.g. com.bitwarden.desktop
//   APP_VERSION   Marketing version, e.g. 2026.11.1
//   BUILD_NUMBER  Build number, e.g. 76147 or 76147.1
//   WHATS_NEW     TestFlight "What to Test" text
// Optional environment:
//   PLATFORM         App Store Connect platform (default MAC_OS)
//   TIMEOUT_MINUTES  How long to wait for processing (default 45)
//   POLL_SECONDS     Delay between checks (default 30)

import { createPrivateKey, sign } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const API_BASE = "https://api.appstoreconnect.apple.com/v1";
// Apple rejects "What to Test" text over 4000 bytes, or containing emoji or "<".
const WHATS_NEW_MAX_BYTES = 4000;

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable ${name}`);
  }
  return value;
}

function loadConfig() {
  const loaded = {
    keyId: requireEnv("ASC_KEY_ID"),
    issuerId: requireEnv("ASC_ISSUER_ID"),
    privateKey: createPrivateKey(requireEnv("ASC_PRIVATE_KEY").replace(/\\n/g, "\n")),
    bundleId: requireEnv("BUNDLE_ID"),
    appVersion: requireEnv("APP_VERSION"),
    buildNumber: requireEnv("BUILD_NUMBER"),
    whatsNew: requireEnv("WHATS_NEW"),
    platform: process.env.PLATFORM || "MAC_OS",
    timeoutMs: Number(process.env.TIMEOUT_MINUTES || 45) * 60_000,
    pollMs: Number(process.env.POLL_SECONDS || 30) * 1000,
  };
  loaded.buildLabel = `${loaded.appVersion} (${loaded.buildNumber}) for ${loaded.platform}`;
  return loaded;
}

let config;

class ApiError extends Error {
  constructor(method, path, status, body) {
    super(`${method} ${path} returned HTTP ${status}: ${body.slice(0, 500)}`);
    this.retryable = status === 429 || status >= 500;
  }
}

function base64url(value) {
  return Buffer.from(value).toString("base64url");
}

// App Store Connect tokens are ES256 JWTs valid for at most 20 minutes, so sign a fresh one per request.
function createToken() {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: "ES256", kid: config.keyId, typ: "JWT" }));
  const payload = base64url(
    JSON.stringify({ iss: config.issuerId, iat: now, exp: now + 600, aud: "appstoreconnect-v1" }),
  );
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key: config.privateKey,
    dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${signature.toString("base64url")}`;
}

async function api(method, path, body) {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { Authorization: `Bearer ${createToken()}`, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    throw new ApiError(method, path, response.status, await response.text());
  }
  return response.status === 204 ? null : response.json();
}

async function findAppId() {
  const query = new URLSearchParams({
    "filter[bundleId]": config.bundleId,
    "fields[apps]": "bundleId",
  });
  const result = await api("GET", `/apps?${query}`);
  const app = result.data.find((item) => item.attributes.bundleId === config.bundleId);
  if (!app) {
    throw new Error(`No App Store Connect app found for bundle ID ${config.bundleId}`);
  }
  return app.id;
}

async function findBuild(appId) {
  const query = new URLSearchParams({
    "filter[app]": appId,
    "filter[version]": config.buildNumber,
    "filter[preReleaseVersion.version]": config.appVersion,
    "filter[preReleaseVersion.platform]": config.platform,
    "fields[builds]": "version,processingState",
    limit: "10",
  });
  const result = await api("GET", `/builds?${query}`);
  return result.data.find((build) => build.attributes.version === config.buildNumber);
}

// Builds don't show up in App Store Connect until Apple has nearly finished processing them,
// so "not found" is expected for the first several minutes.
async function waitForProcessing(appId) {
  const deadline = Date.now() + config.timeoutMs;
  let lastState;

  for (;;) {
    let state;
    let build;
    try {
      build = await findBuild(appId);
      state = build?.attributes.processingState ?? "NOT_YET_VISIBLE";
    } catch (error) {
      if (!error.retryable) {
        throw error;
      }
      console.log(`::warning::Transient App Store Connect error, retrying: ${error.message}`);
      state = lastState;
    }

    if (state !== lastState) {
      console.log(`${new Date().toISOString()} Build ${config.buildLabel}: ${state}`);
      lastState = state;
    }

    if (state === "VALID") {
      return build;
    }
    if (state === "FAILED" || state === "INVALID") {
      throw new Error(
        `App Store Connect marked build ${config.buildLabel} as ${state}. Apple emails the processing errors to the account holder.`,
      );
    }
    if (Date.now() > deadline) {
      throw new Error(
        `Timed out after ${config.timeoutMs / 60_000} minutes waiting for build ${config.buildLabel} (last state: ${state}).`,
      );
    }
    await sleep(config.pollMs);
  }
}

function sanitizeWhatsNew(text) {
  let result = text.replace(/\p{Extended_Pictographic}/gu, "").replaceAll("<", "");
  if (Buffer.byteLength(result) <= WHATS_NEW_MAX_BYTES) {
    return result;
  }
  while (Buffer.byteLength(result) > WHATS_NEW_MAX_BYTES - 3) {
    result = result.slice(0, -1);
  }
  return `${result}...`;
}

async function setWhatsNew(buildId) {
  const whatsNew = sanitizeWhatsNew(config.whatsNew);
  const existing = await api(
    "GET",
    `/builds/${buildId}/betaBuildLocalizations?fields[betaBuildLocalizations]=locale`,
  );

  if (existing.data.length === 0) {
    await api("POST", "/betaBuildLocalizations", {
      data: {
        type: "betaBuildLocalizations",
        attributes: { locale: "en-US", whatsNew },
        relationships: { build: { data: { type: "builds", id: buildId } } },
      },
    });
  } else {
    for (const localization of existing.data) {
      await api("PATCH", `/betaBuildLocalizations/${localization.id}`, {
        data: { type: "betaBuildLocalizations", id: localization.id, attributes: { whatsNew } },
      });
    }
  }
  console.log(`Set "What to Test" for build ${config.buildLabel}: ${whatsNew}`);
}

try {
  config = loadConfig();
  const appId = await findAppId();
  const build = await waitForProcessing(appId);
  await setWhatsNew(build.id);
} catch (error) {
  console.log(`::error::${error.message}`);
  process.exitCode = 1;
}
