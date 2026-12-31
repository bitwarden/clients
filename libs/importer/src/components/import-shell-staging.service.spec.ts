import { TestBed } from "@angular/core/testing";

import { ImportResult } from "../models/import-result";
import {
  onePasswordHandle,
  openedOnePasswordAccount,
} from "../sdk/testing/opened-onepassword-account";

import { ImportShellStagingService } from "./import-shell-staging.service";

describe("ImportShellStagingService", () => {
  it("clears what was staged when the injector providing it is destroyed", () => {
    TestBed.configureTestingModule({ providers: [ImportShellStagingService] });
    const sut = TestBed.inject(ImportShellStagingService);
    sut.stage({ kind: "parsed", importType: "bitwarden", result: new ImportResult() });

    TestBed.resetTestingModule();

    expect(sut.current()).toBeUndefined();
  });

  it("zeroes an import returned to the file step that nobody took when it is destroyed", () => {
    TestBed.configureTestingModule({ providers: [ImportShellStagingService] });
    const sut = TestBed.inject(ImportShellStagingService);
    const bytes = Uint8Array.from([1, 2]);
    sut.returnToFileStep({
      format: "keepasskdbx",
      file: { name: "db.kdbx", bytes },
      password: "pw",
      keyFile: null,
      error: { field: "file", messageKey: "importFileStructureInvalid" },
    });

    TestBed.resetTestingModule();

    expect(Array.from(bytes)).toEqual([0, 0]);
    expect(sut.takeFileStepReturn()).toBeUndefined();
  });

  it("drops a 1Password import returned to step 2 that nobody took when it is destroyed", () => {
    TestBed.configureTestingModule({ providers: [ImportShellStagingService] });
    const sut = TestBed.inject(ImportShellStagingService);
    sut.returnToOnePasswordStep({
      account: { email: "user@example.com", subdomain: "acme", domain: "Global" },
    });

    TestBed.resetTestingModule();

    expect(sut.takeOnePasswordStepReturn()).toBeUndefined();
  });

  it("frees a staged 1Password account when it is destroyed", () => {
    TestBed.configureTestingModule({ providers: [ImportShellStagingService] });
    const sut = TestBed.inject(ImportShellStagingService);
    const handle = onePasswordHandle();
    sut.stage({
      kind: "onepassword",
      account: { email: "user@example.com", subdomain: "acme", domain: "Global" },
      opened: openedOnePasswordAccount(handle),
    });

    TestBed.resetTestingModule();

    expect(handle.free).toHaveBeenCalledTimes(1);
  });
});
