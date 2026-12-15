import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormBuilder, NG_VALUE_ACCESSOR } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { config, of, throwError } from "rxjs";

import {
  AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION,
  AutotypePairingPackagingType,
} from "@bitwarden/common/desktop-native/models/autotype-pairing-data";
import {
  DESKTOP_APP_URI_PREFIX,
  DesktopAutotypePairingUri,
} from "@bitwarden/common/desktop-native/models/desktop-autotype-pairing-uri";
import { UriMatchStrategy } from "@bitwarden/common/models/domain/domain-service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { DialogRef, DialogService, SelectComponent } from "@bitwarden/components";
import { PasswordManagerClient, validate_uri_regex } from "@bitwarden/sdk-internal";

import { AdvancedUriOptionDialogComponent } from "./advanced-uri-option-dialog.component";
import { DesktopAppRow, UriOptionComponent } from "./uri-option.component";

function createPairingUri(name: string): string {
  return new DesktopAutotypePairingUri(DesktopAutotypePairingUri.CurrentVersion, {
    metadata: {
      schemaVersion: { ...AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION },
      pairingTimestamp: 1793577600,
    },
    appData: { name, normalizedPath: `C:\\Program Files\\${name}\\${name}.exe` },
    clientData: { packagingType: AutotypePairingPackagingType.WindowsExe },
  }).toString();
}

jest.mock("@bitwarden/sdk-internal", () => ({
  ...jest.requireActual("@bitwarden/sdk-internal"),
  isUriMatcherError: (error: unknown) => (error as Error)?.name === "UriMatcherError",
  validate_uri_regex: jest.fn(),
}));

function createRunningApp(
  name: string,
  pairingTimestamp: number,
  normalizedPath = `C:\\Program Files\\${name}\\${name}.exe`,
): DesktopAutotypePairingUri {
  return new DesktopAutotypePairingUri(DesktopAutotypePairingUri.CurrentVersion, {
    metadata: { schemaVersion: { ...AUTOTYPE_PAIRING_DATA_SCHEMA_VERSION }, pairingTimestamp },
    appData: { name, normalizedPath },
    clientData: { packagingType: AutotypePairingPackagingType.WindowsExe },
  });
}

describe("UriOptionComponent", () => {
  let component: UriOptionComponent;
  const validateRegex = validate_uri_regex as jest.MockedFunction<typeof validate_uri_regex>;
  let fixture: ComponentFixture<UriOptionComponent>;
  let dialogServiceMock: jest.Mocked<DialogService>;
  let dialogRefMock: jest.Mocked<DialogRef<boolean>>;

  const getToggleMatchDetectionBtn = () =>
    fixture.nativeElement.querySelector(
      "button[data-testid='toggle-match-detection-button']",
    ) as HTMLButtonElement;

  const getMatchDetectionSelect = () =>
    fixture.nativeElement.querySelector(
      "bit-select[formControlName='matchDetection']",
    ) as HTMLSelectElement;

  const getRemoveButton = () =>
    fixture.nativeElement.querySelector(
      "button[data-testid='remove-uri-button']",
    ) as HTMLButtonElement;

  beforeEach(async () => {
    dialogServiceMock = {
      open: jest.fn().mockReturnValue(dialogRefMock),
    } as unknown as jest.Mocked<DialogService>;

    dialogRefMock = {
      close: jest.fn(),
      afterClosed: jest.fn().mockReturnValue(of(true)),
    } as unknown as jest.Mocked<DialogRef<boolean>>;

    await TestBed.configureTestingModule({
      imports: [UriOptionComponent],
      providers: [
        { provide: DialogService, useValue: dialogServiceMock },
        {
          provide: I18nService,
          useValue: { t: (...keys: string[]) => keys.filter(Boolean).join(" ") },
        },
        {
          provide: SdkService,
          useValue: {
            client$: of({} as PasswordManagerClient),
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UriOptionComponent);
    component = fixture.componentInstance;

    // Ensure the component provides the NG_VALUE_ACCESSOR token
    fixture.debugElement.injector.get(NG_VALUE_ACCESSOR);
  });

  afterEach(() => {
    config.onUnhandledError = null;
    jest.clearAllMocks();
  });

  it("should create", () => {
    expect(component).toBeTruthy();
  });

  describe("regular expression validation", () => {
    beforeEach(() => {
      validateRegex.mockReset();
      // Switching to regex opens the advanced option dialog, which isn't under test here.
      jest.spyOn(AdvancedUriOptionDialogComponent, "open").mockReturnValue(dialogRefMock);
    });

    const rejectWith = (variant: string) =>
      validateRegex.mockImplementation(() => {
        throw Object.assign(new Error("Pattern is not usable"), {
          name: "UriMatcherError",
          variant,
        });
      });

    const loadRegex = (uri: string) =>
      component.writeValue({ uri, matchDetection: UriMatchStrategy.RegularExpression });

    it("shows the SDK's reason when an edited regular expression can't be saved", () => {
      loadRegex("^https://example\\.com/");
      rejectWith("UnsupportedLookaround");

      component["uriForm"].controls.uri.setValue("x(?!.*logout)");

      expect(validateRegex).toHaveBeenCalledWith("x(?!.*logout)");
      expect(component["uriForm"].controls.uri.errors).toEqual({
        invalidRegex: { message: "uriRegexLookahead" },
      });
      expect(component.validate()).toEqual({ invalidRegex: { message: "uriRegexLookahead" } });
    });

    it("names backreferences as the reason a pattern can't be saved", () => {
      loadRegex("a");
      rejectWith("UnsupportedBackreference");

      component["uriForm"].controls.uri.setValue("(\\w+)\\.\\1");

      expect(component.validate()).toEqual({ invalidRegex: { message: "uriRegexBackreference" } });
    });

    it("uses a generic message for invalid patterns", () => {
      loadRegex("a");
      rejectWith("InvalidPattern");

      component["uriForm"].controls.uri.setValue("(");

      expect(component.validate()).toEqual({ invalidRegex: { message: "uriRegexInvalid" } });
    });

    it("warns instead of blocking save when an unchanged saved pattern is rejected", () => {
      rejectWith("UnsupportedLookaround");

      loadRegex("x(?!.*logout)");

      expect(component.validate()).toBeNull();
      expect(component["savedRegexWarning"]).toBe("uriRegexSavedLookahead");
    });

    it("blocks save once a rejected saved pattern is edited", () => {
      rejectWith("UnsupportedLookaround");
      loadRegex("x(?!.*logout)");

      component["uriForm"].controls.uri.setValue("y(?!.*logout)");

      expect(component.validate()).toEqual({ invalidRegex: { message: "uriRegexLookahead" } });
      expect(component["savedRegexWarning"]).toBeNull();
    });

    it("accepts regular expressions the SDK can evaluate", () => {
      component.writeValue({
        uri: "^https://example\\.com/",
        matchDetection: UriMatchStrategy.RegularExpression,
      });

      expect(component.validate()).toBeNull();
    });

    it("does not validate URIs using other match strategies", () => {
      rejectWith("InvalidPattern");

      component.writeValue({ uri: "(", matchDetection: UriMatchStrategy.Domain });

      expect(validateRegex).not.toHaveBeenCalled();
      expect(component.validate()).toBeNull();
    });

    it("validates URIs on Default when the default strategy is regular expression", () => {
      component.writeValue({ uri: "a", matchDetection: null });
      rejectWith("UnsupportedLookaround");

      component.defaultMatchDetection = UriMatchStrategy.RegularExpression;
      component["uriForm"].controls.uri.setValue("x(?!.*logout)");

      expect(component.validate()).toEqual({ invalidRegex: { message: "uriRegexLookahead" } });
    });

    it("warns for an unchanged saved pattern on Default when the default is regular expression", () => {
      rejectWith("UnsupportedLookaround");
      component.defaultMatchDetection = UriMatchStrategy.RegularExpression;

      component.writeValue({ uri: "x(?!.*logout)", matchDetection: null });

      expect(component.validate()).toBeNull();
      expect(component["savedRegexWarning"]).toBe("uriRegexSavedLookahead");
    });

    it("does not validate URIs on Default when the default strategy isn't regular expression", () => {
      rejectWith("InvalidPattern");
      component.defaultMatchDetection = UriMatchStrategy.Domain;

      component.writeValue({ uri: "(", matchDetection: null });

      expect(validateRegex).not.toHaveBeenCalled();
      expect(component.validate()).toBeNull();
    });

    it("skips validation when the SDK fails to load", async () => {
      const onUnhandledError = jest.fn();
      config.onUnhandledError = onUnhandledError;
      const failingSdk = { client$: throwError(() => new Error("SDK failed")) };
      const offline = TestBed.runInInjectionContext(
        () =>
          new UriOptionComponent(
            dialogServiceMock,
            TestBed.inject(FormBuilder),
            TestBed.inject(I18nService),
            failingSdk as unknown as SdkService,
          ),
      );

      offline.writeValue({ uri: "(", matchDetection: UriMatchStrategy.RegularExpression });

      expect(offline.validate()).toBeNull();
      // RxJS reports unhandled errors on a timer.
      await new Promise((resolve) => setTimeout(resolve));
      expect(onUnhandledError).not.toHaveBeenCalled();
    });

    it("revalidates when the match strategy changes", () => {
      rejectWith("PatternTooLong");
      component.writeValue({ uri: "a", matchDetection: UriMatchStrategy.Domain });
      const onValidatorChange = jest.fn();
      component.registerOnValidatorChange(onValidatorChange);

      component["uriForm"].controls.matchDetection.setValue(UriMatchStrategy.RegularExpression);

      expect(component.validate()).toEqual({ invalidRegex: { message: "uriRegexTooLong" } });
      expect(onValidatorChange).toHaveBeenCalled();
    });

    it("doesn't report a change when loading a value", () => {
      const onChange = jest.fn();
      component.registerOnChange(onChange);

      component.writeValue({ uri: "a", matchDetection: UriMatchStrategy.RegularExpression });

      expect(onChange).not.toHaveBeenCalled();
    });

    it.each([false, true])(
      "shows the error when switching to regular expression (URI touched: %s)",
      (touched) => {
        rejectWith("PatternTooLong");
        fixture.detectChanges();
        component.writeValue({ uri: "a", matchDetection: UriMatchStrategy.Domain });
        if (touched) {
          component["uriForm"].controls.uri.markAsTouched();
          fixture.detectChanges();
        }

        component["uriForm"].controls.matchDetection.setValue(UriMatchStrategy.RegularExpression);
        fixture.detectChanges();

        const input = fixture.nativeElement.querySelector("input[formControlName='uri']");
        expect(input.getAttribute("aria-invalid")).toBe("true");
        expect(fixture.nativeElement.textContent).toContain("uriRegexTooLong");
      },
    );
  });

  it("should not update the default uri match strategy label when it is null", () => {
    component.defaultMatchDetection = null;
    fixture.detectChanges();

    expect(component["uriMatchOptions"][0].label).toBe("default");
  });

  it("should update the default uri match strategy label when it is domain", () => {
    component.defaultMatchDetection = UriMatchStrategy.Domain;
    fixture.detectChanges();

    expect(component["uriMatchOptions"][0].label).toBe("defaultLabelWithValue baseDomain");
  });

  it("should update the default uri match strategy label", () => {
    component.defaultMatchDetection = UriMatchStrategy.Exact;
    fixture.detectChanges();

    expect(component["uriMatchOptions"][0].label).toBe("defaultLabelWithValue exact");

    component.defaultMatchDetection = UriMatchStrategy.StartsWith;
    fixture.detectChanges();

    expect(component["uriMatchOptions"][0].label).toBe("defaultLabelWithValue startsWith");
  });

  it("should focus the uri input when focusInput is called", () => {
    fixture.detectChanges();
    jest.spyOn(component["inputElement"].nativeElement, "focus");
    component.focusInput();
    expect(component["inputElement"].nativeElement.focus).toHaveBeenCalled();
  });

  it("should emit change and touch events when the control value changes", () => {
    const changeFn = jest.fn();
    const touchFn = jest.fn();
    component.registerOnChange(changeFn);
    component.registerOnTouched(touchFn);
    fixture.detectChanges();

    expect(changeFn).not.toHaveBeenCalled();
    expect(touchFn).not.toHaveBeenCalled();

    component["uriForm"].patchValue({ uri: "https://example.com" });

    expect(changeFn).toHaveBeenCalled();
    expect(touchFn).toHaveBeenCalled();
  });

  it("should disable the uri form when disabled state is set", () => {
    fixture.detectChanges();

    expect(component["uriForm"].enabled).toBe(true);

    component.setDisabledState(true);

    expect(component["uriForm"].enabled).toBe(false);
  });

  it("should update form when `writeValue` is invoked", () => {
    expect(component["uriForm"].value).toEqual({ uri: null, matchDetection: null });

    component.writeValue({ uri: "example.com", matchDetection: UriMatchStrategy.Exact });

    expect(component["uriForm"].value).toEqual({
      uri: "example.com",
      matchDetection: UriMatchStrategy.Exact,
    });
  });

  describe("match detection", () => {
    it("should hide the match detection select by default", () => {
      fixture.detectChanges();
      expect(getMatchDetectionSelect()).toBeNull();
    });

    it("should show the match detection select when the toggle is clicked", () => {
      fixture.detectChanges();
      getToggleMatchDetectionBtn().click();
      fixture.detectChanges();
      expect(getMatchDetectionSelect()).not.toBeNull();
    });

    it("should update the match detection button aria-label when the toggle is clicked", () => {
      component.writeValue({ uri: "https://example.com", matchDetection: UriMatchStrategy.Exact });
      fixture.detectChanges();
      expect(getToggleMatchDetectionBtn().getAttribute("aria-label")).toBe(
        "showMatchDetectionNoPlaceholder",
      );
      getToggleMatchDetectionBtn().click();
      fixture.detectChanges();
      expect(getToggleMatchDetectionBtn().getAttribute("aria-label")).toBe(
        "hideMatchDetectionNoPlaceholder",
      );
    });
  });

  describe("remove button", () => {
    it("should show the remove button when canRemove is true", () => {
      component.canRemove = true;
      fixture.detectChanges();
      expect(getRemoveButton()).toBeTruthy();
    });

    it("should hide the remove button when canRemove is false", () => {
      component.canRemove = false;
      fixture.detectChanges();
      expect(getRemoveButton()).toBeFalsy();
    });

    it("should emit remove when the remove button is clicked", () => {
      jest.spyOn(component.remove, "emit");
      component.canRemove = true;
      fixture.detectChanges();
      getRemoveButton().click();
      expect(component.remove.emit).toHaveBeenCalled();
    });
  });

  // Autotype App Tests
  describe("uriLabel", () => {
    it("returns 'websiteUri' for a normal URL at index 0", () => {
      component.writeValue({ uri: "https://example.com", matchDetection: null });
      component.index = 0;

      expect(component["uriLabel"]).toBe("websiteUri");
    });

    it("returns 'websiteUriCount' for a normal URL at index greater than 0", () => {
      component.writeValue({ uri: "https://example.com", matchDetection: null });
      component.index = 1;

      expect(component["uriLabel"]).toBe("websiteUriCount 2");
    });

    it("returns 'websiteUri' for a desktop app row at index 0 when recognizeDesktopApps is false", () => {
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);
      component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: null });
      component.index = 0;
      fixture.componentRef.setInput("recognizeDesktopApps", false);

      expect(component["uriLabel"]).toBe("websiteUri");
    });

    it("returns 'websiteUriCount' for a desktop app row at index greater than 0 when recognizeDesktopApps is false", () => {
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);
      component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: null });
      component.index = 1;
      fixture.componentRef.setInput("recognizeDesktopApps", false);

      expect(component["uriLabel"]).toBe("websiteUriCount 2");
    });

    it("returns 'desktopApp' for a desktop app row at index 0 when recognizeDesktopApps is true", () => {
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);
      component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: null });
      component.index = 0;
      fixture.componentRef.setInput("recognizeDesktopApps", true);

      expect(component["uriLabel"]).toBe("desktopApp");
    });

    it("returns 'desktopAppCount' for a desktop app row at index greater than 0 when recognizeDesktopApps is true", () => {
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);
      component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: null });
      component.index = 1;
      fixture.componentRef.setInput("recognizeDesktopApps", true);

      expect(component["uriLabel"]).toBe("desktopAppCount 2");
    });

    it("returns 'websiteUri' for a desktopapp:// URI in a website row when recognizeDesktopApps is true", () => {
      component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: null });
      component.index = 0;
      fixture.componentRef.setInput("recognizeDesktopApps", true);

      expect(component["uriLabel"]).toBe("websiteUri");
    });
  });

  describe("isAppUri", () => {
    it.each([DesktopAppRow.Saved, DesktopAppRow.New])(
      "returns true for a %p desktop app row with a desktopapp:// URI when recognizeDesktopApps is true",
      (desktopAppRow) => {
        fixture.componentRef.setInput("desktopAppRow", desktopAppRow);
        component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: null });
        fixture.componentRef.setInput("recognizeDesktopApps", true);

        expect(component["isAppUri"]).toBe(true);
      },
    );

    it("returns false for a desktop app row when recognizeDesktopApps is false", () => {
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);
      component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: null });
      fixture.componentRef.setInput("recognizeDesktopApps", false);

      expect(component["isAppUri"]).toBe(false);
    });

    it("returns false for a desktopapp:// URI in a website row when recognizeDesktopApps is true", () => {
      component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: null });
      fixture.componentRef.setInput("recognizeDesktopApps", true);

      expect(component["isAppUri"]).toBe(false);
    });

    it.each(["https://example.com", ""])(
      "returns false for a desktop app row with the non desktop app URI %p when recognizeDesktopApps is true",
      (uri) => {
        fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);
        component.writeValue({ uri, matchDetection: null });
        fixture.componentRef.setInput("recognizeDesktopApps", true);

        expect(component["isAppUri"]).toBe(false);
      },
    );
  });

  describe("desktop app URIs", () => {
    const invalidPairingUri = "desktopapp://autotype?version=1.0.0&data=invalid";
    // A pairing URI of a later major version, whose data this client doesn't read
    const unsupportedPairingUri = "desktopapp://autotype?version=2.0.0&data=invalid";

    const getUriInput = () =>
      fixture.nativeElement.querySelector("input[formControlName='uri']") as HTMLInputElement;

    const getDesktopAppSelect = () =>
      fixture.nativeElement.querySelector(
        "bit-select[data-testid='desktop-app-select']",
      ) as HTMLElement;

    function renderUri(
      uri: string,
      recognizeDesktopApps: boolean,
      desktopAppRow: DesktopAppRow | null = DesktopAppRow.Saved,
    ) {
      fixture.componentRef.setInput("recognizeDesktopApps", recognizeDesktopApps);
      fixture.componentRef.setInput("desktopAppRow", desktopAppRow);
      component.writeValue({ uri, matchDetection: null });
      fixture.detectChanges();
    }

    it("renders a desktop app dropdown instead of a text input for a desktop app row", () => {
      renderUri(createPairingUri("Notepad"), true);

      expect(getDesktopAppSelect()).toBeTruthy();
      expect(getUriInput()).toBeFalsy();
    });

    it("renders a text input for a website URI", () => {
      renderUri("https://example.com", true, null);

      expect(getUriInput()).toBeTruthy();
      expect(getDesktopAppSelect()).toBeFalsy();
    });

    it("renders a text input for a desktop app row when recognizeDesktopApps is false", () => {
      renderUri(createPairingUri("Notepad"), false);

      expect(getUriInput()).toBeTruthy();
      expect(getDesktopAppSelect()).toBeFalsy();
    });

    it("renders a text input for a desktop app URI in a website row", () => {
      renderUri(createPairingUri("Notepad"), true, null);

      expect(getUriInput()).toBeTruthy();
      expect(getDesktopAppSelect()).toBeFalsy();
    });

    it("keeps the website row when a desktop app URI is typed into it", () => {
      component.index = 0;
      renderUri("", true, null);
      const uriInput = getUriInput();

      uriInput.value = DESKTOP_APP_URI_PREFIX;
      uriInput.dispatchEvent(new Event("input"));
      fixture.detectChanges();

      expect(component["uriForm"].value.uri).toBe(DESKTOP_APP_URI_PREFIX);
      expect(getUriInput()).toBe(uriInput);
      expect(getDesktopAppSelect()).toBeFalsy();
      expect(getToggleMatchDetectionBtn()).toBeTruthy();
      expect(component["uriLabel"]).toBe("websiteUri");
    });

    it("selects the saved desktop app in the dropdown, shown by its name", () => {
      fixture.autoDetectChanges();
      renderUri(createPairingUri("Notepad"), true);
      // bit-select reads its options in an after render effect, which needs an application tick
      TestBed.tick();

      expect(component["appSelect"]().selectedOption()?.label).toBe("Notepad");
    });

    it("selects an invalid pairing in the dropdown for a saved URI that isn't a valid pairing URI", () => {
      fixture.autoDetectChanges();
      renderUri(invalidPairingUri, true);
      // bit-select reads its options in an after render effect, which needs an application tick
      TestBed.tick();

      expect(component["appSelect"]().selectedOption()?.label).toBe("invalidAppPairing");
    });

    it("selects an unsupported pairing in the dropdown for a saved URI of an unsupported version", () => {
      fixture.autoDetectChanges();
      renderUri(unsupportedPairingUri, true);
      // bit-select reads its options in an after render effect, which needs an application tick
      TestBed.tick();

      expect(component["appSelect"]().selectedOption()?.label).toBe("unsupportedAppPairing");
    });

    it("hides the match detection toggle for a desktop app row", () => {
      renderUri(DESKTOP_APP_URI_PREFIX, true, DesktopAppRow.New);

      expect(getToggleMatchDetectionBtn()).toBeFalsy();
    });

    it("shows the match detection toggle for a website URI", () => {
      renderUri("https://example.com", true, null);

      expect(getToggleMatchDetectionBtn()).toBeTruthy();
    });

    it("hides open match detection options when a desktop app row is shown as a desktop app", () => {
      renderUri(DESKTOP_APP_URI_PREFIX, false);
      getToggleMatchDetectionBtn().click();
      fixture.detectChanges();
      expect(getMatchDetectionSelect()).toBeTruthy();

      fixture.componentRef.setInput("recognizeDesktopApps", true);
      fixture.detectChanges();

      expect(getMatchDetectionSelect()).toBeFalsy();
    });

    it("shows the remove button for a desktop app row when canRemove is true", () => {
      component.canRemove = true;

      renderUri(DESKTOP_APP_URI_PREFIX, true, DesktopAppRow.New);

      expect(getRemoveButton()).toBeTruthy();
    });

    it("shows the remove button for a desktop app row that is the only URI", () => {
      // The parent sets canRemove to false when there's only one URI
      component.canRemove = false;

      renderUri(DESKTOP_APP_URI_PREFIX, true, DesktopAppRow.New);

      expect(getRemoveButton()).toBeTruthy();
    });

    it("shows the remove button for a saved desktop app that is the only URI", () => {
      component.canRemove = false;

      renderUri(createPairingUri("Notepad"), true, DesktopAppRow.Saved);

      expect(getRemoveButton()).toBeTruthy();
    });

    it("hides the remove button for a desktop app row while the row is disabled", () => {
      component.canRemove = false;
      renderUri(DESKTOP_APP_URI_PREFIX, true, DesktopAppRow.New);

      component.setDisabledState(true);
      fixture.detectChanges();
      expect(getRemoveButton()).toBeFalsy();

      component.setDisabledState(false);
      fixture.detectChanges();
      expect(getRemoveButton()).toBeTruthy();
    });

    it("hides the remove button for a website row when canRemove is false", () => {
      component.canRemove = false;

      renderUri("https://example.com", true, null);

      expect(getRemoveButton()).toBeFalsy();
    });

    it("hides the remove button for a desktop app URI typed into a website row when canRemove is false", () => {
      component.canRemove = false;

      renderUri(createPairingUri("Notepad"), true, null);

      expect(getRemoveButton()).toBeFalsy();
    });

    it("hides the remove button for a desktop app row when canRemove is false and desktop apps aren't recognized", () => {
      component.canRemove = false;

      renderUri(createPairingUri("Notepad"), false, DesktopAppRow.Saved);

      expect(getRemoveButton()).toBeFalsy();
    });

    it("shows the remove button of a desktop app row beside the dropdown, not inside it", () => {
      component.canRemove = true;

      renderUri(DESKTOP_APP_URI_PREFIX, true, DesktopAppRow.New);

      expect(getRemoveButton().closest("[bitFieldContainer]")).toBeNull();
    });

    it("shows the remove button of a website row inside the text input", () => {
      component.canRemove = true;

      renderUri("https://example.com", true, null);

      expect(getRemoveButton().closest("[bitFieldContainer]")).toBeTruthy();
    });

    it("emits remove when the remove button of a desktop app row is clicked", () => {
      jest.spyOn(component.remove, "emit");
      component.canRemove = true;
      renderUri(DESKTOP_APP_URI_PREFIX, true, DesktopAppRow.New);

      getRemoveButton().click();

      expect(component.remove.emit).toHaveBeenCalled();
    });

    it("focuses the desktop app dropdown when focusing a desktop app row", () => {
      renderUri(DESKTOP_APP_URI_PREFIX, true, DesktopAppRow.New);
      const focusSpy = jest.spyOn(component["appSelect"]().select(), "focus");

      component.focusInput();

      expect(focusSpy).toHaveBeenCalled();
    });

    it("adds the app of a saved pairing URI to the options, labeled with the app name", () => {
      const pairingUri = createPairingUri("Notepad");
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);

      component.writeValue({ uri: pairingUri, matchDetection: null });

      expect(component["appOptions"]()).toEqual([{ label: "Notepad", value: pairingUri }]);
    });

    it("adds the saved app to the options only once when the same URI is written again", () => {
      const pairingUri = createPairingUri("Notepad");
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);

      component.writeValue({ uri: pairingUri, matchDetection: null });
      component.writeValue({ uri: pairingUri, matchDetection: null });

      expect(component["appOptions"]()).toHaveLength(1);
    });

    it.each([invalidPairingUri, DESKTOP_APP_URI_PREFIX])(
      "adds an invalid pairing to the options for the saved URI %p, which isn't a valid pairing URI",
      (uri) => {
        fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);

        component.writeValue({ uri, matchDetection: null });

        expect(component["appOptions"]()).toEqual([{ label: "invalidAppPairing", value: uri }]);
      },
    );

    it("adds an unsupported pairing to the options for a saved URI of an unsupported version", () => {
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);

      component.writeValue({ uri: unsupportedPairingUri, matchDetection: null });

      expect(component["appOptions"]()).toEqual([
        { label: "unsupportedAppPairing", value: unsupportedPairingUri },
      ]);
    });

    it("does not add an option for a new desktop app row", () => {
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.New);

      component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: null });

      expect(component["appOptions"]()).toEqual([]);
    });

    it.each([DESKTOP_APP_URI_PREFIX, invalidPairingUri, "https://example.com", ""])(
      "does not add an option for the URI %p in a website row",
      (uri) => {
        component.writeValue({ uri, matchDetection: null });

        expect(component["appOptions"]()).toEqual([]);
      },
    );

    it("does not add an option for a pairing URI in a website row", () => {
      component.writeValue({ uri: createPairingUri("Notepad"), matchDetection: null });

      expect(component["appOptions"]()).toEqual([]);
    });
  });

  describe("running apps", () => {
    const firstList = [
      createRunningApp("Notepad", 1796169600),
      createRunningApp("Paint", 1796169600),
    ];
    // The same apps listed again later have new pairing timestamps, so their URIs differ
    const secondList = [
      createRunningApp("Calculator", 1796169660),
      createRunningApp("Notepad", 1796169660),
      createRunningApp("Paint", 1796169660),
    ];

    const toOption = (app: DesktopAutotypePairingUri) => ({
      label: app.data.appData.name,
      value: app.toString(),
    });

    function renderNewDesktopAppRow(runningApps: DesktopAutotypePairingUri[]) {
      fixture.componentRef.setInput("recognizeDesktopApps", true);
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.New);
      fixture.componentRef.setInput("runningApps", runningApps);
      component.writeValue({ uri: DESKTOP_APP_URI_PREFIX, matchDetection: UriMatchStrategy.Exact });
      fixture.detectChanges();
    }

    it("lists the running apps in a new desktop app row, labeled with their names", () => {
      renderNewDesktopAppRow(firstList);

      expect(component["appOptions"]()).toEqual(firstList.map(toOption));
    });

    it("passes the running apps to the desktop app dropdown", async () => {
      renderNewDesktopAppRow(firstList);
      await fixture.whenStable();

      const select = fixture.debugElement.query(By.directive(SelectComponent))
        .componentInstance as SelectComponent<string>;
      expect(select.items().map((item) => item.label)).toEqual(["Notepad", "Paint"]);
    });

    it("lists a new list of running apps when it arrives", () => {
      renderNewDesktopAppRow(firstList);

      fixture.componentRef.setInput("runningApps", secondList);

      expect(component["appOptions"]()).toEqual(secondList.map(toOption));
    });

    it("keeps the selected app as an option when a new list of running apps arrives", () => {
      renderNewDesktopAppRow(firstList);
      component["uriForm"].controls.uri.setValue(firstList[0].toString());

      fixture.componentRef.setInput("runningApps", secondList);

      expect(component["appOptions"]()).toEqual([
        toOption(firstList[0]),
        toOption(secondList[0]),
        toOption(secondList[2]),
      ]);
    });

    it("lists the selected app only once when it's running, ignoring the case of its path", () => {
      renderNewDesktopAppRow([]);
      component["uriForm"].controls.uri.setValue(firstList[0].toString());

      fixture.componentRef.setInput("runningApps", [
        createRunningApp("Notepad", 1796169660, "C:\\PROGRAM FILES\\NOTEPAD\\NOTEPAD.EXE"),
        secondList[2],
      ]);

      expect(component["appOptions"]()).toEqual([toOption(firstList[0]), toOption(secondList[2])]);
    });

    it("lists the running apps that share the selected app's executable", () => {
      // A browser and its PWAs run from the same executable but are different apps
      const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
      const netflix = createRunningApp("Netflix", 1796169600, edgePath);
      renderNewDesktopAppRow([netflix]);
      component["uriForm"].controls.uri.setValue(netflix.toString());

      const edge = createRunningApp("Microsoft Edge", 1796169660, edgePath);
      fixture.componentRef.setInput("runningApps", [
        edge,
        createRunningApp("Netflix", 1796169660, edgePath),
      ]);

      expect(component["appOptions"]()).toEqual([toOption(netflix), toOption(edge)]);
    });

    it("keeps the selected app when the parent form writes it back", () => {
      renderNewDesktopAppRow(secondList);

      component.writeValue({
        uri: firstList[0].toString(),
        matchDetection: UriMatchStrategy.Exact,
      });

      expect(component["appOptions"]()).toEqual([
        toOption(firstList[0]),
        toOption(secondList[0]),
        toOption(secondList[2]),
      ]);
    });

    it("does not list the running apps in a saved desktop app row", () => {
      const pairingUri = createPairingUri("Notepad");
      fixture.componentRef.setInput("desktopAppRow", DesktopAppRow.Saved);
      fixture.componentRef.setInput("runningApps", secondList);

      component.writeValue({ uri: pairingUri, matchDetection: null });

      expect(component["appOptions"]()).toEqual([{ label: "Notepad", value: pairingUri }]);
    });

    it("does not list the running apps in a website row", () => {
      fixture.componentRef.setInput("runningApps", secondList);

      component.writeValue({ uri: "https://example.com", matchDetection: null });

      expect(component["appOptions"]()).toEqual([]);
    });
  });

  describe("locked desktop app URIs", () => {
    const pairingUri = createPairingUri("Notepad");
    const invalidPairingUri = "desktopapp://autotype?version=1.0.0&data=invalid";

    const getUriControl = () => component["uriForm"].controls.uri;

    function renderUri(
      uri: string,
      {
        desktopAppRow = DesktopAppRow.Saved,
        recognizeDesktopApps = true,
      }: { desktopAppRow?: DesktopAppRow | null; recognizeDesktopApps?: boolean } = {},
    ) {
      fixture.componentRef.setInput("recognizeDesktopApps", recognizeDesktopApps);
      fixture.componentRef.setInput("desktopAppRow", desktopAppRow);
      component.writeValue({ uri, matchDetection: UriMatchStrategy.Exact });
      fixture.detectChanges();
    }

    it("disables the dropdown of a desktop app saved on the cipher", () => {
      renderUri(pairingUri);

      expect(getUriControl().disabled).toBe(true);
      expect(component["appSelect"]().disabled()).toBe(true);
    });

    it("disables the dropdown of an invalid pairing saved on the cipher", () => {
      renderUri(invalidPairingUri);

      expect(getUriControl().disabled).toBe(true);
      expect(component["appSelect"]().disabled()).toBe(true);
    });

    it("keeps the remove button of a locked desktop app", () => {
      component.canRemove = true;

      renderUri(pairingUri);

      expect(getRemoveButton()).toBeTruthy();
    });

    it("does not disable a desktop app added by the user", () => {
      renderUri(pairingUri, { desktopAppRow: DesktopAppRow.New });

      expect(getUriControl().enabled).toBe(true);
    });

    it("does not disable a desktop app URI typed into a website row", () => {
      renderUri(pairingUri, { desktopAppRow: null });

      expect(getUriControl().enabled).toBe(true);
    });

    it("does not disable a saved desktop app when recognizeDesktopApps is false", () => {
      renderUri(pairingUri, { recognizeDesktopApps: false });

      expect(getUriControl().enabled).toBe(true);
    });

    it("locks a saved desktop app when desktop apps are recognized after it loads", () => {
      renderUri(pairingUri, { recognizeDesktopApps: false });

      fixture.componentRef.setInput("recognizeDesktopApps", true);
      fixture.detectChanges();

      expect(getUriControl().disabled).toBe(true);
    });

    it("keeps a locked desktop app disabled when the row is enabled", () => {
      renderUri(pairingUri);

      component.setDisabledState(true);
      component.setDisabledState(false);

      expect(getUriControl().disabled).toBe(true);
      expect(component["uriForm"].controls.matchDetection.enabled).toBe(true);
    });

    it("keeps a disabled row disabled when desktop apps are recognized", () => {
      renderUri(pairingUri, { desktopAppRow: DesktopAppRow.New, recognizeDesktopApps: false });
      component.setDisabledState(true);

      fixture.componentRef.setInput("recognizeDesktopApps", true);
      fixture.detectChanges();

      expect(getUriControl().disabled).toBe(true);
    });

    it("includes the URI of a locked desktop app when the row's value changes", () => {
      const onChange = jest.fn();
      component.registerOnChange(onChange);
      renderUri(pairingUri);

      component["uriForm"].controls.matchDetection.setValue(UriMatchStrategy.Exact);

      expect(onChange).toHaveBeenLastCalledWith({
        uri: pairingUri,
        matchDetection: UriMatchStrategy.Exact,
      });
    });
  });

  describe("advanced match strategy dialog", () => {
    function testDialogAction(action: "onContinue" | "onCancel", expected: number) {
      const openSpy = jest
        .spyOn(AdvancedUriOptionDialogComponent, "open")
        .mockReturnValue(dialogRefMock);

      component["uriForm"].controls.matchDetection.setValue(UriMatchStrategy.Domain);
      component["uriForm"].controls.matchDetection.setValue(UriMatchStrategy.StartsWith);

      const [, params] = openSpy.mock.calls[0] as [
        DialogService,
        {
          contentKey: string;
          onContinue: () => void;
          onCancel: () => void;
        },
      ];

      params[action]();

      expect(component["uriForm"].value.matchDetection).toBe(expected);
    }

    it("should apply the advanced match strategy when the user continues", () => {
      testDialogAction("onContinue", UriMatchStrategy.StartsWith);
    });

    it("should revert to the previous strategy when the user cancels", () => {
      testDialogAction("onCancel", UriMatchStrategy.Domain);
    });

    it("should warn when the first change after `writeValue` is to an advanced strategy", () => {
      const openSpy = jest
        .spyOn(AdvancedUriOptionDialogComponent, "open")
        .mockReturnValue(dialogRefMock);
      component.writeValue({ uri: "https://example.com", matchDetection: UriMatchStrategy.Exact });

      component["uriForm"].controls.matchDetection.setValue(UriMatchStrategy.StartsWith);

      expect(openSpy).toHaveBeenCalledTimes(1);
    });

    it("should notify the parent form of the restored strategy when the user cancels", () => {
      const onChange = jest.fn();
      component.registerOnChange(onChange);
      const openSpy = jest
        .spyOn(AdvancedUriOptionDialogComponent, "open")
        .mockReturnValue(dialogRefMock);
      component.writeValue({ uri: "https://example.com", matchDetection: UriMatchStrategy.Exact });

      component["uriForm"].controls.matchDetection.setValue(UriMatchStrategy.StartsWith);
      const [, params] = openSpy.mock.calls[0] as [DialogService, { onCancel: () => void }];
      params.onCancel();

      expect(component["uriForm"].controls.matchDetection.value).toBe(UriMatchStrategy.Exact);
      expect(onChange).toHaveBeenLastCalledWith({
        uri: "https://example.com",
        matchDetection: UriMatchStrategy.Exact,
      });
    });
  });

  describe("default match strategy", () => {
    it("applies the default strategy without a confirmation", () => {
      const onChange = jest.fn();
      component.registerOnChange(onChange);
      const openSpy = jest.spyOn(AdvancedUriOptionDialogComponent, "open");
      component.writeValue({ uri: "https://example.com", matchDetection: UriMatchStrategy.Host });

      component["uriForm"].controls.matchDetection.setValue(null);

      expect(openSpy).not.toHaveBeenCalled();
      expect(component["uriForm"].controls.matchDetection.value).toBeNull();
      expect(onChange).toHaveBeenLastCalledWith({
        uri: "https://example.com",
        matchDetection: null,
      });
    });
  });
});
