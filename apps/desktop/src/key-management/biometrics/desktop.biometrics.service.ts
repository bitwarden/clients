import { EMPTY, Observable, defer, timer } from "rxjs";
import { catchError, distinctUntilChanged, exhaustMap } from "rxjs/operators";

import { BiometricsService } from "@bitwarden/key-management";

/** How often {@link DesktopBiometricsService.canEnableBiometricUnlock$} checks again. */
const BIOMETRIC_AVAILABILITY_POLL_MS = 1000;

/**
 * This service extends the base biometrics service to provide desktop specific functions,
 * specifically for the main process.
 */
export abstract class DesktopBiometricsService extends BiometricsService {
  abstract setupBiometrics(): Promise<void>;

  /**
   * Emits whether biometric unlock can be enabled, and again whenever that changes. Availability
   * has no change events, for example when a laptop lid opens, so this polls. Skips failed checks.
   */
  canEnableBiometricUnlock$(): Observable<boolean> {
    return timer(0, BIOMETRIC_AVAILABILITY_POLL_MS).pipe(
      exhaustMap(() => defer(() => this.canEnableBiometricUnlock()).pipe(catchError(() => EMPTY))),
      distinctUntilChanged(),
    );
  }
}
