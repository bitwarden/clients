import { ChangeDetectionStrategy, Component, input } from "@angular/core";

import { SegmentedCardComponent, TypographyModule } from "@bitwarden/components";

let nextId = 0;

/**
 * A titled card of setting rows. Each projected row must be a direct child, so the card draws a
 * divider between rows.
 */
@Component({
  selector: "app-settings-group",
  template: `
    <h3
      [id]="headingId"
      bitTypography="h6"
      class="tw-mb-3 tw-px-1 tw-font-semibold tw-text-fg-heading"
    >
      {{ heading() }}
    </h3>
    <bit-card-segmented><ng-content /></bit-card-segmented>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SegmentedCardComponent, TypographyModule],
  host: {
    role: "group",
    class: "tw-mb-8 tw-block",
    "[attr.aria-labelledby]": "headingId",
  },
})
export class SettingsGroupComponent {
  readonly heading = input.required<string>();

  protected readonly headingId = `settings-group-heading-${nextId++}`;
}
