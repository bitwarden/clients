import { DropboxAutoBackupStorageAdapter } from "./dropbox-auto-backup.adapter";
import { GoogleDriveAutoBackupStorageAdapter } from "./google-drive-auto-backup.adapter";

describe("OAuth refresh token support", () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it("Google Drive refreshes access token when only refreshToken + clientId are configured", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "fresh-gd-token" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ files: [{ id: "1", name: "bw-backup-20261229-000000.json" }] }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new GoogleDriveAutoBackupStorageAdapter();
    const files = await adapter.listBackups("", {
      targetPath: "",
      providerSecrets: {
        googleDrive: {
          refreshToken: "gd-refresh",
          clientId: "gd-client-id",
          clientSecret: "gd-client-secret",
        },
      },
    });

    expect(files).toHaveLength(1);
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      "https://oauth2.googleapis.com/token",
      expect.objectContaining({ method: "POST" }),
    );
    const secondCallHeaders = fetchMock.mock.calls[1][1].headers as Headers;
    expect(secondCallHeaders.get("authorization")).toBe("Bearer fresh-gd-token");
  });

  it("Dropbox refreshes access token and retries on 401", async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        text: async () => "expired",
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ access_token: "fresh-dbx-token" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ entries: [] as unknown[] }),
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    const adapter = new DropboxAutoBackupStorageAdapter();
    const files = await adapter.listBackups("", {
      targetPath: "",
      providerSecrets: {
        dropbox: {
          accessToken: "expired-dbx-token",
          refreshToken: "dbx-refresh",
          clientId: "dbx-app-key",
        },
      },
    });

    expect(files).toEqual([]);
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://api.dropboxapi.com/oauth2/token",
      expect.objectContaining({ method: "POST" }),
    );
    const thirdCallHeaders = fetchMock.mock.calls[2][1].headers as Headers;
    expect(thirdCallHeaders.get("authorization")).toBe("Bearer fresh-dbx-token");
  });
});
