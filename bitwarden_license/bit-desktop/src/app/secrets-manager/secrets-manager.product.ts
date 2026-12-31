import { inject } from "@angular/core";
import { map, Observable } from "rxjs";

import { DesktopProduct } from "@bitwarden/desktop/app/layout/product-switcher/desktop-product-switcher.component";

import { SecretsManagerAccessService } from "./secrets-manager-access.service";

export const SECRETS_MANAGER_ROUTE = "secrets-manager";

export const secretsManagerProduct: DesktopProduct = {
  name: "secretsManager",
  icon: "bwi-cli",
  route: `/${SECRETS_MANAGER_ROUTE}`,
};

/** Offers Secrets Manager in the product switcher while the active account has access. */
export function productsFactory(): Observable<DesktopProduct[]> {
  return inject(SecretsManagerAccessService).allowed$.pipe(
    map((allowed) => (allowed ? [secretsManagerProduct] : [])),
  );
}
