import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, output, signal } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, switchMap } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { BannerComponent, LinkModule } from "@bitwarden/components";

import {
  CERTIFICATE_EXPIRY_WARNING_DAYS,
  daysUntil,
  getCertificateData,
  isCertificateCipher,
  parseCertificate,
} from "../../utils/certificate";

export type ExpiringCertificate = {
  id: string;
  name: string;
  notAfter: Date;
  days: number;
};

export function getExpiringCertificates(ciphers: CipherView[]): ExpiringCertificate[] {
  return ciphers
    .filter((cipher) => !cipher.isDeleted && isCertificateCipher(cipher))
    .flatMap((cipher) => {
      const info = parseCertificate(getCertificateData(cipher).certificate);
      if (info == null) {
        return [];
      }
      const days = daysUntil(info.notAfter);
      return days <= CERTIFICATE_EXPIRY_WARNING_DAYS
        ? [{ id: cipher.id, name: cipher.name, notAfter: info.notAfter, days }]
        : [];
    })
    .sort((a, b) => a.notAfter.getTime() - b.notAfter.getTime());
}

@Component({
  selector: "vault-certificate-expiry-banner",
  templateUrl: "./certificate-expiry-banner.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BannerComponent, DatePipe, JslibModule, LinkModule],
})
export class CertificateExpiryBannerComponent {
  private readonly accountService = inject(AccountService);
  private readonly cipherService = inject(CipherService);

  readonly certificateSelected = output<string>();

  protected readonly dismissed = signal(false);
  protected readonly certificates = toSignal(
    this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.cipherService.cipherViews$(userId)),
      map((ciphers) => getExpiringCertificates(ciphers ?? [])),
    ),
    { initialValue: [] },
  );
}
