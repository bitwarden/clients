// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { DragDropModule } from "@angular/cdk/drag-drop";
import {
  Component,
  computed,
  effect,
  ElementRef,
  EventEmitter,
  forwardRef,
  Input,
  input,
  Output,
  signal,
  untracked,
  ViewChild,
  viewChild,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  AbstractControl,
  ControlValueAccessor,
  FormBuilder,
  NG_VALIDATORS,
  NG_VALUE_ACCESSOR,
  ReactiveFormsModule,
  ValidationErrors,
  Validator,
} from "@angular/forms";
import { catchError, EMPTY, map, take } from "rxjs";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import {
  DESKTOP_APP_URI_PREFIX,
  DesktopAutotypePairingUri,
} from "@bitwarden/common/desktop-native/models/desktop-autotype-pairing-uri";
import {
  UriMatchStrategy,
  UriMatchStrategySetting,
} from "@bitwarden/common/models/domain/domain-service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { SdkBoundedRegexMatcher } from "@bitwarden/common/vault/utils/bounded-regex-matcher";
import {
  DialogService,
  FormFieldModule,
  IconButtonModule,
  LinkModule,
  PopoverModule,
  SelectComponent,
  SelectModule,
} from "@bitwarden/components";

import { regexErrorMessageKey, savedRegexWarningKey } from "../regex-validation-messages";

import { AdvancedUriOptionDialogComponent } from "./advanced-uri-option-dialog.component";

/** How a desktop app row was created */
export const DesktopAppRow = Object.freeze({
  /** Loaded from the cipher with a desktop app URI */
  Saved: "saved",
  /** Added by the user as a desktop app */
  New: "new",
} as const);
export type DesktopAppRow = (typeof DesktopAppRow)[keyof typeof DesktopAppRow];

// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  selector: "vault-autofill-uri-option",
  templateUrl: "./uri-option.component.html",
  host: {
    class:
      "tw-flex tw-flex-col tw-p-3 -tw-mx-3 tw-gap-4 tw-bg-background tw-text-main tw-rounded-lg first:-tw-mt-3 last-of-type:tw-mb-0",
  },
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => UriOptionComponent),
      multi: true,
    },
    { provide: NG_VALIDATORS, useExisting: forwardRef(() => UriOptionComponent), multi: true },
  ],
  imports: [
    DragDropModule,
    FormFieldModule,
    ReactiveFormsModule,
    IconButtonModule,
    JslibModule,
    LinkModule,
    PopoverModule,
    SelectModule,
  ],
})
export class UriOptionComponent implements ControlValueAccessor, Validator {
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @ViewChild("uriInput")
  private inputElement: ElementRef<HTMLInputElement>;

  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @ViewChild("matchDetectionSelect")
  private matchDetectionSelect: SelectComponent<UriMatchStrategySetting>;

  private regexMatcher?: SdkBoundedRegexMatcher;
  private savedValue?: { uri: string; matchDetection: UriMatchStrategySetting | null };
  private resolvedDefaultMatchDetection: UriMatchStrategySetting | null = null;

  /** Why an already-saved pattern won't match; shown as a warning so the item stays saveable. */
  protected savedRegexWarning: string | null = null;

  private readonly appSelect = viewChild<SelectComponent<string>>("appSelect");

  protected uriForm = this.formBuilder.group({
    uri: [null as string, (control: AbstractControl<string>) => this.validateRegex(control.value)],
    matchDetection: [null as UriMatchStrategySetting],
  });

  /** The row's URI, as last written by the parent form or selected by the user */
  private readonly currentUri = signal<string | null>(null);

  /** The pairing of the row's URI, or `null` if it isn't a valid pairing URI */
  private readonly currentPairing = computed(() => {
    const uri = this.currentUri();
    return uri == null ? null : DesktopAutotypePairingUri.fromString(uri);
  });

  /**
   * The desktop app of the row's URI, so the dropdown shows the app's name:
   * - A saved desktop app keeps its saved URI. One that isn't a valid pairing URI is labeled as an
   *   unsupported pairing if it's of a major version this client doesn't read, or as an invalid
   *   pairing otherwise.
   * - A new desktop app row keeps the app the user selected, even after a new list of running apps
   *   arrives.
   */
  private readonly currentAppOption = computed(() => {
    const uri = this.currentUri();
    const appName = this.currentPairing()?.data.appData.name;

    switch (this.desktopAppRow()) {
      case DesktopAppRow.Saved: {
        if (uri == null) {
          return null;
        }

        const label =
          appName ??
          (DesktopAutotypePairingUri.hasUnsupportedVersion(uri)
            ? this.i18nService.t("unsupportedAppPairing")
            : this.i18nService.t("invalidAppPairing"));
        // The saved string is the option's value, so the selection matches it exactly and it is
        // saved unchanged
        return { label, value: uri };
      }
      case DesktopAppRow.New:
        return appName == null ? null : { label: appName, value: uri };
      default:
        return null;
    }
  });

  /**
   * The desktop apps that can be selected for a desktop app URI. Each option is labeled with the
   * app's name, and its value is the Desktop Autotype Pairing URI string saved as the login URI. A
   * new desktop app row also lists the running apps, except the one it already has selected.
   */
  protected readonly appOptions = computed(() => {
    const currentAppOption = this.currentAppOption();
    const options = currentAppOption == null ? [] : [currentAppOption];
    if (this.desktopAppRow() !== DesktopAppRow.New) {
      return options;
    }

    // A running app is the selected app when both its name and its path match. Apps can share an
    // executable (e.g. browser PWAs), and Windows paths aren't case-sensitive.
    const selectedApp = this.currentPairing()?.data.appData;
    const isSelectedApp = (app: DesktopAutotypePairingUri) =>
      selectedApp != null &&
      app.data.appData.name === selectedApp.name &&
      app.data.appData.normalizedPath.toLowerCase() === selectedApp.normalizedPath.toLowerCase();

    const runningAppOptions = this.runningApps()
      .filter((app) => !isSelectedApp(app))
      .map((app) => ({ label: app.data.appData.name, value: app.toString() }));

    return [...options, ...runningAppOptions];
  });

  protected uriMatchOptions: {
    label: string;
    value: UriMatchStrategySetting;
    disabled?: boolean;
  }[] = [
    { label: this.i18nService.t("default"), value: null },
    { label: this.i18nService.t("baseDomain"), value: UriMatchStrategy.Domain },
    { label: this.i18nService.t("host"), value: UriMatchStrategy.Host },
    { label: this.i18nService.t("exact"), value: UriMatchStrategy.Exact },
    { label: this.i18nService.t("never"), value: UriMatchStrategy.Never },
    { label: this.i18nService.t("uriAdvancedOption"), value: null, disabled: true },
    { label: this.i18nService.t("startsWith"), value: UriMatchStrategy.StartsWith },
    { label: this.i18nService.t("regEx"), value: UriMatchStrategy.RegularExpression },
  ];

  protected advancedOptionWarningMap: Partial<Record<UriMatchStrategySetting, string>> = {
    [UriMatchStrategy.StartsWith]: "startsWithAdvancedOptionWarning",
    [UriMatchStrategy.RegularExpression]: "regExAdvancedOptionWarning",
  };

  /**
   * Whether the option can be reordered. If false, the reorder button will be hidden.
   */
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input({ required: true })
  canReorder: boolean;

  /**
   * Whether a website row can be removed from the form. If false, its remove button is hidden.
   * Desktop app rows don't use it (see `showRemoveButton`).
   */
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input({ required: true })
  canRemove: boolean;

  /**
   * The user's current default match detection strategy. Will be displayed in () after "Default"
   */
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input({ required: true })
  set defaultMatchDetection(value: UriMatchStrategySetting) {
    // URIs left on "Default" are evaluated with this strategy at autofill time.
    this.resolvedDefaultMatchDetection = value;
    this.revalidateUri();

    // The default selection has a value of `null` avoid showing "Default (Default)"
    if (value === null) {
      return;
    }

    this.uriMatchOptions[0].label = this.i18nService.t(
      "defaultLabelWithValue",
      this.uriMatchOptions.find((o) => o.value === value)?.label,
    );
  }

  /**
   * The index of the URI in the form. Used to render the correct label.
   */
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-signals
  @Input({ required: true }) index: number;

  /**
   * When true, desktop app rows (see `desktopAppRow`) are shown as desktop apps: a dropdown of
   * desktop app names labeled "Desktop app". When false, they're shown like any other URI, as a
   * "Website (URI)" text input. Should only be true when the WindowsDesktopAutotypeGA feature flag
   * is enabled.
   */
  readonly recognizeDesktopApps = input(false);

  /**
   * How this row was created, when it's a desktop app row. The parent sets it when it creates the
   * row, so typing a desktop app URI into a website row doesn't make it a desktop app row. Desktop
   * apps saved on the cipher are locked: they can be removed and reordered, but not changed.
   */
  readonly desktopAppRow = input<DesktopAppRow | null>(null);

  /**
   * The running apps a new desktop app row can be paired with. The parent form shares one list with
   * every row, and only new desktop app rows list them.
   */
  readonly runningApps = input<DesktopAutotypePairingUri[]>([]);

  /** Whether the whole row is disabled, e.g. because the cipher form is disabled. */
  private rowDisabled = false;

  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output()
  onKeydown = new EventEmitter<KeyboardEvent>();

  /**
   * Emits when the remove button is clicked and URI should be removed from the form.
   */
  // FIXME(https://bitwarden.atlassian.net/browse/CL-903): Migrate to Signals
  // eslint-disable-next-line @angular-eslint/prefer-output-emitter-ref
  @Output()
  remove = new EventEmitter<void>();

  /** Whether the user opened the match detection options with the toggle */
  private matchDetectionOpen = false;

  /** Whether the match detection options are shown. Desktop apps don't use match detection. */
  protected get showMatchDetection(): boolean {
    return this.matchDetectionOpen && !this.isAppUri;
  }

  /** The most recent match strategy, used to restore it when a change is declined or cancelled */
  private lastMatchDetection: UriMatchStrategySetting = null;

  protected toggleMatchDetection() {
    this.matchDetectionOpen = !this.matchDetectionOpen;
    if (this.matchDetectionOpen) {
      setTimeout(() => this.matchDetectionSelect?.select()?.focus(), 0);
    }
  }

  /**
   * Returns true if this row is shown as a desktop app: desktop apps are recognized, the row was
   * created as a desktop app row, and its URI starts with the desktop app scheme. The URI may not
   * be a valid pairing.
   */
  protected get isAppUri(): boolean {
    return (
      this.recognizeDesktopApps() &&
      this.desktopAppRow() != null &&
      (this.uriForm.controls.uri.value?.startsWith(DESKTOP_APP_URI_PREFIX) ?? false)
    );
  }

  /**
   * Whether the remove button is shown. Website rows follow `canRemove`. A desktop app row can be
   * removed whenever the row is enabled, even when it's the only URI.
   */
  protected get showRemoveButton(): boolean {
    return this.isAppUri ? !this.rowDisabled : this.canRemove;
  }

  protected get uriLabel() {
    if (this.isAppUri) {
      return this.index === 0
        ? this.i18nService.t("desktopApp")
        : this.i18nService.t("desktopAppCount", this.index + 1);
    }

    return this.index === 0
      ? this.i18nService.t("websiteUri")
      : this.i18nService.t("websiteUriCount", this.index + 1);
  }

  protected get toggleTitle() {
    return this.i18nService.t(
      this.showMatchDetection
        ? "hideMatchDetectionNoPlaceholder"
        : "showMatchDetectionNoPlaceholder",
    );
  }

  // NG_VALUE_ACCESSOR implementation
  private onChange: any = () => {};
  private onTouched: any = () => {};
  private onValidatorChange = () => {};

  protected handleKeydown(event: KeyboardEvent) {
    this.onKeydown.emit(event);
  }

  constructor(
    private dialogService: DialogService,
    private formBuilder: FormBuilder,
    private i18nService: I18nService,
    sdkService: SdkService,
  ) {
    sdkService.client$
      .pipe(
        take(1),
        map(() => new SdkBoundedRegexMatcher()),
        // Without the SDK, validation is skipped and regex URIs don't match at autofill time.
        catchError(() => EMPTY),
        takeUntilDestroyed(),
      )
      .subscribe((matcher) => {
        this.regexMatcher = matcher;
        this.revalidateUri();
      });

    this.uriForm.controls.matchDetection.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      // Errors only render once touched, and the parent's markAllAsTouched doesn't reach this form.
      this.uriForm.controls.uri.markAsTouched();
      this.revalidateUri();
    });

    // The raw value includes the URI of a locked desktop app, which is disabled
    this.uriForm.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.currentUri.set(this.uriForm.controls.uri.value);
      this.onChange(this.uriForm.getRawValue());
    });

    this.uriForm.statusChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      this.onTouched();
    });

    effect(() => {
      this.recognizeDesktopApps();
      this.desktopAppRow();
      untracked(() => this.applyAppUriLock());
    });

    this.uriForm.controls.matchDetection.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((current) => this.handleMatchDetectionChange(current));
  }

  /**
   * Compares a user-selected match strategy against the last known strategy, which `writeValue` and silent
   * restores also keep current, and runs the confirmation for a newly selected advanced strategy.
   */
  private handleMatchDetectionChange(current: UriMatchStrategySetting) {
    const previous = this.lastMatchDetection;
    this.lastMatchDetection = current;

    if (previous === current) {
      return;
    }

    this.handleAdvancedMatch(previous, current);
  }

  private handleAdvancedMatch(previous: UriMatchStrategySetting, current: UriMatchStrategySetting) {
    const isAdvanced =
      current === UriMatchStrategy.StartsWith || current === UriMatchStrategy.RegularExpression;

    if (!isAdvanced) {
      return;
    }

    AdvancedUriOptionDialogComponent.open(this.dialogService, {
      contentKey: this.advancedOptionWarningMap[current],
      // The control already holds the selected advanced strategy
      onContinue: () => {},
      onCancel: () => {
        this.restoreMatchDetection(previous);
      },
    });
  }

  /**
   * Sets the match strategy without emitting a change, so restoring a declined strategy does not re-run the
   * advanced option confirmation, then notifies the parent form of the restored value.
   */
  private restoreMatchDetection(value: UriMatchStrategySetting) {
    this.uriForm.controls.matchDetection.setValue(value, { emitEvent: false });
    this.lastMatchDetection = value;
    this.onChange(this.uriForm.getRawValue());
  }

  focusInput() {
    if (this.isAppUri) {
      this.appSelect()?.select()?.focus();
      return;
    }

    if (this.inputElement?.nativeElement) {
      this.inputElement.nativeElement.focus();
    }
  }

  removeUri() {
    this.remove.emit();
  }

  // NG_VALUE_ACCESSOR implementation
  writeValue(value: { uri: string; matchDetection: UriMatchStrategySetting | null }): void {
    if (value) {
      this.savedValue = { uri: value.uri ?? "", matchDetection: value.matchDetection ?? null };
      this.uriForm.setValue(
        {
          uri: value.uri ?? "",
          matchDetection: value.matchDetection ?? null,
        },
        { emitEvent: false },
      );
      // `setValue` validates `uri` before `matchDetection` changes.
      this.revalidateUri();
      this.lastMatchDetection = value.matchDetection ?? null;
      this.currentUri.set(value.uri ?? null);
      this.applyAppUriLock();
    }
  }

  registerOnChange(fn: () => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: any): void {
    this.onTouched = fn;
  }

  validate(): ValidationErrors | null {
    return this.uriForm.controls.uri.errors;
  }

  registerOnValidatorChange(fn: () => void): void {
    this.onValidatorChange = fn;
  }

  /** Rejects new or edited regular expressions the SDK won't evaluate, so they can't be saved. */
  private validateRegex(pattern: string | null): ValidationErrors | null {
    const strategy = this.effectiveStrategy(this.uriForm?.controls.matchDetection.value);
    this.savedRegexWarning = null;
    if (strategy !== UriMatchStrategy.RegularExpression || !pattern || !this.regexMatcher) {
      return null;
    }

    const error = this.regexMatcher.validate(pattern);
    if (error == null) {
      return null;
    }

    // Blocking an unchanged saved rule would stop users saving unrelated edits to the item.
    if (this.isUnchangedSavedRegex(pattern)) {
      this.savedRegexWarning = this.i18nService.t(savedRegexWarningKey(error));
      return null;
    }
    const message = this.i18nService.t(regexErrorMessageKey(error));
    return { invalidRegex: { message } };
  }

  private isUnchangedSavedRegex(pattern: string): boolean {
    return (
      this.savedValue != null &&
      this.effectiveStrategy(this.savedValue.matchDetection) ===
        UriMatchStrategy.RegularExpression &&
      this.savedValue.uri === pattern
    );
  }

  private effectiveStrategy(
    strategy: UriMatchStrategySetting | null | undefined,
  ): UriMatchStrategySetting | null {
    return strategy ?? this.resolvedDefaultMatchDetection;
  }

  private revalidateUri() {
    // `onlySelf` emits the status change the form field renders from, without marking the item dirty.
    this.uriForm.controls.uri.updateValueAndValidity({ onlySelf: true });
    this.onValidatorChange();
  }

  setDisabledState?(isDisabled: boolean): void {
    this.rowDisabled = isDisabled;
    isDisabled ? this.uriForm.disable() : this.uriForm.enable();
    // Enabling the row enables every control, so a locked desktop app is locked again
    this.applyAppUriLock();
  }

  /**
   * Disables only the URI of a desktop app saved on the cipher, so the desktop app can't be changed
   * but the row can still be removed and reordered.
   */
  private applyAppUriLock() {
    const uriControl = this.uriForm.controls.uri;
    const disabled =
      this.rowDisabled || (this.desktopAppRow() === DesktopAppRow.Saved && this.isAppUri);
    if (disabled === uriControl.disabled) {
      return;
    }

    if (disabled) {
      uriControl.disable({ emitEvent: false });
    } else {
      uriControl.enable({ emitEvent: false });
    }
  }

  getMatchHints() {
    const hints = ["uriMatchDefaultStrategyHint"];
    const strategy = this.uriForm.get("matchDetection")?.value;
    if (
      strategy === UriMatchStrategy.StartsWith ||
      strategy === UriMatchStrategy.RegularExpression
    ) {
      hints.push(this.advancedOptionWarningMap[strategy]);
    }
    return hints;
  }
}
