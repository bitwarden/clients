import { ModuleWithProviders, NgModule } from "@angular/core";
import { DefaultNoComponentGlobalConfig, GlobalConfig, TOAST_CONFIG } from "ngx-toastr";

import { ToastContainerComponent } from "./toast-container.component";
import { BitwardenToastrComponent } from "./toastr.component";

@NgModule({
  imports: [BitwardenToastrComponent, ToastContainerComponent],
  exports: [BitwardenToastrComponent, ToastContainerComponent],
})
export class ToastModule {
  static forRoot(config: Partial<BitwardenToastrConfig> = {}): ModuleWithProviders<ToastModule> {
    return {
      ngModule: ToastModule,
      providers: [
        {
          provide: TOAST_CONFIG,
          useValue: {
            default: BitwardenToastrGlobalConfig,
            config: config,
          },
        },
      ],
    };
  }
}

export interface BitwardenToastrConfig extends GlobalConfig {
  /**
   * Hovering one toast freezes every toast's timer and progress bar, and leaving resumes them with
   * the time they had left. Off, a hovered toast clears its bar and restarts with `extendedTimeOut`.
   */
  pauseAllOnHover: boolean;
}

export const BitwardenToastrGlobalConfig: BitwardenToastrConfig = {
  ...DefaultNoComponentGlobalConfig,
  toastComponent: BitwardenToastrComponent,
  tapToDismiss: false,
  timeOut: 5000,
  extendedTimeOut: 2000,
  maxOpened: 5,
  autoDismiss: true,
  progressBar: true,
  pauseAllOnHover: false,
};
