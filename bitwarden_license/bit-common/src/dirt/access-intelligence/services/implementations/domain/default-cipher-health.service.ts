import {
  catchError,
  first,
  forkJoin,
  from,
  map,
  mergeMap,
  Observable,
  of,
  switchMap,
  toArray,
} from "rxjs";

import { AuditService } from "@bitwarden/common/abstractions/audit.service";
import { CipherHealthView } from "@bitwarden/common/dirt/models/view";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import {
  PasswordStrengthScorer,
  PasswordStrengthServiceAbstraction,
} from "@bitwarden/common/tools/password-strength";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { LogService } from "@bitwarden/logging";

import { flowTimer, measureFlowStep } from "../../../utils/measure-flow-step.operator";
import { CipherHealthService } from "../../abstractions/cipher-health.service";

/**
 * One password group's analysis: the exposure result shared by the whole group, plus a strength
 * score per cipher in it. Carries the password so the group can be found again when assembling.
 */
type PasswordGroupHealth = {
  password: string;
  exposedCount: number;
  failed: boolean;
  strengthByCipherId: Map<string, number | undefined>;
};

/**
 * Default implementation of CipherHealthService.
 *
 * Runs one of two exposure-lookup paths depending on
 * {@link FeatureFlag.AccessIntelligencePerformanceAtScale}, so a baseline run can be measured
 * against the grouped one. Both emit the same measurement step name.
 */
export class DefaultCipherHealthService extends CipherHealthService {
  /** Only the flag-off path limits concurrency here; the grouped path defers to {@link AuditService}. */
  private readonly MAX_CONCURRENT_HIBP_CALLS = 5;

  constructor(
    private auditService: AuditService,
    private passwordStrengthService: PasswordStrengthServiceAbstraction,
    private configService: ConfigService,
    private logService: LogService,
  ) {
    super();
  }

  checkCipherHealth(ciphers: CipherView[]): Observable<Map<string, CipherHealthView>> {
    const validCiphers = ciphers.filter((c) => this.isValidCipher(c));

    if (validCiphers.length === 0) {
      return of(new Map());
    }

    return this.configService
      .getFeatureFlag$(FeatureFlag.AccessIntelligencePerformanceAtScale)
      .pipe(
        first(),
        // checkHealthPerCipher is the measurement baseline; checkHealthPerCipherOptimized is the improvement.
        switchMap((dedupeLookups) =>
          dedupeLookups
            ? this.checkHealthPerCipherOptimized(validCiphers)
            : this.checkHealthPerCipher(validCiphers),
        ),
      );
  }

  private detectPasswordReuse(ciphers: CipherView[]): Observable<Map<string, string[]>> {
    const measureStep = flowTimer(this.logService);
    const passwordMap = new Map<string, string[]>();

    ciphers.forEach((cipher) => {
      if (!this.isValidCipher(cipher)) {
        return;
      }

      const password = this.getCipherPassword(cipher);
      if (!password) {
        return;
      }

      if (!passwordMap.has(password)) {
        passwordMap.set(password, []);
      }
      passwordMap.get(password)!.push(cipher.id);
    });

    // Only keep passwords that are reused (2+ ciphers)
    const reuseMap = new Map<string, string[]>();
    passwordMap.forEach((cipherIds, password) => {
      if (cipherIds.length > 1) {
        reuseMap.set(password, cipherIds);
      }
    });

    measureStep("Generate: reused password check complete", [["itemCount", ciphers.length]]);

    return of(reuseMap);
  }

  // ---- Pre-optimized flow: one HIBP lookup per cipher ----

  private checkSingleCipherHealthInternal(
    cipher: CipherView,
    addPadding: boolean,
  ): Observable<CipherHealthView> {
    const password = this.getCipherPassword(cipher);
    if (!password) {
      return of(
        new CipherHealthView({
          cipherId: cipher.id,
          hasWeakPassword: false,
          hasReusedPassword: false,
          hasExposedPassword: false,
          exposedCount: 0,
          reuseCount: 0,
        }),
      );
    }

    return from(this.passwordStrengthService.passwordStrengthScorer()).pipe(
      switchMap((score) => {
        const weakPasswordScore = this.getPasswordStrength(cipher, score);
        const hasWeakPassword = weakPasswordScore != null && weakPasswordScore <= 2;
        return from(this.auditService.passwordLeaked(password, addPadding)).pipe(
          map((exposedCount) => ({ exposedCount, hasWeakPassword, weakPasswordScore })),
        );
      }),
      map(({ exposedCount, hasWeakPassword, weakPasswordScore }) => {
        return new CipherHealthView({
          cipherId: cipher.id,
          hasWeakPassword,
          hasReusedPassword: false, // Will be set by caller if checking multiple ciphers
          reuseCount: 0, // Will be set by caller if checking multiple ciphers
          hasExposedPassword: exposedCount > 0,
          exposedCount,
          weakPasswordScore,
        });
      }),
    );
  }

  private getPasswordStrength(
    cipher: CipherView,
    score: PasswordStrengthScorer,
  ): number | undefined {
    if (!this.isValidCipher(cipher)) {
      return undefined;
    }

    const password = this.getCipherPassword(cipher);
    if (!password) {
      return undefined;
    }

    // Extract username parts for better strength analysis
    const userInput = Utils.isNullOrWhitespace(cipher.login.username)
      ? undefined
      : this.extractUsernameParts(cipher.login.username!);

    return score(
      password,
      undefined, // No email available in this context
      userInput,
    ).score;
  }

  private extractUsernameParts(cipherUsername: string): string[] {
    const atPosition = cipherUsername.indexOf("@");
    const userNameToProcess =
      atPosition > -1 ? cipherUsername.substring(0, atPosition) : cipherUsername;

    return userNameToProcess
      .trim()
      .toLowerCase()
      .split(/[^A-Za-z0-9]/);
  }

  private getCipherPassword(cipher: CipherView): string | undefined {
    return cipher.login?.password || undefined;
  }

  private isValidCipher(cipher: CipherView): boolean {
    const { type, login, isDeleted, viewPassword } = cipher;
    if (
      type !== CipherType.Login ||
      login?.password == null ||
      login.password === "" ||
      isDeleted ||
      !viewPassword
    ) {
      return false;
    }
    return true;
  }

  private checkHealthPerCipher(
    validCiphers: CipherView[],
  ): Observable<Map<string, CipherHealthView>> {
    const passwordReuseMap$ = this.detectPasswordReuse(validCiphers);

    // Measured as a batch; per-cipher entries would swamp the performance panel.
    const healthChecks$ = from(validCiphers).pipe(
      mergeMap(
        (cipher) => this.checkSingleCipherHealthInternal(cipher, true),
        this.MAX_CONCURRENT_HIBP_CALLS,
      ),
      toArray(),
      measureFlowStep(
        this.logService,
        "Generate: password strength and breach checks complete",
        (results) => [
          ["itemCount", results.length],
          ["concurrencyLimit", this.MAX_CONCURRENT_HIBP_CALLS],
        ],
      ),
    );

    return forkJoin({
      reuseMap: passwordReuseMap$,
      healthResults: healthChecks$,
    }).pipe(
      map(({ reuseMap, healthResults }) => {
        const measureStep = flowTimer(this.logService);
        const healthMap = new Map<string, CipherHealthView>();

        healthResults.forEach((health) => {
          const password = this.getCipherPassword(
            validCiphers.find((c) => c.id === health.cipherId)!,
          );
          const reusedCipherIds = password ? reuseMap.get(password) : undefined;
          health.hasReusedPassword = reusedCipherIds ? reusedCipherIds.length > 1 : false;
          health.reuseCount = reusedCipherIds ? reusedCipherIds.length : 0;

          healthMap.set(health.cipherId, health);
        });

        measureStep("Generate: health and reuse combined", [["itemCount", healthResults.length]]);

        return healthMap;
      }),
    );
  }

  // ---- Optimized flow: one HIBP lookup per distinct password ----

  /** One exposure lookup per distinct password. */
  private checkHealthPerCipherOptimized(
    validCiphers: CipherView[],
  ): Observable<Map<string, CipherHealthView>> {
    // One grouping drives everything below: the exposure lookups, the reuse counts, and the
    // password each cipher maps back to. Reuse is the premise of the report, so grouping first
    // means the number of lookups tracks distinct passwords rather than cipher count.
    const ciphersByPassword = this.groupByPassword(validCiphers);

    return from(Array.from(ciphersByPassword.entries())).pipe(
      mergeMap(([password, cipherGroup]) => this.analyzeGroupOptimized(password, cipherGroup)),
      toArray(),
      measureFlowStep(
        this.logService,
        "Generate: password strength and breach checks complete",
        (groupHealths) => [
          ["itemCount", groupHealths.length],
          ["cipherCount", validCiphers.length],
        ],
      ),
      map((groupHealths) => this.buildHealthMapOptimized(ciphersByPassword, groupHealths)),
    );
  }

  /** Groups ciphers by their password. Ciphers without one are dropped. */
  private groupByPassword(ciphers: CipherView[]): Map<string, CipherView[]> {
    const grouped = new Map<string, CipherView[]>();

    for (const cipher of ciphers) {
      const password = this.getCipherPassword(cipher);
      if (!password) {
        continue;
      }

      const cipherGroup = grouped.get(password);
      if (cipherGroup) {
        cipherGroup.push(cipher);
      } else {
        grouped.set(password, [cipher]);
      }
    }

    return grouped;
  }

  /**
   * Analyzes one password group: looks up its exposure count and scores each cipher's strength.
   *
   * Never errors: a failed lookup reports zero, so one unreachable request cannot cancel the batch
   * and discard every lookup that already succeeded.
   */
  private analyzeGroupOptimized(
    password: string,
    cipherGroup: CipherView[],
  ): Observable<PasswordGroupHealth> {
    return from(this.auditService.passwordLeakedStrict(password, false)).pipe(
      map((exposedCount) => ({ exposedCount, failed: false })),
      catchError(() => of({ exposedCount: 0, failed: true })),
      switchMap(async ({ exposedCount, failed }) => ({
        password,
        exposedCount,
        failed,
        // Scored inside the fan-out on purpose. zxcvbn is synchronous and costs roughly a
        // millisecond per cipher, so scoring the whole vault after the last lookup returns lands as
        // one visible ~1s freeze. Here each group's scoring fills a gap between network responses.
        strengthByCipherId: this.scoreGroupOptimized(
          cipherGroup,
          await this.passwordStrengthService.passwordStrengthScorer(),
        ),
      })),
    );
  }

  private scoreGroupOptimized(
    cipherGroup: CipherView[],
    score: PasswordStrengthScorer,
  ): Map<string, number | undefined> {
    const strengthByCipherId = new Map<string, number | undefined>();
    // All ciphers share the same password; username is the only other zxcvbn input, so score
    // once per distinct username and reuse for ciphers that share it.
    const scoreByUsername = new Map<string | undefined, number | undefined>();

    for (const cipher of cipherGroup) {
      const username = Utils.isNullOrWhitespace(cipher.login.username)
        ? undefined
        : cipher.login.username!;
      if (!scoreByUsername.has(username)) {
        scoreByUsername.set(username, this.getPasswordStrength(cipher, score));
      }
      strengthByCipherId.set(cipher.id, scoreByUsername.get(username));
    }

    return strengthByCipherId;
  }

  /**
   * Fans each group's exposure result back out across every cipher sharing the password, and folds
   * in the strength scores computed during the fan-out.
   */
  private buildHealthMapOptimized(
    ciphersByPassword: Map<string, CipherView[]>,
    groupHealths: PasswordGroupHealth[],
  ): Map<string, CipherHealthView> {
    const failed = groupHealths.filter((g) => g.failed);

    if (failed.length > 0) {
      const affectedCiphers = failed.reduce(
        (total, g) => total + (ciphersByPassword.get(g.password)?.length ?? 0),
        0,
      );
      this.logService.warning(
        `[DefaultCipherHealthService] ${failed.length} of ${groupHealths.length} exposure lookups failed, affecting ${affectedCiphers} ciphers; those passwords are reported as not exposed.`,
      );
    }

    const healthMap = new Map<string, CipherHealthView>();

    for (const { password, exposedCount, strengthByCipherId } of groupHealths) {
      const cipherGroup = ciphersByPassword.get(password) ?? [];
      // A password held by a single cipher is not reuse, and reports a count of zero rather than one.
      const reuseCount = cipherGroup.length > 1 ? cipherGroup.length : 0;

      for (const cipher of cipherGroup) {
        const weakPasswordScore = strengthByCipherId.get(cipher.id);

        healthMap.set(
          cipher.id,
          new CipherHealthView({
            cipherId: cipher.id,
            hasWeakPassword: weakPasswordScore != null && weakPasswordScore <= 2,
            hasReusedPassword: reuseCount > 1,
            reuseCount,
            hasExposedPassword: exposedCount > 0,
            exposedCount,
            weakPasswordScore,
          }),
        );
      }
    }

    return healthMap;
  }
}
