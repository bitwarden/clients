import type AutofillField from "../models/autofill-field";
import type AutofillPageDetails from "../models/autofill-page-details";

import { classifyFields, FieldClassification, mostProbable } from "./classifier";
import { groupFields, hasCue } from "./signals";
import { FieldRole, FieldRoles, FormCategories, FormCategory } from "./types";

export type ClassifiedField = {
  field: AutofillField;
  classification: FieldClassification;
  /** The most probable role. */
  role: FieldRole;
};

/** The fields that were judged together, see `groupFields`, with what they are for. */
export type ClassifiedGroup = {
  /** The most probable category. */
  category: FormCategory;
  /**
   * Whether the form changes or resets an existing password. The saved password is the old one
   * there. A current password next to a new one says so too, because the category can be a close
   * call. New passwords that are hidden beside a visible password do not count: pages keep a sign-up
   * or reset form hidden beside their login.
   */
  changesPassword: boolean;
  /** Whether anything tells what the fields are for, see `hasCue`. */
  hasCue: boolean;
  /** In page order. */
  fields: ClassifiedField[];
};

/** Classifies a frame's fields and keeps them together with the fields they were judged with. */
export function classifyGroups(pageDetails: AutofillPageDetails): ClassifiedGroup[] {
  const classifications = classifyFields(pageDetails);
  return groupFields(pageDetails).flatMap((group) => {
    const fields = group.fields.flatMap((field) => {
      const classification = classifications.get(field.opid);
      return classification
        ? [{ field, classification, role: mostProbable(classification.roles) }]
        : [];
    });
    if (!fields.length) {
      return [];
    }
    // Every field of a group has the same categories.
    const category = mostProbable(fields[0].classification.categories);
    return [
      {
        category,
        changesPassword: changesPassword(category, fields),
        hasCue: hasCue(group),
        fields,
      },
    ];
  });
}

function changesPassword(category: FormCategory, fields: ClassifiedField[]): boolean {
  if (category === FormCategories.AccountUpdate || category === FormCategories.AccountRecovery) {
    return true;
  }
  const showsPassword = fields.some(({ field }) => field.viewable && field.type === "password");
  return (
    category !== FormCategories.AccountCreation &&
    // A hidden current password counts, so that the saved one stays out of the new password's field.
    fields.some(({ role }) => role === FieldRoles.password) &&
    fields.some(
      ({ role, field }) => role === FieldRoles.newPassword && (field.viewable || !showsPassword),
    )
  );
}
