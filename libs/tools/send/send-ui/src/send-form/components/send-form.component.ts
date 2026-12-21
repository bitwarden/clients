import { AsyncPipe } from "@angular/common";
import {
  AfterViewInit,
  Component,
  computed,
  DestroyRef,
  effect,
  input,
  output,
  signal,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed, toObservable, toSignal } from "@angular/core/rxjs-interop";
import { ReactiveFormsModule } from "@angular/forms";
import { combineLatest, map, switchMap } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { filterOutNullish } from "@bitwarden/common/vault/utils/observable-utilities";
import {
  AsyncActionsModule,
  BitSubmitDirective,
  ButtonComponent,
  ButtonModule,
  CalloutComponent,
  CardComponent,
  CopyClickDirective,
  FormFieldModule,
  ItemModule,
  SelectModule,
  ToastService,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";
import { ItemDetailsV2Component } from "@bitwarden/vault";

import { toSendItemVaultViews } from "../../utils/send-item-vault-views";
import { SendFormConfig } from "../abstractions/send-form-config.service";
import { SendFormService } from "../abstractions/send-form.service";

import { SendDetailsComponent } from "./send-details/send-details.component";

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "tools-send-form",
  templateUrl: "./send-form.component.html",
  providers: [],
  imports: [
    AsyncActionsModule,
    JslibModule,
    TypographyModule,
    ItemModule,
    FormFieldModule,
    ReactiveFormsModule,
    SelectModule,
    SendDetailsComponent,
    I18nPipe,
    CopyClickDirective,
    ButtonModule,
    CardComponent,
    ItemDetailsV2Component,
    AsyncPipe,
    CalloutComponent,
  ],
})
export class SendFormComponent implements AfterViewInit {
  private readonly bitSubmit = viewChild.required(BitSubmitDirective);

  /** The form ID to use for the form. Used to connect it to a submit button. */
  readonly formId = input.required<string>();

  /**
   * The configuration for the add/edit form. Used to determine which controls are shown and what values are available.
   */
  readonly config = input.required<SendFormConfig>();

  /** Optional submit button that will be disabled or marked as loading when the form is submitting. */
  readonly submitBtn = input<ButtonComponent>();

  protected readonly editing = input<boolean>();
  private readonly environment = toSignal(this.envService.environment$);
  protected readonly sendLink = computed(() => {
    const env = this.environment();
    if (!env) {
      return "";
    }
    return (
      env.getSendUrl() +
      this.sendFormService.originalSendView()?.accessId +
      "/" +
      this.sendFormService.originalSendView()?.urlB64Key
    );
  });

  /** Event emitted when the send is created successfully. */
  readonly onSendCreated = output<SendView>();

  /** Event emitted when the send is updated successfully. */
  readonly onSendUpdated = output<SendView>();

  /** Event emitted when the user requests to open the password generator. */
  readonly openPasswordGenerator = output<void>();

  /** Event emitted when the user requests to view the item of an item-type Send. Outputs the cipher ID */
  readonly onGoToItem = output<string>();

  readonly sendDetailsComponent = viewChild(SendDetailsComponent);

  protected readonly loading = signal(true);

  SendType = SendType;

  /**
   * Whether the send being edited is disabled by policy.
   * Used in the template to show a warning banner.
   */
  protected readonly sendDisabled = computed(
    () => this.sendFormService.originalSendView()?.disabled ?? false,
  );

  /**
   * Detects whether an item Send's cipher has been deleted, which means that the Send
   * itself will be deleted the next time the cleanup job runs.
   */
  protected itemSendItemDeleted = combineLatest([
    toObservable(this.sendFormService.originalSendView),
    this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.cipherService.cipherViews$(userId).pipe(filterOutNullish())),
    ),
  ]).pipe(
    map(([sendView, cipherViews]) => {
      if (sendView?.type !== SendType.Item || !sendView.data?.metadata?.itemId) {
        return false;
      }
      return !cipherViews?.some((cv) => cv.id === sendView.data?.metadata?.itemId);
    }),
  );

  /** Vault view models for the item this Send was created from, used to render its item details. */
  protected readonly itemViews = computed(() =>
    toSendItemVaultViews(this.sendFormService.originalSendView()?.data),
  );

  constructor(
    protected sendFormService: SendFormService,
    private toastService: ToastService,
    private i18nService: I18nService,
    private destroyRef: DestroyRef,
    private envService: EnvironmentService,
    private accountService: AccountService,
    private cipherService: CipherService,
  ) {
    // We need to reinitialize the form any time the config input changes
    effect(() => {
      const config = this.config();
      if (config) {
        void this.init();
      }
    });
  }

  ngAfterViewInit(): void {
    this.bitSubmit()
      .loading$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((loading) => {
        this.submitBtn()?.loading.set(loading);
      });
    this.bitSubmit()
      .disabled$.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((disabled) => {
        this.submitBtn()?.disabled.set(disabled);
      });
  }

  async init() {
    this.loading.set(true);
    await this.sendFormService.initializeSendForm(this.config());
    this.loading.set(false);
  }

  submit = async () => {
    const sendView = await this.sendFormService.submitSendForm();

    // Send form had errors
    if (!sendView) {
      return;
    }

    if (this.config().mode === "add") {
      this.onSendCreated.emit(sendView);
      return;
    }

    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("editedItem"),
    });
    this.onSendUpdated.emit(sendView);
  };

  async goToItem() {
    const cipher = this.sendFormService.originalSendView()?.data.data;
    if (!cipher) {
      this.toastService.showToast({
        message: this.i18nService.t("unableToDetermineItemId"),
        variant: "error",
      });
      return;
    }
    this.onGoToItem.emit(cipher.id);
  }
}
