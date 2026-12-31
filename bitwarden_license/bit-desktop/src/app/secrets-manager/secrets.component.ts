import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { FormControl, ReactiveFormsModule } from "@angular/forms";
import { ActivatedRoute } from "@angular/router";
import { distinctUntilChanged, map, of, switchMap } from "rxjs";

import { OrganizationId } from "@bitwarden/common/types/guid";
import { SearchModule, SpinnerComponent, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SecretListService, SecretListState } from "./secret-list.service";
import { SecretsListComponent } from "./secrets-list.component";

/** Read-only secrets of the organization in the route, like the web vault's Secrets page. */
@Component({
  selector: "app-secrets",
  templateUrl: "./secrets.component.html",
  imports: [
    I18nPipe,
    ReactiveFormsModule,
    SearchModule,
    SecretsListComponent,
    SpinnerComponent,
    TypographyModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecretsComponent {
  private readonly secretList = inject(SecretListService);

  protected readonly searchControl = new FormControl("", { nonNullable: true });
  protected readonly search = toSignal(this.searchControl.valueChanges, { initialValue: "" });

  // `:organizationId` belongs to the parent layout route.
  private readonly organizationId$ = inject(ActivatedRoute).parent!.paramMap.pipe(
    map((params) => params.get("organizationId") as OrganizationId | null),
    distinctUntilChanged(),
  );

  protected readonly state = toSignal(
    this.organizationId$.pipe(
      switchMap((id) =>
        id ? this.secretList.list$(id) : of<SecretListState>({ status: "loading" }),
      ),
    ),
    { initialValue: { status: "loading" } },
  );
}
