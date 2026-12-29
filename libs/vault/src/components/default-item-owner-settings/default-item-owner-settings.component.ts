import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject, input, OnInit } from "@angular/core";
import { ReactiveFormsModule } from "@angular/forms";

import { CardComponent, FormFieldModule, SelectModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DefaultItemOwnerSettingsState } from "./default-item-owner-settings-state";

/**
 * Reusable settings control allowing a user to choose a client-local default owner
 * (Personal vault or an organization) and optional default collection for newly created items.
 * Hidden when the active user has no confirmed, enabled organizations.
 */
@Component({
  selector: "vault-default-item-owner-settings",
  templateUrl: "./default-item-owner-settings.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [DefaultItemOwnerSettingsState],
  imports: [
    NgTemplateOutlet,
    ReactiveFormsModule,
    CardComponent,
    FormFieldModule,
    SelectModule,
    I18nPipe,
  ],
})
export class DefaultItemOwnerSettingsComponent implements OnInit {
  protected readonly state = inject(DefaultItemOwnerSettingsState);

  /** Optional DOM id applied to the default owner form field wrapper. */
  readonly ownerFieldId = input<string>("default-item-owner");

  /** Optional DOM id applied to the default collection form field wrapper. */
  readonly collectionFieldId = input<string>("default-item-collection");

  /** Whether to wrap the controls in a `bit-card` (useful in popup layouts). */
  readonly showCard = input<boolean>(false);

  ngOnInit(): void {
    this.state.init();
  }
}
