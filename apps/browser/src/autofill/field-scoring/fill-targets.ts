import type AutofillField from "../models/autofill-field";
import type AutofillPageDetails from "../models/autofill-page-details";
import { AutoFillConstants } from "../services/autofill-constants";

import { ClassifiedField, ClassifiedGroup, classifyGroups } from "./classified-groups";
import { mostProbable } from "./classifier";
import { MenuOffers, menuOffersFor } from "./menu-offers";
import { groupFields } from "./signals";
import { FieldRole, FieldRoles, FillType, FillTypes, FormCategories } from "./types";

/**
 * How probable the item's fill type must be before a fill the user did not ask for writes to a
 * field.
 */
export const AutomaticFillMinimum = 0.7;

export type TargetOptions = {
  /** Whether the user asked for this fill. If not, a field has to be more probable. */
  userInitiated: boolean;
  /** The field the user is in, if the fill came from one. */
  focusedOpid?: string;
};

export type ItemTargetOptions = TargetOptions & {
  /**
   * Whether the fill may write to a field at all. A field that it may not write to still counts as
   * evidence of what its form is for. Every field may be filled when this is left out.
   */
  canFill?: (field: AutofillField) => boolean;
};

export type LoginTargetOptions = ItemTargetOptions & {
  /** Whether a username may be written to a form in which no password is. */
  allowUsernameAlone: boolean;
  /** Whether the saved password may go in a new password field, for a fill the user asked for. */
  allowNewPasswords: boolean;
  /** Whether verification codes may be filled. */
  allowCodes: boolean;
  /** Whether a password field that has a value is left alone. */
  onlyEmptyPasswords: boolean;
};

/** Where the values of a login go in one form, each in page order. */
export type LoginTargets = {
  usernames: AutofillField[];
  passwords: AutofillField[];
  /** One code may be split over several fields. */
  codes: AutofillField[];
};

/** A field, and the role whose value it gets. */
export type ItemTarget = { role: FieldRole; field: AutofillField };

const loginIdentifiers: ReadonlySet<FieldRole> = new Set<FieldRole>([
  FieldRoles.username,
  FieldRoles.email,
  FieldRoles.phone,
]);

/**
 * Chooses the fields that a login's values go in, for each form that is filled. The rules are in
 * `field-scoring.allium`, see `FillUsername` and the rules after it.
 *
 * @param pageDetails - The whole page details of a frame, since a field's form counts as well
 */
export function loginTargets(
  pageDetails: AutofillPageDetails,
  options: LoginTargetOptions,
): LoginTargets[] {
  return groupsForLogin(classifyGroups(pageDetails), options.focusedOpid).map((group) => {
    const open = group.fields.filter((candidate) => isOpen(candidate, options));
    const probable = open.filter((candidate) => isProbable(candidate, FillTypes.Login, options));
    const passwords = probable.filter(
      ({ field, role }) => role === FieldRoles.password && acceptsPassword(field, options),
    );
    return {
      usernames:
        options.allowUsernameAlone || passwords.length
          ? toFields(usernameFields(group, probable, options.focusedOpid))
          : [],
      passwords: toFields(
        group.changesPassword
          ? bestMatch(passwords, options.focusedOpid)
          : inPageOrder(open, [...passwords, ...newPasswordFields(open, options)]),
      ),
      codes: options.allowCodes
        ? toFields(probable.filter(({ role }) => role === FieldRoles.oneTimeCode))
        : [],
    };
  });
}

/**
 * Chooses the fields that a password the user has just generated goes in: those of the focused form
 * on which the inline menu offers to generate one. See `FillGeneratedPassword` in
 * `field-scoring.allium`.
 *
 * @param pageDetails - The whole page details of a frame, since a field's form counts as well
 */
export function generatedPasswordTargets(
  pageDetails: AutofillPageDetails,
  { userInitiated, focusedOpid }: TargetOptions,
): AutofillField[] {
  if (!userInitiated || focusedOpid == null) {
    return [];
  }
  const offers = menuOffersFor(pageDetails);
  const focusedGroup = groupFields(pageDetails).find(({ fields }) =>
    fields.some(({ opid }) => opid === focusedOpid),
  );
  return (focusedGroup?.fields ?? []).filter(
    (field) => canReceiveValue(field) && offers.get(field)?.offer === MenuOffers.PasswordGeneration,
  );
}

/**
 * Chooses the fields that the values of a card or an identity go in. Each value goes in one field
 * of each form, and an email in all email fields of a form. A form without a match is left out. See
 * `FillCardOrIdentity` in `field-scoring.allium`.
 *
 * @param pageDetails - The whole page details of a frame, since a field's form counts as well
 * @param fillType - The kind of item, which the user chose
 * @param roles - The roles that the item has a value for
 * @returns The targets of each form, in page order
 */
export function itemTargets(
  pageDetails: AutofillPageDetails,
  fillType: typeof FillTypes.Card | typeof FillTypes.Identity,
  roles: ReadonlySet<FieldRole>,
  options: ItemTargetOptions,
): ItemTarget[][] {
  return classifyGroups(pageDetails)
    .map(({ fields }) => {
      const candidates = fields.filter(
        (candidate) =>
          roles.has(candidate.role) &&
          isOpen(candidate, options) &&
          isProbable(candidate, fillType, options),
      );
      const chosen = [...roles].flatMap((role) => {
        const matches = candidates.filter((candidate) => candidate.role === role);
        // A second email field asks to confirm the first.
        return role === FieldRoles.email ? matches : bestMatch(matches, options.focusedOpid);
      });
      return inPageOrder(candidates, chosen).map(({ role, field }) => ({ role, field }));
    })
    .filter((targets) => targets.length > 0);
}

/**
 * The forms a login is filled in. The user's focus decides. Without it, forms that want no login are
 * considered only when none does. A form that wants one in hidden fields only does not count, such as a
 * login dialog that is not open.
 */
function groupsForLogin(groups: ClassifiedGroup[], focusedOpid?: string): ClassifiedGroup[] {
  const focused = groups.find(({ fields }) =>
    fields.some(({ field }) => field.opid === focusedOpid),
  );
  if (focused) {
    return [focused];
  }
  const wantLogin = groups.filter(({ fields }) =>
    fields.some(
      ({ field, classification }) =>
        field.viewable && mostProbable(classification.fillTypes) === FillTypes.Login,
    ),
  );
  return wantLogin.length ? wantLogin : groups;
}

function usernameFields(
  { category }: ClassifiedGroup,
  probable: ClassifiedField[],
  focusedOpid?: string,
): ClassifiedField[] {
  const identifiers = probable.filter(({ role }) => loginIdentifiers.has(role));
  const preferred = identifiers.filter(({ role }) => role !== FieldRoles.phone);
  if (category === FormCategories.AccountCreation && preferred.length) {
    // The page wants both a username and an email, and the login has only one value for them.
    return preferred;
  }
  // Beside a username or an email, a phone field wants the user's number, unless the user is in it.
  const focused = identifiers.some(({ field }) => field.opid === focusedOpid);
  const best = bestMatch(preferred.length && !focused ? preferred : identifiers, focusedOpid);
  // A second email field asks to confirm the first.
  return best[0]?.role === FieldRoles.email
    ? identifiers.filter(({ role }) => role === FieldRoles.email)
    : best;
}

function newPasswordFields(
  open: ClassifiedField[],
  options: LoginTargetOptions,
): ClassifiedField[] {
  return options.userInitiated && options.allowNewPasswords
    ? open.filter(
        ({ field, role }) => role === FieldRoles.newPassword && acceptsPassword(field, options),
      )
    : [];
}

function isOpen({ field }: ClassifiedField, { canFill }: ItemTargetOptions): boolean {
  return canReceiveValue(field) && (canFill?.(field) ?? true);
}

function canReceiveValue({ viewable, readonly, disabled, tagName, type }: AutofillField): boolean {
  return (
    viewable &&
    !readonly &&
    !disabled &&
    // Only custom fields are written to a span.
    tagName !== "span" &&
    !(type && AutoFillConstants.ExcludedAutofillTypes.includes(type))
  );
}

function isProbable(
  { classification }: ClassifiedField,
  fillType: FillType,
  { userInitiated }: TargetOptions,
): boolean {
  return userInitiated || classification.fillTypes[fillType] >= AutomaticFillMinimum;
}

function acceptsPassword(
  { value }: AutofillField,
  { onlyEmptyPasswords }: LoginTargetOptions,
): boolean {
  return !onlyEmptyPasswords || !value?.trim();
}

/** The focused field, else the one that is most probably its role, else the first. Or none. */
function bestMatch(candidates: ClassifiedField[], focusedOpid?: string): ClassifiedField[] {
  if (!candidates.length) {
    return [];
  }
  const probability = ({ classification, role }: ClassifiedField) => classification.roles[role];
  return [
    candidates.find(({ field }) => field.opid === focusedOpid) ??
      candidates.reduce((best, candidate) =>
        probability(candidate) > probability(best) ? candidate : best,
      ),
  ];
}

function inPageOrder(fields: ClassifiedField[], chosen: ClassifiedField[]): ClassifiedField[] {
  return fields.filter((field) => chosen.includes(field));
}

function toFields(classified: ClassifiedField[]): AutofillField[] {
  return classified.map(({ field }) => field);
}
