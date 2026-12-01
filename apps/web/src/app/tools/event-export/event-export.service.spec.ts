import { EventType, EventView } from "@bitwarden/common/dirt/event-logs";

import { EventExportService } from "./event-export.service";

const HEADER =
  '"message","appIcon","appName","userId","userName","userEmail","date","ip","type","installationId"';

function buildEvent(userName: string): EventView {
  return new EventView({
    message: "raw message",
    humanReadableMessage: "Logged in",
    appIcon: "bwi-globe",
    appName: "Web Vault",
    userId: "user-id",
    actingUserId: "user-id",
    userName,
    userEmail: "user@example.com",
    date: "2026-12-01T10:00:00.000Z",
    ip: "127.0.0.1",
    type: EventType.User_LoggedIn,
    installationId: "installation-id",
    systemUser: null,
    serviceAccountId: null,
  });
}

describe("EventExportService", () => {
  let service: EventExportService;

  beforeEach(() => {
    service = new EventExportService();
  });

  describe("getEventExport", () => {
    it.each([
      ["a plain name", "Plain", '"Plain"'],
      ["a comma", "Comma, value", '"Comma, value"'],
      ["an embedded quote", 'Quote "x"', '"Quote ""x"""'],
      ["a line break", "Line\nbreak", '"Line\nbreak"'],
      ["a leading minus", "-leading", '"\'-leading"'],
      ["a leading equals", "=1+1", '"\'=1+1"'],
      ["a leading apostrophe", "'quoted", '"\'quoted"'],
    ])("should write a user name with %s", async (_case, userName, cell) => {
      const csv = await service.getEventExport([buildEvent(userName)]);

      expect(csv).toBe(
        `${HEADER}\r\n` +
          `"Logged in","bwi-globe","Web Vault","user-id",${cell},"user@example.com",` +
          '"2026-12-01T10:00:00.000Z","127.0.0.1","User_LoggedIn","installation-id"',
      );
    });

    it("should return an empty string when there are no events", async () => {
      const csv = await service.getEventExport([]);

      expect(csv).toBe("");
    });
  });
});
