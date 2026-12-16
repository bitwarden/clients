import { FormControl, ValidatorFn, Validators } from "@angular/forms";

/**
 * Reports an empty field with `message` in place of the generic "Input is required.". The control
 * keeps `Validators.required` after it, which marks the field as required, and the first error is
 * the one shown.
 */
export function requiredWithMessage(message: string): ValidatorFn {
  return (control) =>
    Validators.required(control) == null ? null : { requiredWithMessage: { message } };
}

/**
 * `Validators.email` against the trimmed value, since a padded paste is trimmed before it is used.
 * An empty value is left to the required check.
 */
export function trimmedEmailWithMessage(message: string): ValidatorFn {
  return (control) => {
    const value: unknown = control.value;
    return typeof value === "string" && Validators.email(new FormControl(value.trim())) != null
      ? { trimmedEmail: { message } }
      : null;
  };
}

// A Secret Key is written in base32 without the confusable 0, 1, I, O and U.
const SECRET_KEY_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTVWXYZ";

/**
 * The SDK's own check of the Secret Key (`account_key.rs`): everything outside the alphabet is
 * dropped, then `A3` takes 34 characters and `A2` 33. The form refuses exactly what the SDK would,
 * before the account waits on the location step. An empty value is left to the required check.
 */
export function secretKeyWithMessage(message: string): ValidatorFn {
  return (control) => {
    const value: unknown = control.value;
    if (typeof value !== "string" || value.trim() === "") {
      return null;
    }
    const key = Array.from(value.toUpperCase())
      .filter((character) => SECRET_KEY_ALPHABET.includes(character))
      .join("");
    const valid =
      (key.startsWith("A3") && key.length === 34) || (key.startsWith("A2") && key.length === 33);
    return valid ? null : { secretKey: { message } };
  };
}

/** A DNS label: letters, digits and inner dashes, at most 63 characters. */
const subdomainPattern = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

/**
 * The SDK's own check of the sign-in address subdomain, after the same trim, so the form refuses
 * exactly what the SDK would before the user is asked for their Secret Key and password. An empty
 * value is left to the required check.
 */
export function subdomainWithMessage(message: string): ValidatorFn {
  return (control) => {
    const value: unknown = control.value;
    if (typeof value !== "string" || value.trim() === "") {
      return null;
    }
    return subdomainPattern.test(value.trim()) ? null : { subdomain: { message } };
  };
}
