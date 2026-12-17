import { Observable, of } from "rxjs";
import { map } from "rxjs/operators";

import { AutotypeFeatureFlagState } from "@bitwarden/common/desktop-native/enums/autotype-feature-flag-state.enum";
import { autotypeFeatureFlagState$ } from "@bitwarden/common/desktop-native/services/autotype-feature-flags";
import { DeviceType } from "@bitwarden/common/enums";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";

export interface AutotypeVisibility {
  /** The MVP autotype setting. Delete with PM-41067. */
  readonly mvp: boolean;
  readonly ga: boolean;
}

/** Emits which autotype setting to show. Autotype is only available on Windows. */
export function autotypeVisibility$(
  configService: ConfigService,
  device: DeviceType,
): Observable<AutotypeVisibility> {
  if (device !== DeviceType.WindowsDesktop) {
    return of({ mvp: false, ga: false });
  }
  return autotypeFeatureFlagState$(configService).pipe(
    map((state) => ({
      mvp: state === AutotypeFeatureFlagState.Mvp,
      ga: state === AutotypeFeatureFlagState.Ga,
    })),
  );
}

/** The DuckDuckGo browser integration is only available on macOS. */
export function showDuckDuckGoIntegration(device: DeviceType): boolean {
  return device === DeviceType.MacOsDesktop;
}
