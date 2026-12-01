import { Utils } from "@bitwarden/common/platform/misc/utils";

import { AgentOperationArgumentError } from "./agent-operation";
import { sanitizeAgentText } from "./agent-text";

export function allowOnly(args: Record<string, unknown>, allowed: readonly string[], name: string) {
  const unknown = Object.keys(args).find((key) => !allowed.includes(key));
  if (unknown != null) {
    throw new AgentOperationArgumentError(`${name} does not take ${JSON.stringify(unknown)}`);
  }
}

export function asObject(value: unknown, name: string): Record<string, unknown> {
  if (value == null || typeof value !== "object" || Array.isArray(value)) {
    throw new AgentOperationArgumentError(`${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

export function requiredGuid(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  if (typeof value !== "string" || !Utils.isGuid(value)) {
    throw new AgentOperationArgumentError(`${key} must be an id`);
  }
  return value;
}

export function guidList(
  args: Record<string, unknown>,
  key: string,
  { min, max }: { min: number; max: number },
): string[] {
  const value = args[key];
  if (
    !Array.isArray(value) ||
    value.length < min ||
    value.length > max ||
    !value.every((entry) => typeof entry === "string" && Utils.isGuid(entry))
  ) {
    throw new AgentOperationArgumentError(`${key} must be a list of ${min} to ${max} ids`);
  }
  return Array.from(new Set(value as string[]));
}

/**
 * A single-line text that sanitizing would not change, so what the user approves is exactly what
 * is saved. Blank text is refused.
 */
export function plainText(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== "string" || value.trim() === "") {
    throw new AgentOperationArgumentError(`${name} must be a non-empty string`);
  }
  if (Array.from(value).length > maxLength) {
    throw new AgentOperationArgumentError(`${name} must be at most ${maxLength} characters`);
  }
  const trimmed = value.trim();
  if (sanitizeAgentText(trimmed) !== trimmed) {
    throw new AgentOperationArgumentError(`${name} has control or invisible characters`);
  }
  return trimmed;
}
