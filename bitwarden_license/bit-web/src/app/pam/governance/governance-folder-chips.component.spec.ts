import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideRouter } from "@angular/router";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { I18nMockService } from "@bitwarden/components";

import type { NamedRef } from "./governance";
import { GovernanceFolderChipsComponent } from "./governance-folder-chips.component";

const REF = (id: string, name: string | null = id): NamedRef => ({ id, name });

describe("GovernanceFolderChipsComponent", () => {
  let fixture: ComponentFixture<GovernanceFolderChipsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [GovernanceFolderChipsComponent],
      providers: [
        provideRouter([]),
        {
          provide: I18nService,
          useValue: new I18nMockService({
            pamGovernanceMoreChip: "+__$1__",
            pamGovernanceMoreReachableSharedFolderRevised: "__$1__ more accessible shared folders",
            pamGovernanceMoreProtectedSharedFolderRevised: "__$1__ more controlled shared folders",
            pamGovernanceNone: "None",
            pamGovernanceReachableThroughRevised: "Accessible in",
            pamGovernanceProtectedInRevised: "Controlled in",
            close: "Close",
          }),
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(GovernanceFolderChipsComponent);
    fixture.componentRef.setInput("variant", "reachable");
    fixture.componentRef.setInput("label", (ref: NamedRef) => `Folder ${ref.id}`);
  });

  const set = (folders: NamedRef[]) => {
    fixture.componentRef.setInput("folders", folders);
    fixture.detectChanges();
  };
  const root = () => fixture.nativeElement as HTMLElement;
  const trigger = () => root().querySelector<HTMLButtonElement>("button[bit-chip-action]");
  const overlay = () => document.querySelector(".cdk-overlay-container")?.textContent ?? "";

  it("renders a dash with screen reader text for an empty list", () => {
    set([]);
    expect(root().querySelector("a, button")).toBeNull();
    expect(root().querySelector("[aria-hidden='true']")?.textContent).toContain("\u2014");
    expect(root().querySelector(".tw-sr-only")?.textContent).toContain("None");
  });

  it("renders the first folder and no +N for a single folder", () => {
    set([REF("a")]);
    expect(root().textContent).toContain("Folder a");
    expect(trigger()).toBeNull();
  });

  it("renders +N with a parameterised accessible name for several folders", () => {
    set([REF("a"), REF("b"), REF("c")]);
    const button = trigger()!;
    expect(root().textContent).toContain("Folder a");
    expect(root().textContent).not.toContain("Folder b");
    expect(button.textContent).toContain("+2");
    expect(button.getAttribute("aria-label")).toBe("2 more accessible shared folders");
    expect(button.getAttribute("aria-label")).toContain(
      button.textContent!.replace("+", "").trim(),
    );
    expect(button.type).toBe("button");
  });

  it("words the accessible name for protected folders", () => {
    fixture.componentRef.setInput("variant", "protected");
    set([REF("a"), REF("b")]);
    expect(trigger()!.getAttribute("aria-label")).toBe("1 more controlled shared folders");
  });

  it("gives the trigger an id from the row label", () => {
    fixture.componentRef.setInput("rowLabel", "Prod DB");
    set([REF("a"), REF("b")]);
    expect(trigger()!.id).toBe("governance_button_more-reachable-Prod-DB");
  });

  it("links a folder only when the link function returns a target", () => {
    fixture.componentRef.setInput("link", (ref: NamedRef) =>
      ref.id === "a" ? { route: ["/vault"], queryParams: { collectionId: ref.id } } : null,
    );
    set([REF("a")]);
    expect(root().querySelector("a")?.getAttribute("href")).toBe("/vault?collectionId=a");

    set([REF("b")]);
    expect(root().querySelector("a")).toBeNull();
    expect(root().textContent).toContain("Folder b");
  });

  it("renders plain chips, not anchors, when no link function is given", () => {
    set([REF("a")]);
    expect(root().querySelector("a")).toBeNull();
    expect(root().textContent).toContain("Folder a");
  });

  it("opens a popover with only the remaining folders from the keyboard-focusable trigger", async () => {
    fixture.componentRef.setInput("link", (): null => null);
    set([REF("a"), REF("b"), REF("c")]);
    const button = trigger()!;

    // A native button is in the tab order and Enter or Space fires its click.
    expect(button.tabIndex).toBeGreaterThanOrEqual(0);
    button.focus();
    expect(document.activeElement).toBe(button);
    button.click();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(overlay()).toContain("Accessible in");
    expect(overlay()).toContain("Folder b");
    expect(overlay()).toContain("Folder c");
    expect(overlay()).not.toContain("Folder a");
  });

  it("links popover folders by the same rule", async () => {
    fixture.componentRef.setInput("link", (ref: NamedRef) =>
      ref.id === "b" ? { route: ["/vault"], queryParams: { collectionId: ref.id } } : null,
    );
    set([REF("a"), REF("b"), REF("c")]);
    trigger()!.click();
    fixture.detectChanges();
    await fixture.whenStable();

    const links = document.querySelectorAll(".cdk-overlay-container a[bit-chip-action]");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("/vault?collectionId=b");
  });
});
