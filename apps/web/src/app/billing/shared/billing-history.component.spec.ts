import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";

import { BillingInvoiceResponse } from "@bitwarden/common/billing/models/response/billing.response";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { TranslationService } from "@bitwarden/common/platform/services/translation.service";

import * as enMessages from "../../../locales/en/messages.json";
import * as ptBrMessages from "../../../locales/pt_BR/messages.json";
import { SharedModule } from "../../shared";

import { BillingHistoryComponent } from "./billing-history.component";

type Messages = Record<string, { message: string }>;

const english: Messages = enMessages;
const brazilianPortuguese: Messages = ptBrMessages;

// Invented text for a language that puts the noun first, which joined words cannot produce.
const nounFirst: Messages = {
  invoices: { message: "Invoices" },
  paid: { message: "Settled" },
  unpaid: { message: "Outstanding" },
  paidInvoices: { message: "Invoices already settled" },
  unpaidInvoices: { message: "Invoices still outstanding" },
};

/** The production lookup, including its English fallback, with preloaded messages. */
class TestTranslationService extends TranslationService {
  translationLocale = "";

  constructor(private readonly messages: Messages) {
    super("en", "", (locale) => Promise.resolve(locale === "en" ? english : this.messages));
    this.supportedTranslationLocales = ["en", "test"];
  }
}

function createInvoice(number: string, paid: boolean) {
  return new BillingInvoiceResponse({
    Id: number,
    Number: number,
    Url: "https://example.com/invoice",
    PdfUrl: "https://example.com/invoice.pdf",
    Date: "2026-01-15T12:00:00Z",
    Amount: 10,
    Paid: paid,
  });
}

describe("BillingHistoryComponent", () => {
  let fixture: ComponentFixture<BillingHistoryComponent>;

  async function render(
    messages: Messages,
    inputs: {
      openInvoices?: BillingInvoiceResponse[];
      paidInvoices?: BillingInvoiceResponse[];
    } = {},
  ) {
    const i18nService = new TestTranslationService(messages);
    await i18nService.init(messages === english ? "en" : "test");

    TestBed.configureTestingModule({
      imports: [SharedModule],
      declarations: [BillingHistoryComponent],
      providers: [{ provide: I18nService, useValue: i18nService }],
    });

    fixture = TestBed.createComponent(BillingHistoryComponent);
    fixture.componentRef.setInput("openInvoices", inputs.openInvoices);
    fixture.componentRef.setInput("paidInvoices", inputs.paidInvoices);
    fixture.detectChanges();
  }

  function getTexts(selector: string) {
    return fixture.debugElement
      .queryAll(By.css(selector))
      .map((element) => element.nativeElement.textContent.trim());
  }

  describe("headings", () => {
    it("renders the English headings", async () => {
      await render(english);

      expect(getTexts("h3")).toEqual(["Unpaid invoices", "Paid invoices", "Transactions"]);
    });

    it("renders the Brazilian Portuguese unpaid heading from its own translation", async () => {
      await render(brazilianPortuguese);

      expect(getTexts("h3")[0]).toBe(brazilianPortuguese.unpaidInvoices.message);
    });

    it("renders whole translations when the language puts the noun first", async () => {
      await render(nounFirst);

      expect(getTexts("h3").slice(0, 2)).toEqual([
        "Invoices still outstanding",
        "Invoices already settled",
      ]);
    });

    it("falls back to the English heading when the translation is missing", async () => {
      await render({ paid: nounFirst.paid, invoices: nounFirst.invoices });

      expect(getTexts("h3")[1]).toBe("Paid invoices");
    });
  });

  it.each([
    ["empty", []],
    ["undefined", undefined],
  ])("renders the headings and empty messages when invoices are %s", async (_, invoices) => {
    await render(english, { openInvoices: invoices, paidInvoices: invoices });

    expect(getTexts("h3").slice(0, 2)).toEqual(["Unpaid invoices", "Paid invoices"]);
    expect(getTexts("p").slice(0, 2)).toEqual(["No unpaid invoices.", "No paid invoices."]);
    expect(getTexts("td")).toEqual([]);
  });

  it("keeps the status label of each invoice in both tables", async () => {
    await render(nounFirst, {
      openInvoices: [createInvoice("0001", false), createInvoice("0002", true)],
      paidInvoices: [createInvoice("0003", true), createInvoice("0004", false)],
    });

    expect(getTexts("td:last-child")).toEqual(["Outstanding", "Settled", "Settled", "Outstanding"]);
  });
});
