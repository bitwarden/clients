import { ChangeDetectionStrategy, Component, inject, input, output } from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { map, of, switchMap, tap } from "rxjs";

import { TotpService } from "@bitwarden/common/vault/abstractions/totp.service";
import { TotpInfo } from "@bitwarden/common/vault/services/totp.service";
import { TypographyModule } from "@bitwarden/components";

@Component({
  selector: "[bitTotpCountdown]",
  templateUrl: "totp-countdown.component.html",
  imports: [TypographyModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BitTotpCountdownComponent {
  private readonly totpService = inject(TotpService);

  /** The TOTP key. An empty or missing key shows no countdown. */
  readonly totpKey = input<string | undefined>();

  readonly sendCopyCode = output<Pick<TotpInfo, "totpCode" | "totpCodeFormatted">>();

  /**
   * Represents TOTP information including display formatting and timing
   */
  protected readonly totpInfo = toSignal(
    toObservable(this.totpKey).pipe(
      switchMap((totpKey) =>
        totpKey
          ? this.totpService.getCode$(totpKey).pipe(
              map((response) => {
                const epoch = Math.round(new Date().getTime() / 1000.0);
                const mod = epoch % response.period;

                return {
                  totpCode: response.code,
                  totpCodeFormatted: this.formatTotpCode(response.code),
                  totpSec: response.period - mod,
                  totpDash: +(Math.round(((60 / response.period) * mod + "e+2") as any) + "e-2"),
                  totpLow: response.period - mod <= 7,
                } as TotpInfo;
              }),
              tap((totpInfo) => {
                if (totpInfo.totpCode && totpInfo.totpCode.length > 4) {
                  this.sendCopyCode.emit({
                    totpCode: totpInfo.totpCode,
                    totpCodeFormatted: totpInfo.totpCodeFormatted,
                  });
                }
              }),
            )
          : of(undefined),
      ),
    ),
  );

  private formatTotpCode(code: string): string {
    if (code.length > 4) {
      const half = Math.floor(code.length / 2);
      return code.substring(0, half) + " " + code.substring(half);
    }
    return code;
  }
}
