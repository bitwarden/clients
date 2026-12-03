// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Directive, inject, OnInit, signal } from "@angular/core";
import { ActivatedRoute, Params, Router } from "@angular/router";
import { Subject, firstValueFrom } from "rxjs";
import { first, switchMap, takeUntil } from "rxjs/operators";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { ErrorResponse } from "@bitwarden/common/models/response/error.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { extractServerErrorMessages } from "@bitwarden/common/platform/services/validation.service";

@Directive()
export abstract class BaseAcceptComponent implements OnInit {
  readonly loading = signal(true);
  authed = false;
  email: string;
  actionPromise: Promise<any>;

  protected requiredParameters: string[] = [];
  protected failedShortMessage = "inviteAcceptFailedShort";
  protected failedMessage = "inviteAcceptFailed";

  private destroy$ = new Subject<void>();
  private readonly logService = inject(LogService);

  constructor(
    protected router: Router,
    protected platformUtilService: PlatformUtilsService,
    protected i18nService: I18nService,
    protected route: ActivatedRoute,
    protected authService: AuthService,
  ) {}

  abstract authedHandler(qParams: Params): Promise<void>;

  abstract unauthedHandler(qParams: Params): Promise<void>;

  protected getErrorMessage(errorMessage: string | null): string {
    return errorMessage != null
      ? this.i18nService.t(this.failedShortMessage, errorMessage)
      : this.i18nService.t(this.failedMessage);
  }

  async ngOnInit() {
    this.route.queryParams
      .pipe(
        first(),
        switchMap(async (qParams) => {
          let error = this.requiredParameters.some(
            (e) => qParams?.[e] == null || qParams[e] === "",
          );
          let apiErrorMessage: string = null;
          if (!error) {
            this.email = qParams.email;

            const status = await firstValueFrom(this.authService.activeAccountStatus$);
            if (status !== AuthenticationStatus.LoggedOut) {
              try {
                await this.authedHandler(qParams);
              } catch (e) {
                error = true;
                this.logService.error(e);
                // Only append the server's own message; transport and client errors are developer text.
                apiErrorMessage =
                  e instanceof ErrorResponse
                    ? e.message || null
                    : (extractServerErrorMessages(e?.message)[0] ?? null);
              }
            } else {
              await this.unauthedHandler(qParams);
            }
          }

          if (error) {
            const userMessage = this.getErrorMessage(apiErrorMessage);
            this.platformUtilService.showToast("error", null, userMessage, { timeout: 10000 });
            // FIXME: Verify that this floating promise is intentional. If it is, add an explanatory comment and ensure there is proper error handling.
            // eslint-disable-next-line @typescript-eslint/no-floating-promises
            this.router.navigate(["/"]);
          }

          this.loading.set(false);
        }),
        takeUntil(this.destroy$),
      )
      .subscribe();
  }
}
