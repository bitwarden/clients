import { Meta, moduleMetadata, StoryObj } from "@storybook/angular";

import { PaymentMethodType, TransactionType } from "@bitwarden/common/billing/enums";
import {
  BillingInvoiceResponse,
  BillingTransactionResponse,
} from "@bitwarden/common/billing/models/response/billing.response";
import { DAY, fromNow } from "@bitwarden/storybook";

import { SharedModule } from "../../shared";

import { BillingHistoryComponent } from "./billing-history.component";

function createInvoice(number: string, daysAgo: number, paid: boolean) {
  return new BillingInvoiceResponse({
    Id: number,
    Number: number,
    Url: "https://example.com/invoice",
    PdfUrl: "https://example.com/invoice.pdf",
    Date: fromNow(-daysAgo * DAY),
    Amount: 40,
    Paid: paid,
  });
}

export default {
  title: "Billing/Shared/Billing History",
  component: BillingHistoryComponent,
  decorators: [
    moduleMetadata({ imports: [SharedModule], declarations: [BillingHistoryComponent] }),
  ],
} as Meta<BillingHistoryComponent>;

type Story = StoryObj<BillingHistoryComponent>;

/** An account with unpaid and paid invoices and one transaction. */
export const Default: Story = {
  args: {
    openInvoices: [createInvoice("EXAMPLE-0003", 2, false)],
    paidInvoices: [
      createInvoice("EXAMPLE-0002", 32, true),
      createInvoice("EXAMPLE-0001", 62, true),
    ],
    transactions: [
      new BillingTransactionResponse({
        CreatedDate: fromNow(-32 * DAY),
        Amount: 40,
        Type: TransactionType.Charge,
        PaymentMethodType: PaymentMethodType.Card,
        Details: "Visa, *4242",
      }),
    ],
  },
};

/** A new account with nothing billed yet. */
export const Empty: Story = {
  args: {
    openInvoices: [],
    paidInvoices: [],
    transactions: [],
  },
};
