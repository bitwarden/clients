import { ErrorResponse } from "../../models/response/error.response";
import { I18nService } from "../abstractions/i18n.service";
import { PlatformUtilsService } from "../abstractions/platform-utils.service";
import { ValidationService as ValidationServiceAbstraction } from "../abstractions/validation.service";
import { UserFacingError } from "../errors";

export class ValidationService implements ValidationServiceAbstraction {
  constructor(
    private i18nService: I18nService,
    private platformUtilsService: PlatformUtilsService,
  ) {}

  showError(data: any): string[] {
    // Typed errors keep technical text in `message` for logs; show their translated copy instead.
    if (data instanceof UserFacingError) {
      const message = this.i18nService.t(data.userMessageKey);
      this.platformUtilsService.showToast(
        "error",
        this.i18nService.t(data.userTitleKey ?? "errorOccurred"),
        message,
      );
      return [message];
    }

    // ErrorResponse can't translate, so its 429 message is English-only.
    if (data instanceof ErrorResponse && data.statusCode === 429) {
      const message = this.i18nService.t("tooManyAttemptsDesc");
      this.platformUtilsService.showToast(
        "error",
        this.i18nService.t("tooManyAttemptsTitle"),
        message,
      );
      return [message];
    }

    const defaultErrorMessage = this.i18nService.t("unexpectedError");
    let errors: string[] = [];

    if (data != null && typeof data === "string") {
      errors.push(data);
    } else if (data == null || typeof data !== "object") {
      errors.push(defaultErrorMessage);
    } else if (data.validationErrors != null) {
      errors = errors.concat((data as ErrorResponse).getAllMessages());
    } else {
      const extracted = extractServerErrorMessages(data.message);
      if (extracted.length > 0) {
        errors = errors.concat(extracted);
      } else {
        errors.push(data.message ? data.message : defaultErrorMessage);
      }
    }

    if (errors.length === 1) {
      this.platformUtilsService.showToast("error", this.i18nService.t("errorOccurred"), errors[0]);
    } else if (errors.length > 1) {
      this.platformUtilsService.showToast("error", this.i18nService.t("errorOccurred"), errors, {
        timeout: 5000 * errors.length,
      });
    }

    return errors;
  }
}

/**
 * Attempts to extract user-friendly error messages from an error message string
 * that may contain an embedded JSON API response (e.g., SDK errors with the format
 * "[400 Bad Request] {json body}").
 */
export function extractServerErrorMessages(message: string): string[] {
  if (!message) {
    return [];
  }

  const jsonStart = message.indexOf("{");
  if (jsonStart === -1) {
    return [];
  }

  try {
    const json = JSON.parse(message.substring(jsonStart));
    const errorResponse = new ErrorResponse(json, 0);

    if (errorResponse.validationErrors != null) {
      return errorResponse.getAllMessages();
    }

    if (errorResponse.message) {
      return [errorResponse.message];
    }
  } catch {
    // Message did not contain valid JSON
  }

  return [];
}
