import { SUPPORTED_FORMS_MAP_VERSION } from "../constants";
import { TargetingRulesByDomain } from "../types";

export type FormsMapValidationOptions = {
  /**
   * Checks the syntax of a single CSS selector (one segment of a `>>>` boundary-crossing
   * selector). Callers with DOM access should supply this; without it, only structural
   * checks are applied to selectors.
   */
  isValidSelector?: (selector: string) => boolean;
};

export type FormsMapValidationResult =
  { valid: true; rules: TargetingRulesByDomain } | { valid: false; reason: string };

const BOUNDARY_COMBINATOR = ">>>";

class FormsMapValidationError extends Error {}

type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(path: string, message: string): never {
  throw new FormsMapValidationError(`${path}: ${message}`);
}

/**
 * Converts a semantic version string (e.g. `1.2.0`) to its Forms Map major version key
 * (e.g. `v1`).
 */
function toMajorVersionKey(schemaVersion: string): string | undefined {
  const majorVersion = /^(\d+)\.\d+\.\d+$/.exec(schemaVersion)?.[1];
  if (majorVersion === undefined) {
    return undefined;
  }

  return `v${Number(majorVersion)}`;
}

function validateSelector(
  selector: unknown,
  path: string,
  options: FormsMapValidationOptions,
): void {
  if (typeof selector !== "string" || !selector.trim()) {
    fail(path, "must be a non-empty selector string");
  }

  for (const segment of selector.split(BOUNDARY_COMBINATOR)) {
    const trimmedSegment = segment.trim();
    if (!trimmedSegment) {
      fail(path, `must have a selector on both sides of "${BOUNDARY_COMBINATOR}"`);
    }

    if (options.isValidSelector && !options.isValidSelector(trimmedSegment)) {
      fail(path, "contains an invalid selector");
    }
  }
}

function validateSelectorArray(
  value: unknown,
  path: string,
  options: FormsMapValidationOptions,
  allowSequences: boolean,
): void {
  if (!Array.isArray(value) || value.length === 0) {
    fail(path, "must be a non-empty array");
  }

  value.forEach((item, index) => {
    const itemPath = `${path}[${index}]`;

    if (Array.isArray(item)) {
      if (!allowSequences) {
        fail(itemPath, "selector sequences are not supported here");
      }

      if (item.length === 0) {
        fail(itemPath, "selector sequence must not be empty");
      }

      item.forEach((selector, selectorIndex) =>
        validateSelector(selector, `${itemPath}[${selectorIndex}]`, options),
      );
      return;
    }

    validateSelector(item, itemPath, options);
  });
}

function validateForm(form: unknown, path: string, options: FormsMapValidationOptions): void {
  if (!isJsonObject(form)) {
    fail(path, "must be an object");
  }

  if (typeof form.category !== "string" || !form.category.trim()) {
    fail(`${path}.category`, "must be a non-empty string");
  }

  if (form.container !== undefined) {
    validateSelectorArray(form.container, `${path}.container`, options, false);
  }

  if (!isJsonObject(form.fields) || Object.keys(form.fields).length === 0) {
    fail(`${path}.fields`, "must be a non-empty object");
  }

  for (const [fieldKey, selectors] of Object.entries(form.fields)) {
    validateSelectorArray(selectors, `${path}.fields.${fieldKey}`, options, true);
  }

  if (form.actions !== undefined) {
    if (!isJsonObject(form.actions)) {
      fail(`${path}.actions`, "must be an object");
    }

    for (const [actionKey, selectors] of Object.entries(form.actions)) {
      validateSelectorArray(selectors, `${path}.actions.${actionKey}`, options, false);
    }
  }
}

function validateForms(forms: unknown, path: string, options: FormsMapValidationOptions): void {
  if (!Array.isArray(forms) || forms.length === 0) {
    fail(path, "must be a non-empty array");
  }

  forms.forEach((form, index) => validateForm(form, `${path}[${index}]`, options));
}

function validateFragments(
  fragments: unknown,
  path: string,
  options: FormsMapValidationOptions,
): void {
  if (!isJsonObject(fragments)) {
    fail(path, "must be an object");
  }

  for (const [fragment, fragmentEntry] of Object.entries(fragments)) {
    const fragmentPath = `${path}["${fragment}"]`;

    if (!fragment.startsWith("#") || /\s/.test(fragment)) {
      fail(fragmentPath, 'fragment keys must start with "#" and contain no whitespace');
    }

    if (fragmentEntry === null) {
      continue;
    }

    if (!isJsonObject(fragmentEntry)) {
      fail(fragmentPath, "must be null or an object");
    }

    validateForms(fragmentEntry.forms, `${fragmentPath}.forms`, options);
  }
}

function validatePathnames(
  pathnames: unknown,
  path: string,
  options: FormsMapValidationOptions,
): void {
  if (!isJsonObject(pathnames)) {
    fail(path, "must be an object");
  }

  for (const [pathname, pathnameEntry] of Object.entries(pathnames)) {
    const pathnamePath = `${path}["${pathname}"]`;

    if (!pathname.startsWith("/")) {
      fail(pathnamePath, 'pathname keys must start with "/"');
    }

    if (pathnameEntry === null) {
      continue;
    }

    if (!isJsonObject(pathnameEntry)) {
      fail(pathnamePath, "must be null or an object");
    }

    if (pathnameEntry.forms === undefined && pathnameEntry.fragments === undefined) {
      fail(pathnamePath, 'must have "forms" and/or "fragments", or be null');
    }

    if (pathnameEntry.forms !== undefined) {
      validateForms(pathnameEntry.forms, `${pathnamePath}.forms`, options);
    }

    if (pathnameEntry.fragments !== undefined) {
      validateFragments(pathnameEntry.fragments, `${pathnamePath}.fragments`, options);
    }
  }
}

function validateHostKey(host: string, path: string): void {
  if (!host || /[\s/?#@\\]/.test(host) || host.includes("://")) {
    fail(path, "host keys must be a hostname, optionally with a port");
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(`https://${host}`);
  } catch {
    fail(path, "host keys must be a hostname, optionally with a port");
  }

  if (!parsedUrl.hostname) {
    fail(path, "host keys must be a hostname, optionally with a port");
  }

  // URL hosts are compared against lowercased `URL.host` values, so a key with
  // uppercase characters could never match.
  if (host !== host.toLowerCase()) {
    fail(path, "host keys must be lowercase");
  }
}

function validateHosts(hosts: unknown, options: FormsMapValidationOptions): void {
  if (!isJsonObject(hosts)) {
    fail("hosts", "must be an object");
  }

  for (const [host, hostEntry] of Object.entries(hosts)) {
    const hostPath = `hosts["${host}"]`;

    validateHostKey(host, hostPath);

    if (hostEntry === null) {
      continue;
    }

    if (!isJsonObject(hostEntry)) {
      fail(hostPath, "must be null or an object");
    }

    if (
      hostEntry.forms === undefined &&
      hostEntry.fragments === undefined &&
      hostEntry.pathnames === undefined
    ) {
      fail(hostPath, 'must have "forms", "fragments", and/or "pathnames", or be null');
    }

    if (hostEntry.forms !== undefined) {
      validateForms(hostEntry.forms, `${hostPath}.forms`, options);
    }

    if (hostEntry.fragments !== undefined) {
      validateFragments(hostEntry.fragments, `${hostPath}.fragments`, options);
    }

    if (hostEntry.pathnames !== undefined) {
      validatePathnames(hostEntry.pathnames, `${hostPath}.pathnames`, options);
    }
  }
}

/**
 * Parses and structurally validates a Forms Map document (`{ schemaVersion?, hosts }`) against
 * the Forms Map version this client supports. Unrecognized field keys, action keys, and form
 * categories are tolerated, as the Forms Map specifies that consumers gracefully handle
 * unrecognized values.
 *
 * The returned `reason` may quote keys from the input; it is meant for tests and debugging and
 * should not be logged.
 */
export function parseFormsMapResource(
  text: string,
  options: FormsMapValidationOptions = {},
): FormsMapValidationResult {
  let resource: unknown;
  try {
    resource = JSON.parse(text);
  } catch {
    return { valid: false, reason: "not valid JSON" };
  }

  try {
    if (!isJsonObject(resource)) {
      fail("(root)", "must be an object");
    }

    if (resource.schemaVersion !== undefined) {
      if (typeof resource.schemaVersion !== "string") {
        fail("schemaVersion", "must be a string");
      }

      if (toMajorVersionKey(resource.schemaVersion) !== SUPPORTED_FORMS_MAP_VERSION) {
        fail("schemaVersion", `must be a ${SUPPORTED_FORMS_MAP_VERSION} schema version`);
      }
    }

    validateHosts(resource.hosts, options);

    return { valid: true, rules: resource.hosts as TargetingRulesByDomain };
  } catch (error) {
    if (error instanceof FormsMapValidationError) {
      return { valid: false, reason: error.message };
    }

    throw error;
  }
}
