import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { UriMatchStrategy } from "@bitwarden/common/models/domain/domain-service";
import { AnimationControlService } from "@bitwarden/common/platform/abstractions/animation-control.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { CipherType } from "@bitwarden/common/vault/enums";
import { CardView } from "@bitwarden/common/vault/models/view/card.view";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { IdentityView } from "@bitwarden/common/vault/models/view/identity.view";
import { LoginView } from "@bitwarden/common/vault/models/view/login.view";

import { BrowserApi } from "../../platform/browser/browser-api";
import { formWith, pageWith } from "../field-scoring/field-scoring.spec-util";
import type AutofillField from "../models/autofill-field";
import type AutofillPageDetails from "../models/autofill-page-details";
import type AutofillScript from "../models/autofill-script";
import { AutofillInlineMenuContentService } from "../overlay/inline-menu/abstractions/autofill-inline-menu-content.service";
import { createChromeTabMock } from "../spec/autofill-mocks";
import { ElementWithOpId, FillableFormFieldElement } from "../types";

import { DomElementVisibilityService } from "./abstractions/dom-element-visibility.service";
import { AutofillOverlayContentService } from "./autofill-overlay-content.service";
import AutofillService from "./autofill.service";
import { DomQueryService } from "./dom-query.service";
import { InlineMenuFieldQualificationService } from "./inline-menu-field-qualification.service";

type Flags = { menu: boolean; fill: boolean };

const text = (label: string, properties: Partial<AutofillField> = {}): Partial<AutofillField> => ({
  opid: label,
  "label-tag": label,
  ...properties,
});
const email = text("Email", { type: "email" });
const password = text("Password", { type: "password" });

/** Made anew each time, because the menu notes its offers on the fields. */
const pages: Record<string, () => AutofillPageDetails> = {
  login: () => pageWith([text("School ID"), text("User ID"), password]),
  "sign-up": () =>
    pageWith(
      [text("First name"), text("Username"), email, password],
      [formWith({ htmlID: "register", htmlAncestorHeadings: ["Create an account"] })],
    ),
  card: () =>
    pageWith([
      text("Name on card"),
      text("Card number"),
      text("Expiration date", { placeholder: "MM/YY" }),
      text("Security code"),
      text("Billing zip code"),
    ]),
  contact: () =>
    pageWith(
      [text("Name"), email, text("Phone"), text("Message", { tagName: "textarea" })],
      [formWith({ htmlAncestorHeadings: ["Contact us"] })],
    ),
  newsletter: () =>
    pageWith([email], [formWith({ htmlAncestorHeadings: ["Subscribe to our newsletter"] })]),
};

const items = [
  Object.assign(new CipherView(), {
    id: "login",
    type: CipherType.Login,
    login: Object.assign(new LoginView(), { username: "login-username", password: "secret" }),
  }),
  Object.assign(new CipherView(), {
    id: "card",
    type: CipherType.Card,
    card: Object.assign(new CardView(), {
      cardholderName: "Jane Doe",
      number: "4111111111111111",
      code: "123",
      expMonth: "3",
      expYear: "2031",
    }),
  }),
  Object.assign(new CipherView(), {
    id: "identity",
    type: CipherType.Identity,
    identity: Object.assign(new IdentityView(), {
      firstName: "Jane",
      lastName: "Doe",
      email: "jane@home.example",
      phone: "555-0100",
      postalCode: "62701",
      username: "identity-username",
    }),
  }),
];

function configServiceWith({ menu, fill }: Flags) {
  const configService = mock<ConfigService>();
  const values: Partial<Record<FeatureFlag, boolean>> = {
    [FeatureFlag.InlineMenuFieldScoring]: menu,
    [FeatureFlag.AutofillFieldScoring]: fill,
  };
  configService.getFeatureFlag.mockImplementation(async (flag) => values[flag] as never);
  return configService;
}

/** What the inline menu offers on each field, by `opid`. */
async function menuOn(page: AutofillPageDetails, flags: Flags) {
  const configService = configServiceWith(flags);
  const service = new AutofillOverlayContentService(
    new DomQueryService(),
    mock<DomElementVisibilityService>(),
    new InlineMenuFieldQualificationService(),
    mock<AutofillInlineMenuContentService>(),
  );
  service["showInlineMenuCards"] = true;
  service["showInlineMenuIdentities"] = true;
  jest.spyOn(service as any, "sendExtensionMessage").mockImplementation(async (command) =>
    // Answers as `RuntimeBackground` does.
    command === "getInlineMenuFieldScoringFlag"
      ? { result: await configService.getFeatureFlag(FeatureFlag.InlineMenuFieldScoring) }
      : undefined,
  );
  const elements = page.fields.map(({ opid }) => {
    const element = document.createElement("input") as ElementWithOpId<FillableFormFieldElement>;
    element.opid = opid;
    document.body.appendChild(element);
    return element;
  });

  await Promise.all(
    page.fields.map((field, index) => service.setupOverlayListeners(elements[index], field, page)),
  );
  const offers = page.fields.map(({ opid, inlineMenuFillType }, index) => [
    opid,
    service["formFieldElements"].has(elements[index]) ? inlineMenuFillType : "no menu",
  ]);

  service.destroy();
  document.body.innerHTML = "";
  return Object.fromEntries(offers);
}

/** What each item writes when the user asks to fill it: the values by `opid`. */
async function fillOn(page: AutofillPageDetails, flags: Flags) {
  const domainSettingsService = mock<DomainSettingsService>();
  domainSettingsService.getUrlEquivalentDomains.mockReturnValue(of(new Set<string>()));
  domainSettingsService.resolvedDefaultUriMatchStrategy$ = of(UriMatchStrategy.Domain);
  const billingService = mock<BillingAccountProfileStateService>();
  billingService.hasPremiumFromAnySource$.mockReturnValue(of(true));
  const autofillSettingsService = mock<AutofillSettingsServiceAbstraction>();
  autofillSettingsService.autoCopyTotp$ = of(false);
  const animationControlService = mock<AnimationControlService>();
  animationControlService.enableAutofillAnimation$ = of(true);
  const service = new AutofillService(
    mock(),
    autofillSettingsService,
    mock(),
    mock(),
    mock(),
    domainSettingsService,
    mock(),
    billingService,
    mock(),
    mockAccountServiceWith("user" as UserId),
    mock(),
    mock(),
    mock(),
    animationControlService,
    mock(),
    configServiceWith(flags),
  );
  const tab = createChromeTabMock({ id: 1, url: page.url });
  const send: jest.SpyInstance = jest
    .spyOn(BrowserApi, "tabSendMessage")
    .mockResolvedValue(undefined);

  const written: Record<string, Record<string, string>> = {};
  for (const cipher of items) {
    send.mockClear();
    await service.doAutoFill({
      tab,
      cipher,
      pageDetails: [{ frameId: 0, tab, details: page }],
      userInitiated: true,
      fillNewPassword: true,
      allowTotpAutofill: true,
    });
    const script: AutofillScript["script"] = send.mock.lastCall?.[1].fillScript.script ?? [];
    written[cipher.id] = Object.fromEntries(
      script.flatMap(([action, opid, value]) =>
        action === "fill_by_opid" ? [[opid, value] as const] : [],
      ),
    );
  }
  return written;
}

describe("the flags of field scoring", () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe.each(Object.keys(pages))("on a %s page", (name) => {
    const page = pages[name];

    it.each([true, false])("leave the menu to its own flag when that is %s", async (menu) => {
      expect(await menuOn(page(), { menu, fill: true })).toEqual(
        await menuOn(page(), { menu, fill: false }),
      );
    });

    it.each([true, false])("leave the fill to its own flag when that is %s", async (fill) => {
      expect(await fillOn(page(), { menu: true, fill })).toEqual(
        await fillOn(page(), { menu: false, fill }),
      );
    });
  });

  // Without a difference, the tests above would pass if both sides ignored the flags.
  it("change what each side does on some page", async () => {
    const changed = async (side: typeof menuOn | typeof fillOn) => {
      const names = [];
      for (const [name, page] of Object.entries(pages)) {
        const off = await side(page(), { menu: false, fill: false });
        const on = await side(page(), { menu: true, fill: true });
        if (JSON.stringify(off) !== JSON.stringify(on)) {
          names.push(name);
        }
      }
      return names;
    };

    expect(await changed(menuOn)).toEqual(["sign-up", "card", "contact"]);
    expect(await changed(fillOn)).toEqual(["sign-up", "contact"]);
  });
});
