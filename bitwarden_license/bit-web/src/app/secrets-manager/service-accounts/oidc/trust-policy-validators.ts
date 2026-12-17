import { AbstractControl, ValidationErrors, ValidatorFn } from "@angular/forms";

/**
 * Client-side mirror of the server trust policy validation. The server stays authoritative; these
 * checks only give early feedback. Syntax only, no network access.
 */

export const ISSUER_MAX_LENGTH = 2000;
export const NAMESPACE_MAX_LENGTH = 63;
export const SERVICE_ACCOUNT_MAX_LENGTH = 253;

// RFC 1123 label: lowercase alphanumerics and '-', starting and ending with an alphanumeric.
const LABEL = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

export function isValidNamespace(value: string | null | undefined): boolean {
  return !!value && value.length <= NAMESPACE_MAX_LENGTH && LABEL.test(value);
}

/** RFC 1123 subdomain: dot-separated labels, at most 253 characters in total. */
export function isValidServiceAccountName(value: string | null | undefined): boolean {
  if (!value || value.length > SERVICE_ACCOUNT_MAX_LENGTH) {
    return false;
  }
  return value.split(".").every((label) => label.length <= 63 && LABEL.test(label));
}

export function isValidIssuerUrl(value: string | null | undefined): boolean {
  if (!value || value.length > ISSUER_MAX_LENGTH || value !== value.trim()) {
    return false;
  }
  if (/[?#@]/.test(value)) {
    return false;
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.protocol !== "https:" || (url.port !== "" && url.port !== "443")) {
    return false;
  }
  if (url.username !== "" || url.password !== "") {
    return false;
  }

  // The URL parser normalizes shorthand IPv4 forms (such as "0x7f.1") to dotted form and keeps IPv6
  // literals in brackets, so checking the normalized host rejects every IP literal.
  const host = url.hostname;
  if (host === "" || host.startsWith("[") || IPV4.test(host)) {
    return false;
  }
  return true;
}

const controlValidator =
  (key: string, isValid: (value: string) => boolean) =>
  (message: string): ValidatorFn =>
  (control: AbstractControl): ValidationErrors | null => {
    const value = control.value as string | null;
    if (value == null || value === "") {
      return null;
    }
    // The form field renders `message` for unknown error keys.
    return isValid(value) ? null : { [key]: { message } };
  };

/** Each factory takes the localized error message the form field should show. */
export const issuerUrlValidator = controlValidator("issuerUrl", isValidIssuerUrl);
export const namespaceValidator = controlValidator("namespace", isValidNamespace);
export const serviceAccountNameValidator = controlValidator(
  "serviceAccountName",
  isValidServiceAccountName,
);
