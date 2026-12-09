import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import {
  TargetSystemView,
  TargetSystemId,
  TargetSystemKind,
  TargetSystemMethod,
} from "../rotation";

/** A target system as a list row, a picker option, or a control's accessible name names it. */
export type TargetSystemLabel = {
  id: TargetSystemId;
  /** Not unique; two systems can share one. */
  name: string;
  /** i18n key for the qualifying detail, or null when there is none to state. */
  qualifierKey: string | null;
  /** {@link name} plus that detail, falling back to the name alone when there is none. */
  qualified: string;
};

const KIND_LABEL_KEYS: Partial<Record<TargetSystemKind, string | null>> = {
  [TargetSystemKind.Entra]: "pamTargetSystemTypeEntra",
  [TargetSystemKind.CustomScript]: "pamTargetSystemTypeCustomScript",
  [TargetSystemKind.ActiveDirectory]: "pamTargetSystemTypeActiveDirectory",
  [TargetSystemKind.Database]: "pamTargetSystemTypeDatabase",
  [TargetSystemKind.HostLocalAdmin]: "pamTargetSystemTypeHostLocalAdmin",
  [TargetSystemKind.Unknown]: null,
};

const ENDING_SESSIONS_HINT_KEYS: Partial<Record<TargetSystemKind, string>> = {
  [TargetSystemKind.Entra]: "pamTargetSystemEndingSessionsEntraHint",
  [TargetSystemKind.Database]: "pamTargetSystemEndingSessionsDatabaseHint",
  [TargetSystemKind.HostLocalAdmin]: "pamTargetSystemEndingSessionsHostHint",
};

const METHOD_LABEL_KEYS: Record<TargetSystemMethod, string | null> = {
  [TargetSystemMethod.Automatic]: "pamTargetSystemMethodAutomatic",
  [TargetSystemMethod.Manual]: "pamTargetSystemMethodManual",
  [TargetSystemMethod.Unknown]: null,
};

/**
 * The i18n key naming a target system's integration. Null for a manual target and for a kind this
 * SDK cannot model.
 */
export function targetSystemKindLabelKey(kind: TargetSystemKind | undefined | null): string | null {
  return kind == null ? null : (KIND_LABEL_KEYS[kind] ?? null);
}

/**
 * The i18n key for how a kind ends the account's sessions after rotation. Null for a kind with no
 * fixed way to: a custom script states its own, and the rest cannot end sessions.
 */
export function endingSessionsHintKey(kind: TargetSystemKind | undefined | null): string | null {
  return kind == null ? null : (ENDING_SESSIONS_HINT_KEYS[kind] ?? null);
}

/** The i18n key for a target system's rotation method, or null for one this SDK can't model. */
export function targetSystemMethodLabelKey(method: TargetSystemMethod): string | null {
  return METHOD_LABEL_KEYS[method] ?? null;
}

/**
 * The i18n key for the detail that tells a target system from a same-named sibling of another kind
 * or method. Siblings sharing both still match, so key off {@link TargetSystemLabel.id} for
 * uniqueness. `kind` now lives under `sealed`; an unverified target falls back to the method,
 * like a manual one.
 */
export function targetSystemQualifierKey(
  system: Pick<TargetSystemView, "method" | "sealed">,
): string | null {
  const kind = system.sealed?.kind;
  return kind == null ? targetSystemMethodLabelKey(system.method) : targetSystemKindLabelKey(kind);
}

/** Falls back to the raw id while the system is unknown. */
export function targetSystemLabel(
  i18nService: I18nService,
  id: TargetSystemId,
  system: TargetSystemView | undefined,
): TargetSystemLabel {
  if (system == null) {
    const fallback = String(id);
    return { id, name: fallback, qualifierKey: null, qualified: fallback };
  }

  const qualifierKey = targetSystemQualifierKey(system);
  return {
    id,
    name: system.name,
    qualifierKey,
    qualified:
      qualifierKey == null
        ? system.name
        : i18nService.t("pamTargetSystemNameWithDetail", system.name, i18nService.t(qualifierKey)),
  };
}
