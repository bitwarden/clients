import { EventType, EventView } from "@bitwarden/common/dirt/event-logs";

import { EventExportService } from "./event-export.service";

describe("EventExportService", () => {
  const service = new EventExportService();
  const event = (cipherId: string | null) =>
    ({
      humanReadableMessage: "Viewed item 1a2b3c4d.",
      type: EventType.Cipher_ClientViewed,
      cipherId,
    }) as EventView;

  it("fills the item name column from the given names", async () => {
    const csv = await service.getEventExport(
      [event("cipher-1"), event("deleted-cipher")],
      new Map([["cipher-1", "Shared AWS root"]]),
    );

    const [header, first, second] = csv.split("\r\n");
    expect(header.endsWith(",itemName")).toBe(true);
    expect(first.endsWith(",Shared AWS root")).toBe(true);
    expect(second.endsWith(",")).toBe(true);
  });

  it("escapes item names that a spreadsheet would run as formulas", async () => {
    const csv = await service.getEventExport(
      [event("cipher-1")],
      new Map([["cipher-1", '=HYPERLINK("https://example.com")']]),
    );

    expect(csv).toContain(`"'=HYPERLINK(""https://example.com"")"`);
  });
});
