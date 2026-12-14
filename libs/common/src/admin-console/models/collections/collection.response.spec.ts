import { CollectionTypes } from "./collection";
import {
  CollectionAccessDetailsResponse,
  CollectionAssignmentsResponse,
} from "./collection.response";

describe("CollectionAssignmentsResponse", () => {
  // The shape returned by GET /organizations/{id}/collections/access
  const collectionAssignments = {
    id: "c1",
    organizationId: "o1",
    externalId: "ext-1",
    name: "2.enc|name",
    type: 1,
    defaultUserCollectionEmail: "a@b.c",
    object: "collectionAssignments",
    users: [{ id: "u1", readOnly: true, hidePasswords: false, manage: false }],
    groups: [{ id: "g1", readOnly: false, hidePasswords: true, manage: true }],
  };

  it("maps every field of the response", () => {
    const response = new CollectionAssignmentsResponse(collectionAssignments);

    expect(response.id).toBe("c1");
    expect(response.organizationId).toBe("o1");
    expect(response.externalId).toBe("ext-1");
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
    const response = new CollectionAssignmentsResponse({ id: "c1", name: "n" });

    expect(response.users).toEqual([]);
    expect(response.groups).toEqual([]);
    expect(response.type).toBe(CollectionTypes.SharedCollection);
    expect(response.defaultUserCollectionEmail).toBeUndefined();
    expect(response.externalId).toBeUndefined();
  });

  it("treats null assignments and a null email as absent", () => {
    const response = new CollectionAssignmentsResponse({
      id: "c1",
      name: "n",
      type: 0,
      defaultUserCollectionEmail: null,
      externalId: null,
      users: null,
      groups: null,
    });

    expect(response.users).toEqual([]);
    expect(response.groups).toEqual([]);
    expect(response.defaultUserCollectionEmail).toBeUndefined();
    expect(response.externalId).toBeUndefined();
  });

  // Released clients parse this endpoint with CollectionAccessDetailsResponse.
  it("can still be parsed by CollectionAccessDetailsResponse", () => {
    const response = new CollectionAccessDetailsResponse(collectionAssignments);

    expect(response.id).toBe("c1");
    expect(response.organizationId).toBe("o1");
    expect(response.externalId).toBe("ext-1");
    expect(response.users.map((u) => u.id)).toEqual(["u1"]);
    expect(response.groups.map((g) => g.id)).toEqual(["g1"]);
    expect(response.readOnly).toBe(false);
    expect(response.manage).toBe(false);
    expect(response.hidePasswords).toBe(false);
    expect(response.assigned).toBe(false);
    expect(response.unmanaged).toBe(false);
  });
});
