import { inject } from "@angular/core";
import { ActivatedRouteSnapshot, ResolveFn } from "@angular/router";

import { Translation } from "@bitwarden/components";

import { TrialInitiationCopyService } from "../trial-initiation-copy.service";
import { parseTrialInitiationParams } from "../trial-initiation-params";

export const freeTrialTextResolver: ResolveFn<Translation | null> = (
  route: ActivatedRouteSnapshot,
): Translation | null =>
  inject(TrialInitiationCopyService).getCopy(parseTrialInitiationParams(route.queryParams)).header;
