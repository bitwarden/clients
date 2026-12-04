import { ConnectedAppData } from "../data/connected-app.data";

import { ConnectedApp } from "./connected-app";

describe("ConnectedApp", () => {
  function data(): ConnectedAppData {
    const d = new ConnectedAppData();
    d.id = "id-1";
    d.partnerClientId = "partner.acme";
    d.name = "Acme Bot";
    d.data = "sealed-blob";
    d.creationDate = "2024-01-01T00:00:00.000Z";
    d.revisionDate = "2024-01-02T00:00:00.000Z";
    d.revokedDate = null;
    return d;
  }

  it("constructs a domain model from data", () => {
    const connection = new ConnectedApp(data());

    expect(connection.id).toBe("id-1");
    expect(connection.partnerClientId).toBe("partner.acme");
    expect(connection.name).toBe("Acme Bot");
    // The payload is carried as an opaque SDK-sealed string; crypto is delegated to the SDK.
    expect(connection.data).toBe("sealed-blob");
    expect(connection.creationDate).toEqual(new Date("2024-01-01T00:00:00.000Z"));
    expect(connection.revisionDate).toEqual(new Date("2024-01-02T00:00:00.000Z"));
    expect(connection.revokedDate).toBeNull();
    expect(connection.revoked).toBe(false);
  });

  it("round-trips through toConnectedAppData", () => {
    const connection = new ConnectedApp(data());

    expect(connection.toConnectedAppData()).toEqual(data());
  });

  it("reports revoked when a revoked date is present", () => {
    const d = data();
    d.revokedDate = "2024-02-01T00:00:00.000Z";

    expect(new ConnectedApp(d).revoked).toBe(true);
  });

  it("deserializes from JSON", () => {
    const connection = new ConnectedApp(data());
    const json = JSON.parse(JSON.stringify(connection));

    const restored = ConnectedApp.fromJSON(json);

    expect(restored).toEqual(connection);
  });
});
