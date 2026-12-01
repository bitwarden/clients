import { CollectionTypes } from "./collection";
import {
  CollectionAccessDetailsResponse,
  CollectionAccessReportResponse,
} from "./collection.response";

describe("CollectionAccessReportResponse", () => {
  // The shape returned by GET /organizations/{id}/collections/access
  const slim = {
    id: "c1",
    name: "2.enc|name",
    type: 1,
    defaultUserCollectionEmail: "a@b.c",
    object: "collectionAccessReport",
    users: [{ id: "u1", readOnly: true, hidePasswords: false, manage: false }],
    groups: [{ id: "g1", readOnly: false, hidePasswords: true, manage: true }],
  };

  it("maps every field of the response", () => {
    const response = new CollectionAccessReportResponse(slim);

    expect(response.id).toBe("c1");
    expect(response.name).toBe("2.enc|name");
    expect(response.type).toBe(CollectionTypes.DefaultUserCollection);
    expect(response.defaultUserCollectionEmail).toBe("a@b.c");
    expect(response.users).toEqual([
      expect.objectContaining({ id: "u1", readOnly: true, hidePasswords: false, manage: false }),
    ]);
    expect(response.groups).toEqual([
      expect.objectContaining({ id: "g1", readOnly: false, hidePasswords: true, manage: true }),
    ]);
  });

  it("defaults absent assignments to empty lists and an absent type to shared", () => {
    const response = new CollectionAccessReportResponse({ id: "c1", name: "n" });

    expect(response.users).toEqual([]);
    expect(response.groups).toEqual([]);
    expect(response.type).toBe(CollectionTypes.SharedCollection);
    expect(response.defaultUserCollectionEmail).toBeUndefined();
  });

  it("treats null assignments and a null email as absent", () => {
    const response = new CollectionAccessReportResponse({
      id: "c1",
      name: "n",
      type: 0,
      defaultUserCollectionEmail: null,
      users: null,
      groups: null,
    });

    expect(response.users).toEqual([]);
    expect(response.groups).toEqual([]);
    expect(response.defaultUserCollectionEmail).toBeUndefined();
  });

  // Released clients parse this endpoint with CollectionAccessDetailsResponse.
  it("can still be parsed by CollectionAccessDetailsResponse", () => {
    const response = new CollectionAccessDetailsResponse(slim);

    expect(response.id).toBe("c1");
    expect(response.users.map((u) => u.id)).toEqual(["u1"]);
    expect(response.groups.map((g) => g.id)).toEqual(["g1"]);
    expect(response.readOnly).toBe(false);
    expect(response.manage).toBe(false);
    expect(response.hidePasswords).toBe(false);
    expect(response.assigned).toBe(false);
    expect(response.unmanaged).toBe(false);
  });
});
