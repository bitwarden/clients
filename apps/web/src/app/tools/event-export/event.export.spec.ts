import { EventType, EventView } from "@bitwarden/common/dirt/event-logs";

import { EventExport } from "./event.export";

describe("EventExport", () => {
  const event = {
    humanReadableMessage: "Viewed item 1a2b3c4d.",
    type: EventType.Cipher_ClientViewed,
  } as EventView;

  it("appends the item name as the last column", () => {
    const columns = Object.keys(new EventExport(event, "Shared AWS root"));

    expect(columns).toEqual([
      "message",
      "appIcon",
      "appName",
      "userId",
      "userName",
      "userEmail",
      "date",
      "ip",
      "type",
      "installationId",
      "itemName",
    ]);
  });

  it("keeps the item name column empty when no name was resolved", () => {
    expect(new EventExport(event).itemName).toBeUndefined();
  });
});
