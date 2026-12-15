import { ActivatedRouteSnapshot, ResolveFn } from "@angular/router";

import { Translation } from "@bitwarden/components";

import { getTrialInitiationCopy } from "../trial-initiation-copy";
import { parseTrialInitiationParams } from "../trial-initiation-params";

export const freeTrialTextResolver: ResolveFn<Translation | null> = (
  route: ActivatedRouteSnapshot,
): Translation | null =>
  getTrialInitiationCopy(parseTrialInitiationParams(route.queryParams)).header;
