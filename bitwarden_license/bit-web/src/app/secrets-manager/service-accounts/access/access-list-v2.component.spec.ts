import { NO_ERRORS_SCHEMA } from "@angular/core";
import { TestBed } from "@angular/core/testing";

import { AccessTokenView } from "@bitwarden/bit-sm";

import { AccessListV2Component } from "./access-list-v2.component";

class TestAccessListV2Component extends AccessListV2Component {
  testSelect(rows: AccessTokenView[]) {
    this.selected.set(rows);
  }

  testRevokeSelected() {
    this.revokeSelected();
  }
}

function makeToken(id: string): AccessTokenView {
  const token = new AccessTokenView();
  token.id = id;
  token.name = `token-${id}`;
  return token;
}

describe("AccessListV2Component", () => {
  let component: TestAccessListV2Component;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      declarations: [TestAccessListV2Component],
      schemas: [NO_ERRORS_SCHEMA],
    })
      .overrideTemplate(TestAccessListV2Component, "")
      .compileComponents();

    component = TestBed.createComponent(TestAccessListV2Component).componentInstance;
  });

  it("revoke emits the selected tokens", () => {
    const a = makeToken("a");
    const b = makeToken("b");
    const emitted: AccessTokenView[][] = [];
    component.revokeAccessTokensEvent.subscribe((tokens) => emitted.push(tokens));
    component.testSelect([a, b]);

    component.testRevokeSelected();

    expect(emitted).toEqual([[a, b]]);
  });
});
