import { animate, state, style, transition, trigger } from "@angular/animations";
import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { Toast as BaseToastrComponent, ToastPackage, ToastrService } from "ngx-toastr";

import { ToastComponent } from "./toast.component";

/**
 * Toasts are ephemeral notifications. They most often communicate the result of a user action. Due to their ephemeral nature, long messages and critical alerts should not utilize toasts.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <bit-toast
      [title]="options?.payload?.title"
      [variant]="options?.payload?.variant"
      [message]="options?.payload?.message"
      [progressWidth]="width()"
      (onClose)="remove()"
    ></bit-toast>
  `,
  animations: [
    trigger("flyInOut", [
      state("inactive", style({ opacity: 0 })),
      state("active", style({ opacity: 1 })),
      state("removed", style({ opacity: 0 })),
      transition("inactive => active", animate("{{ easeTime }}ms {{ easing }}")),
      transition("active => removed", animate("{{ easeTime }}ms {{ easing }}")),
    ]),
  ],
  imports: [ToastComponent],
})
export class BitwardenToastrComponent extends BaseToastrComponent {
  private readonly paused = signal(false);

  constructor(toastrService: ToastrService, toastPackage: ToastPackage) {
    super(toastrService, toastPackage);
  }

  override stickAround(): void {
    if (!this.pauseAllOnHover()) {
      return super.stickAround();
    }
    this.forEachToast((toast) => toast.pause());
  }

  override delayedHideToast(): void {
    if (!this.pauseAllOnHover()) {
      return super.delayedHideToast();
    }
    this.forEachToast((toast) => toast.resume());
  }

  private pauseAllOnHover(): boolean {
    return "pauseAllOnHover" in this.options && this.options.pauseAllOnHover === true;
  }

  override remove(): void {
    // A removed toast gets no mouseleave, so the toasts it paused would stay paused.
    if (this.paused()) {
      this.paused.set(false);
      this.forEachToast((toast) => toast.resume());
    }
    super.remove();
  }

  /** Freezes the progress bar, where the base clears it. */
  private pause(): void {
    const width = this.width();
    // Queued toasts and bars before their first or after their last tick have no time left to keep.
    if (this.state().value !== "active" || width <= 0) {
      return;
    }
    super.stickAround();
    this.width.set(width);
    this.paused.set(true);
  }

  /** Resumes with the time that was left, where the base starts the extended timeout. */
  private resume(): void {
    // The base does not clear running timers, so resuming a toast that never paused would double them.
    if (!this.paused()) {
      return;
    }
    this.paused.set(false);
    this.options.extendedTimeOut = (this.width() / 100) * this.originalTimeout;
    super.delayedHideToast();
    // The progress bar measures against `timeOut`, which the base just set to the time left.
    this.options.timeOut = this.originalTimeout;
    // The base blanks the width until its next tick; moving straight onto another toast would pause on that.
    this.updateProgress();
  }

  private forEachToast(fn: (toast: BitwardenToastrComponent) => void): void {
    for (const { portal } of this.toastrService.toasts) {
      if (portal.instance instanceof BitwardenToastrComponent) {
        fn(portal.instance);
      }
    }
  }
}
