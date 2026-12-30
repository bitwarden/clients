import { FormControl } from "@angular/forms";

import {
  secretKeyWithMessage,
  subdomainWithMessage,
  trimmedEmailWithMessage,
} from "./onepassword-validators";

describe("secretKeyWithMessage", () => {
  const validate = (value: string) => secretKeyWithMessage("bad key")(new FormControl(value));

  it.each([
    "A3-AAAAAA-AAAAAAAAAAAAAAAAAAAAAAAAAA",
    " a3-aaaaaa-aaaaaaaaaaaaaaaaaaaaaaaaaa ",
    "A3AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    "",
  ])("accepts %j", (value) => {
    expect(validate(value)).toBeNull();
  });

  it.each([
    "A3-AAAAAA-AAAAAAAAAAAAAAAAAAAAAAAAA",
    "A4-AAAAAA-AAAAAAAAAAAAAAAAAAAAAAAAAA",
    "not a secret key",
  ])("refuses %j", (value) => {
    expect(validate(value)).toEqual({ secretKey: { message: "bad key" } });
  });
});

describe("trimmedEmailWithMessage", () => {
  const validate = (value: string) => trimmedEmailWithMessage("bad email")(new FormControl(value));

  it.each(["user@example.com", " user@example.com ", ""])("accepts %j", (value) => {
    expect(validate(value)).toBeNull();
  });

  it("refuses an incomplete address", () => {
    expect(validate("user@")).toEqual({ trimmedEmail: { message: "bad email" } });
  });
});

describe("subdomainWithMessage", () => {
  const validate = (value: string) => subdomainWithMessage("bad address")(new FormControl(value));

  it.each(["my", " Acme-Corp ", ""])("accepts %j", (value) => {
    expect(validate(value)).toBeNull();
  });

  it.each(["acme.1password.com", "-acme", "acme-"])("refuses %j", (value) => {
    expect(validate(value)).toEqual({ subdomain: { message: "bad address" } });
  });
});
