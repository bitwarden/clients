import { ComponentFixture, TestBed } from "@angular/core/testing";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { NoClientsComponent } from "./no-clients.component";

describe("NoClientsComponent", () => {
  let fixture: ComponentFixture<NoClientsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NoClientsComponent],
      providers: [{ provide: I18nService, useValue: { t: (id: string) => id } }],
    }).compileComponents();

    fixture = TestBed.createComponent(NoClientsComponent);
  });

  function addButton(): HTMLAnchorElement {
    return fixture.nativeElement.querySelector(
      "#no-clients_button_add-organization",
    ) as HTMLAnchorElement;
  }

  it("renders the no-clients title", () => {
    fixture.detectChanges();

    expect((fixture.nativeElement as HTMLElement).textContent).toContain("noClients");
  });

  it("shows an enabled add organization button by default", () => {
    fixture.detectChanges();

    expect(addButton()).not.toBeNull();
    expect(addButton().textContent).toContain("addNewOrganization");
    expect(addButton().getAttribute("aria-disabled")).toBeNull();
  });

  it("hides the button when showAddOrganizationButton is false", () => {
    fixture.componentRef.setInput("showAddOrganizationButton", false);
    fixture.detectChanges();

    expect(addButton()).toBeNull();
  });

  it("disables the button when disableAddOrganizationButton is true", () => {
    fixture.componentRef.setInput("disableAddOrganizationButton", true);
    fixture.detectChanges();

    expect(addButton().getAttribute("aria-disabled")).toBe("true");
  });

  it("emits addNewOrganizationClicked when the button is clicked", () => {
    fixture.detectChanges();
    const clicked = jest.fn();
    fixture.componentInstance.addNewOrganizationClicked.subscribe(clicked);

    addButton().click();

    expect(clicked).toHaveBeenCalledTimes(1);
  });

  it("removes the button when showAddOrganizationButton turns false after the first render", () => {
    fixture.detectChanges();
    expect(addButton()).not.toBeNull();

    fixture.componentRef.setInput("showAddOrganizationButton", false);
    fixture.detectChanges();

    expect(addButton()).toBeNull();
  });

  it("disables the button when disableAddOrganizationButton turns true after the first render", () => {
    fixture.detectChanges();
    expect(addButton().getAttribute("aria-disabled")).toBeNull();

    fixture.componentRef.setInput("disableAddOrganizationButton", true);
    fixture.detectChanges();

    expect(addButton().getAttribute("aria-disabled")).toBe("true");
  });
});
