import type AutofillField from "../models/autofill-field";
import type AutofillForm from "../models/autofill-form";
import type AutofillPageDetails from "../models/autofill-page-details";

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
