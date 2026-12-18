import { Fido2AlgorithmIdentifier } from "../../abstractions/fido2/fido2-authenticator.service.abstraction";

import {
  algorithmById,
  algorithmByKey,
  Fido2AlgorithmCategory,
  preferredAlgorithm,
} from "./fido2-algorithms";

const UnsupportedAlgorithm = 9001;

describe("algorithmById", () => {
  it.each([
    { id: Fido2AlgorithmIdentifier.ES256, category: Fido2AlgorithmCategory.Category1 },
    { id: Fido2AlgorithmIdentifier.ES384, category: Fido2AlgorithmCategory.Category2 },
    { id: Fido2AlgorithmIdentifier.ES512, category: Fido2AlgorithmCategory.Category2 },
    { id: Fido2AlgorithmIdentifier.MLDSA44, category: Fido2AlgorithmCategory.Category2 },
    { id: Fido2AlgorithmIdentifier.MLDSA65, category: Fido2AlgorithmCategory.Category2 },
    { id: Fido2AlgorithmIdentifier.MLDSA87, category: Fido2AlgorithmCategory.Category2 },
  ])("should put algorithm $id in category $category", ({ id, category }) => {
    expect(algorithmById(id)?.category).toBe(category);
  });
});

describe("preferredAlgorithm", () => {
  it.each([
    {
      ids: [Fido2AlgorithmIdentifier.ES256, Fido2AlgorithmIdentifier.ES384],
      expected: Fido2AlgorithmIdentifier.ES384,
    },
    {
      ids: [Fido2AlgorithmIdentifier.ES384, Fido2AlgorithmIdentifier.ES256],
      expected: Fido2AlgorithmIdentifier.ES384,
    },
    {
      ids: [
        Fido2AlgorithmIdentifier.ES384,
        Fido2AlgorithmIdentifier.ES512,
        Fido2AlgorithmIdentifier.ES256,
      ],
      expected: Fido2AlgorithmIdentifier.ES384,
    },
    {
      ids: [
        Fido2AlgorithmIdentifier.ES512,
        Fido2AlgorithmIdentifier.ES384,
        Fido2AlgorithmIdentifier.ES256,
      ],
      expected: Fido2AlgorithmIdentifier.ES512,
    },
    {
      ids: [
        Fido2AlgorithmIdentifier.ES256,
        Fido2AlgorithmIdentifier.MLDSA65,
        Fido2AlgorithmIdentifier.MLDSA44,
      ],
      expected: Fido2AlgorithmIdentifier.MLDSA65,
    },
    {
      ids: [
        Fido2AlgorithmIdentifier.ES256,
        Fido2AlgorithmIdentifier.MLDSA87,
        Fido2AlgorithmIdentifier.MLDSA65,
        Fido2AlgorithmIdentifier.MLDSA44,
      ],
      expected: Fido2AlgorithmIdentifier.MLDSA87,
    },
    {
      ids: [
        Fido2AlgorithmIdentifier.ES256,
        Fido2AlgorithmIdentifier.MLDSA44,
        Fido2AlgorithmIdentifier.MLDSA65,
      ],
      expected: Fido2AlgorithmIdentifier.MLDSA44,
    },
    {
      ids: [UnsupportedAlgorithm, Fido2AlgorithmIdentifier.ES256],
      expected: Fido2AlgorithmIdentifier.ES256,
    },
  ])("should pick $expected from $ids", ({ ids, expected }) => {
    expect(preferredAlgorithm(ids)?.id).toBe(expected);
  });

  it("should return undefined when no algorithm is supported", () => {
    expect(preferredAlgorithm([UnsupportedAlgorithm])).toBeUndefined();
  });
});

describe("algorithmByKey", () => {
  it.each([
    { keyAlgorithm: "ECDSA", keyCurve: "P-256", expected: Fido2AlgorithmIdentifier.ES256 },
    { keyAlgorithm: "ECDSA", keyCurve: "P-384", expected: Fido2AlgorithmIdentifier.ES384 },
    { keyAlgorithm: "ML-DSA-44", keyCurve: "", expected: Fido2AlgorithmIdentifier.MLDSA44 },
    { keyAlgorithm: "ML-DSA-65", keyCurve: "", expected: Fido2AlgorithmIdentifier.MLDSA65 },
    { keyAlgorithm: "ML-DSA-87", keyCurve: "", expected: Fido2AlgorithmIdentifier.MLDSA87 },
    { keyAlgorithm: "ECDSA", keyCurve: "", expected: undefined },
  ])(
    "should map $keyAlgorithm with curve '$keyCurve' to $expected",
    ({ keyAlgorithm, keyCurve, expected }) => {
      expect(algorithmByKey(keyAlgorithm, keyCurve)?.id).toBe(expected);
    },
  );
});
