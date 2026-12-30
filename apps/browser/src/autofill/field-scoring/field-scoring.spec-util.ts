import type AutofillField from "../models/autofill-field";
import type AutofillForm from "../models/autofill-form";
import type AutofillPageDetails from "../models/autofill-page-details";

import type { FieldClassification } from "./classifier";
import { FieldRole, FieldRoles, FillType, FillTypes, FormCategories, FormCategory } from "./types";

/** A collected text input with no telling attribute. Pass only what the test is about. */
export function fieldWith(properties: Partial<AutofillField> = {}): AutofillField {
  return {
    opid: "field",
    elementNumber: 0,
    viewable: true,
    htmlID: null,
    htmlName: null,
    htmlClass: null,
    tabindex: null,
    title: null,
    tagName: "input",
    type: "text",
    form: "form",
    ...properties,
  };
}

/**
 * What the collector keeps of a dropdown's options: the text without spaces and punctuation, and the
 * value. The value is the text itself unless given.
 */
export function optionsOf(options: string[], values: string[] = options) {
  return {
    options: options.map((option, index) => [
      option.toLowerCase().replace(/[\s~`!@$%^&#*()\-_+=:;'"[\]|\\,<.>?]/g, ""),
      values[index],
    ]),
  };
}

/** A collected form with no telling attribute. */
export function formWith(properties: Partial<AutofillForm> = {}): AutofillForm {
  return {
    opid: "form",
    htmlName: "",
    htmlID: "",
    htmlAction: "",
    htmlMethod: "post",
    htmlClass: "",
    htmlAncestorHeadings: [],
    ...properties,
  };
}

/** Page details with these fields. A field without an `opid` gets one from its position. */
export function pageWith(
  fields: Partial<AutofillField>[],
  forms: AutofillForm[] = [formWith()],
): AutofillPageDetails {
  return {
    title: "",
    url: "https://example.com",
    documentUrl: "https://example.com",
    collectedTimestamp: 0,
    forms: Object.fromEntries(forms.map((form) => [form.opid, form])),
    fields: fields.map((field, index) =>
      fieldWith({ opid: `field-${index}`, elementNumber: index, ...field }),
    ),
  };
}

/** How a test wants a field classified. */
export type ClassificationSummary = {
  category: FormCategory;
  /** The fill type, or how probable each one is. Those left out have no chance. */
  fillType: FillType | Partial<Record<FillType, number>>;
  /** How probable each role is. Roles left out have no chance. */
  roles: Partial<Record<FieldRole, number>>;
};

export function classificationOf({
  category,
  fillType,
  roles,
}: ClassificationSummary): FieldClassification {
  return {
    roles: probabilitiesOf(FieldRoles, roles),
    categories: probabilitiesOf(FormCategories, { [category]: 1 }),
    fillTypes: probabilitiesOf(
      FillTypes,
      typeof fillType === "string" ? { [fillType]: 1 } : fillType,
    ),
  };
}

function probabilitiesOf<Name extends string>(
  names: Record<string, Name>,
  known: Partial<Record<Name, number>>,
): Record<Name, number> {
  return Object.fromEntries(
    Object.values<Name>(names).map((name) => [name, known[name] ?? 0]),
  ) as Record<Name, number>;
}
