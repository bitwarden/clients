import { inject, Injectable } from "@angular/core";
import { catchError, defer, map, Observable, of, startWith } from "rxjs";

import { SecretService, SecretView } from "@bitwarden/bit-sm";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";

export type SecretDetailState =
  { status: "loading" } | { status: "loaded"; secret: SecretView } | { status: "error" };

/**
 * Loads one secret, value included, for the read-only desktop view. Values are fetched only
 * when the user asks to see or copy one, and nothing is cached.
 */
@Injectable()
export class SecretDetailService {
  private readonly secretService = inject(SecretService);
  private readonly logService = inject(LogService);

  /** Emits `loading`, then the decrypted secret or `error`. Fetches once per subscription. */
  secret$(secretId: string): Observable<SecretDetailState> {
    return defer(() => this.secretService.getBySecretId(secretId)).pipe(
      map((secret): SecretDetailState => ({ status: "loaded", secret })),
      catchError(() => {
        this.logFailure();
        return of<SecretDetailState>({ status: "error" });
      }),
      startWith<SecretDetailState>({ status: "loading" }),
    );
  }

  /** The decrypted value, or `undefined` if it could not be loaded. */
  async value(secretId: string): Promise<string | undefined> {
    try {
      const secret = await this.secretService.getBySecretId(secretId);
      return secret.value;
    } catch {
      this.logFailure();
      return undefined;
    }
  }

  private logFailure() {
    // Deliberately omit the error: it may echo server or decrypted content.
    this.logService.error("Failed to load a Secrets Manager secret.");
  }
}
