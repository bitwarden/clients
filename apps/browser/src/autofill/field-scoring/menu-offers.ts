import type AutofillField from "../models/autofill-field";
import type AutofillPageDetails from "../models/autofill-page-details";

import { classifyGroups } from "./classified-groups";
import { FieldClassification, mostProbable } from "./classifier";
import { fillTypeFor } from "./fill-type-table";
import { FieldRole, FieldRoles, FillType, FillTypes, FormCategories } from "./types";

/** What the inline menu offers on a field, before the user's settings are applied. */
export const MenuOffers = Object.freeze({
  Login: "login",
  /** The saved login's verification code. */
  VerificationCode: "verificationCode",
  /** The saved login, on the current password of a form that changes a password. */
  CurrentPasswordUpdate: "currentPasswordUpdate",
  PasswordGeneration: "passwordGeneration",
  /** The username or email of a new account. */
  AccountCreationUsername: "accountCreationUsername",
  Card: "card",
  Identity: "identity",
} as const);
export type MenuOffer = (typeof MenuOffers)[keyof typeof MenuOffers];

export type FieldOffer = {
  offer: MenuOffer;
  /** The most probable role among those that lead to the field's fill type. */
  offerRole: FieldRole;
  /** The role that a value typed into the field is saved under. */
  typedRole: FieldRole;
};

const allRoles = Object.values(FieldRoles);
const allCategories = Object.values(FormCategories);

const offersByPage = new WeakMap<AutofillPageDetails, ReadonlyMap<AutofillField, FieldOffer>>();

/**
 * Decides what the inline menu offers on each field of a frame. A field that wants nothing is left
 * out. The rules are in `field-scoring.allium`, see `classified_offer`.
 *
 * The answer is kept with the page details until `forgetMenuOffers` is called. Collected fields are
 * edited in place when the page changes, and an answer must not change halfway through a frame.
 */
export function menuOffersFor(
  pageDetails: AutofillPageDetails,
): ReadonlyMap<AutofillField, FieldOffer> {
  const known = offersByPage.get(pageDetails);
  if (known) {
    return known;
  }

  const offers = new Map<AutofillField, FieldOffer>();
  for (const { fields, changesPassword, hasCue } of classifyGroups(pageDetails)) {
    for (const { field, classification, role } of fields) {
      // The user could not tell why the menu is there. A fill that they ask for still works.
      if (field.type === "password" && !hasCue) {
        continue;
      }
      const fieldOffer = offerFor(classification, role, changesPassword);
      if (fieldOffer) {
        offers.set(field, fieldOffer);
      }
    }
  }

  offersByPage.set(pageDetails, offers);
  return offers;
}

/** Has the next question about these page details decided anew, because a field became visible. */
export function forgetMenuOffers(pageDetails: AutofillPageDetails): void {
  offersByPage.delete(pageDetails);
}

function offerFor(
  { roles, fillTypes }: FieldClassification,
  role: FieldRole,
  changesPassword: boolean,
): FieldOffer | undefined {
  const fillType = mostProbable(fillTypes);
  if (fillType === FillTypes.None) {
    return undefined;
  }

  const offerRole = likeliestRoleFor(fillType, roles);
  const offer = kindOfOffer(fillType, offerRole, role === FieldRoles.password && changesPassword);
  return {
    offer,
    offerRole,
    // A password that the menu offers to generate is a new one, even if its label only says
    // "Password".
    typedRole: offer === MenuOffers.PasswordGeneration ? FieldRoles.newPassword : role,
  };
}

function kindOfOffer(
  fillType: Exclude<FillType, "none">,
  offerRole: FieldRole,
  isPasswordToChange: boolean,
): MenuOffer {
  if (fillType === FillTypes.Card) {
    return MenuOffers.Card;
  }
  if (fillType === FillTypes.Identity) {
    return MenuOffers.Identity;
  }
  // Settled before password generation, so a close call never offers to replace this password.
  if (isPasswordToChange) {
    return MenuOffers.CurrentPasswordUpdate;
  }
  if (fillType === FillTypes.AccountCreation) {
    return offerRole === FieldRoles.password || offerRole === FieldRoles.newPassword
      ? MenuOffers.PasswordGeneration
      : MenuOffers.AccountCreationUsername;
  }
  return offerRole === FieldRoles.oneTimeCode ? MenuOffers.VerificationCode : MenuOffers.Login;
}

/**
 * The likeliest role overall may belong to another fill type: with username 0.3, email 0.3 and new
 * password 0.4 a login form's field still wants a login.
 */
function likeliestRoleFor(fillType: FillType, roles: FieldClassification["roles"]): FieldRole {
  return allRoles
    .filter((role) => allCategories.some((category) => fillTypeFor(category, role) === fillType))
    .reduce((best, role) => (roles[role] > roles[best] ? role : best));
}
