import { ChangeDetectionStrategy, Component, input, NO_ERRORS_SCHEMA, Pipe } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { provideRouter } from "@angular/router";

import { engine } from "@bitwarden/generator-core";

import { BrowserApi } from "../../../platform/browser/browser-api";

import { CredentialGeneratorComponent } from "./credential-generator.component";

@Component({
  selector: "tools-credential-generator",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubGeneratorComponent {
  readonly website = input<string | null>();
}

@Pipe({ name: "i18n" })
class StubI18nPipe {
  transform(value: string) {
    return value;
  }
}

describe("popup CredentialGeneratorComponent", () => {
  async function render(tab: () => Promise<Partial<chrome.tabs.Tab> | null>) {
    jest.spyOn(BrowserApi, "getTabFromCurrentWindow").mockImplementation(tab as any);
    TestBed.configureTestingModule({ providers: [provideRouter([])] }).overrideComponent(
      CredentialGeneratorComponent,
      { set: { imports: [StubGeneratorComponent, StubI18nPipe], schemas: [NO_ERRORS_SCHEMA] } },
    );
    const fixture = TestBed.createComponent(CredentialGeneratorComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.debugElement.query(By.directive(StubGeneratorComponent))?.componentInstance as
      StubGeneratorComponent | undefined;
  }

  it("passes the active tab URL as the website, so catch-all website names generate", async () => {
    const generator = await render(async () => ({ url: "https://example.com/login" }));

    expect(generator?.website()).toBe("https://example.com/login");

    const randomizer = new engine.EmailRandomizer({ pick: jest.fn(), pickWord: jest.fn() } as any);
    const credential = await randomizer.generate(
      { source: "password", website: generator!.website() } as any,
      { catchallType: "website-name", catchallDomain: "mydomain.test" } as any,
    );
    expect(credential.credential).toBe("example.com@mydomain.test");
  });

  it("renders the generator with a null website when the tab has no URL", async () => {
    const generator = await render(async () => ({}));

    expect(generator?.website()).toBeNull();
  });

  it("renders the generator with a null website when the tab lookup fails", async () => {
    const generator = await render(() => Promise.reject(new Error("no tabs")));

    expect(generator?.website()).toBeNull();
  });
});
