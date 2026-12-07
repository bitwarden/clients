import { inject } from "@angular/core";
import { ResolveFn } from "@angular/router";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

export const sponsoredFamiliesTitleResolver: ResolveFn<string> = () =>
  inject(I18nService).t("acceptSponsoredFamiliesPlan");
