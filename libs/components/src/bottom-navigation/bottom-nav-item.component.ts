import {
  ChangeDetectionStrategy,
  Component,
  computed,
  contentChild,
  ElementRef,
  inject,
  input,
  viewChild,
} from "@angular/core";
import { RouterModule } from "@angular/router";

import { BitSvg } from "@bitwarden/assets/svg";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { A11yTitleDirective } from "../a11y";
import { BerryComponent } from "../berry";
import { SvgModule } from "../svg";

/**
 * A single destination inside `bit-bottom-navigation`. The label is projected content.
 * Project a `bit-berry` to show a status indicator over the icon.
 */
@Component({
  selector: "bit-bottom-nav-item",
  templateUrl: "bottom-nav-item.component.html",
  imports: [RouterModule, SvgModule, A11yTitleDirective],
  host: {
    class: "tw-flex-1 tw-relative",
    role: "listitem",
  },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BottomNavItemComponent {
  private readonly i18nService = inject(I18nService);
  private readonly labelText = viewChild<ElementRef<HTMLElement>>("labelText");

  readonly route = input.required<string | any[]>();
  readonly icon = input.required<BitSvg>();
  readonly iconActive = input.required<BitSvg>();
  private readonly berry = contentChild(BerryComponent);
  protected readonly hasBerry = computed(() => !!this.berry());
  /** Accessible name override. Defaults to the projected label text. */
  readonly label = input<string>();

  protected readonly buttonTitle = computed(() => {
    const labelText = this.label() ?? this.labelText()?.nativeElement.textContent?.trim() ?? "";
    // A premium berry points out a feature; it is not a notification, and is not announced as one.
    const berry = this.berry();
    const notification = berry != null && berry.variant() !== "premium";
    return notification ? this.i18nService.t("labelWithNotification", labelText) : labelText;
  });
}
