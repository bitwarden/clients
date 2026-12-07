import { CommonModule } from "@angular/common";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { CipherId, UserId } from "@bitwarden/common/types/guid";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import { BitIconButtonComponent } from "@bitwarden/components";
import {
  REVEALABLE_CIPHERS,
  RevealableCiphers,
  VaultCopyButtonsService,
  VaultItemCopyActionsComponent,
} from "@bitwarden/vault";

import { ItemCopyActionsComponent } from "./item-copy-actions.component";

describe("ItemCopyActionsComponent", () => {
  let fixture: ComponentFixture<ItemCopyActionsComponent>;
  let component: ItemCopyActionsComponent;
  let showQuickCopyActionsSubject: BehaviorSubject<boolean>;
  let revealable$: BehaviorSubject<ReadonlySet<CipherId>>;
  let revealing$: BehaviorSubject<ReadonlySet<CipherId>>;
  let revealedCipherService: MockProxy<RevealedCipherService>;
  const userId = "user-id" as UserId;

  beforeEach(async () => {
    showQuickCopyActionsSubject = new BehaviorSubject(true);
    revealable$ = new BehaviorSubject<ReadonlySet<CipherId>>(new Set());
    revealing$ = new BehaviorSubject<ReadonlySet<CipherId>>(new Set());
    revealedCipherService = mock<RevealedCipherService>();

    await TestBed.configureTestingModule({
      imports: [CommonModule, ItemCopyActionsComponent],
      providers: [
        {
          provide: I18nService,
          useValue: {
            t: (key: string) => key,
          } satisfies Partial<I18nService>,
        },
        {
          provide: VaultCopyButtonsService,
          useValue: {
            showQuickCopyActions$: showQuickCopyActionsSubject.asObservable(),
          } satisfies Partial<VaultCopyButtonsService>,
        },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: RevealedCipherService, useValue: revealedCipherService },
        {
          provide: REVEALABLE_CIPHERS,
          useValue: {
            revealable$: () => revealable$,
            revealing$: () => revealing$,
          } satisfies RevealableCiphers,
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ItemCopyActionsComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput("cipher", {
      name: "My cipher",
    } as CipherViewLike);
  });

  function getSharedComponent(): VaultItemCopyActionsComponent {
    fixture.detectChanges();

    return fixture.debugElement.query(By.directive(VaultItemCopyActionsComponent))
      .componentInstance;
  }

  it("renders the shared vault item copy actions component", () => {
    expect(getSharedComponent()).toBeTruthy();
  });

  it("passes the cipher input through to the shared component", () => {
    const sharedComponent = getSharedComponent();

    expect(sharedComponent.cipher()).toBe(component.cipher());
  });

  it("passes quick copy mode through when enabled by the popup service", () => {
    const sharedComponent = getSharedComponent();

    expect(sharedComponent.showQuickCopyActions()).toBe(true);
  });

  it("renders no copy actions for a restricted cipher without a revealed view", () => {
    fixture.componentRef.setInput("cipher", {
      name: "Restricted",
      partial: true,
    } as CipherViewLike);
    fixture.detectChanges();

    expect(fixture.debugElement.query(By.directive(VaultItemCopyActionsComponent))).toBeNull();
  });

  describe("for a restricted cipher the user may reveal now", () => {
    const showCopyOptions = () =>
      fixture.debugElement.query(By.css("#item-copy-actions_button_show-copy-options"));

    beforeEach(() => {
      revealable$.next(new Set(["leased" as CipherId]));
      fixture.componentRef.setInput("cipher", {
        id: "leased",
        name: "Leased",
        partial: true,
      } as CipherViewLike);
      fixture.detectChanges();
    });

    it("offers one action instead of the copy actions", () => {
      expect(showCopyOptions()).not.toBeNull();
      expect(fixture.debugElement.query(By.directive(VaultItemCopyActionsComponent))).toBeNull();
    });

    it("shows the action loading while the cipher is being revealed", () => {
      const loading = () => showCopyOptions().injector.get(BitIconButtonComponent).loading();
      expect(loading()).toBe(false);

      revealing$.next(new Set(["leased" as CipherId]));
      fixture.detectChanges();

      expect(loading()).toBe(true);
    });

    it("reveals the cipher when the action runs", async () => {
      showCopyOptions().nativeElement.click();
      await fixture.whenStable();

      expect(revealedCipherService.getOrReveal).toHaveBeenCalledWith(userId, "leased");
    });
  });

  it("offers nothing for a restricted cipher the user may not reveal", () => {
    fixture.componentRef.setInput("cipher", {
      id: "unleased",
      name: "Restricted",
      partial: true,
    } as CipherViewLike);
    fixture.detectChanges();

    expect(
      fixture.debugElement.query(By.css("#item-copy-actions_button_show-copy-options")),
    ).toBeNull();
  });

  it("passes quick copy mode through when disabled by the popup service", () => {
    showQuickCopyActionsSubject.next(false);

    const sharedComponent = getSharedComponent();

    expect(sharedComponent.showQuickCopyActions()).toBe(false);
  });
});
