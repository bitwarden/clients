import { A11yModule } from "@angular/cdk/a11y";
import { DragDropModule } from "@angular/cdk/drag-drop";
import { LayoutModule } from "@angular/cdk/layout";
import { OverlayModule, OVERLAY_DEFAULT_CONFIG } from "@angular/cdk/overlay";
import { ScrollingModule } from "@angular/cdk/scrolling";
import { CurrencyPipe, DatePipe } from "@angular/common";
import { NgModule } from "@angular/core";
import { FormsModule, ReactiveFormsModule } from "@angular/forms";
import { BrowserModule } from "@angular/platform-browser";
import { BrowserAnimationsModule } from "@angular/platform-browser/animations";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { UserVerificationDialogComponent } from "@bitwarden/auth/angular";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import {
  CipherReportExclusionService,
  DefaultCipherReportExclusionService,
  DefaultVaultHealthReportService,
  VaultHealthReportService,
} from "@bitwarden/common/dirt/vault-health/services";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherRiskService } from "@bitwarden/common/vault/abstractions/cipher-risk.service";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import {
  DialogModule,
  AvatarModule,
  ButtonModule,
  FormFieldModule,
  ToastModule,
  CalloutModule,
  LinkModule,
  BerryComponent,
  BottomNavItemComponent,
  BottomNavigationComponent,
} from "@bitwarden/components";
import { KEEPER_SSO_TAB_MONITOR, LASTPASS_IMPORT_PAGE_FOCUS } from "@bitwarden/importer-ui";
import { safeProvider } from "@bitwarden/ui-common";

import { AccountComponent } from "../auth/popup/account-switching/account.component";
import { CurrentAccountComponent } from "../auth/popup/account-switching/current-account.component";
import { AccountSecurityComponent } from "../auth/popup/settings/account-security.component";
import { AutofillComponent } from "../autofill/popup/settings/autofill.component";
import { NotificationsSettingsComponent } from "../autofill/popup/settings/notifications.component";
import { PopOutComponent } from "../platform/popup/components/pop-out.component";
import { PopupFocusWrapDirective } from "../platform/popup/components/popup-focus-wrap.directive";
import { PopupFooterComponent } from "../platform/popup/layout/popup-footer.component";
import { PopupHeaderComponent } from "../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../platform/popup/layout/popup-page.component";
import { PopupTabNavigationComponent } from "../platform/popup/layout/popup-tab-navigation.component";
import { BrowserKeeperSsoTabMonitor } from "../tools/popup/settings/import/browser-keeper-sso-tab-monitor";
import { BrowserLastPassImportPageFocus } from "../tools/popup/settings/import/browser-lastpass-import-page-focus";

import { AppRoutingModule } from "./app-routing.module";
import { AppComponent } from "./app.component";
import { ExtensionAnonLayoutWrapperComponent } from "./components/extension-anon-layout-wrapper/extension-anon-layout-wrapper.component";
import { ServicesModule } from "./services/services.module";
import { TabsV2Component } from "./tabs-v2.component";

// Register the locales for the application
import "../platform/popup/locales";

@NgModule({
  imports: [
    A11yModule,
    AppRoutingModule,
    AutofillComponent,
    AccountSecurityComponent,
    ToastModule.forRoot({
      maxOpened: 2,
      autoDismiss: true,
      closeButton: true,
      positionClass: "toast-top-full-width",
    }),
    BrowserAnimationsModule,
    BrowserModule,
    DragDropModule,
    FormsModule,
    JslibModule,
    LayoutModule,
    OverlayModule,
    ReactiveFormsModule,
    ScrollingModule,
    ServicesModule,
    DialogModule,
    AvatarModule,
    AccountComponent,
    ButtonModule,
    NotificationsSettingsComponent,
    PopOutComponent,
    PopupFocusWrapDirective,
    PopupPageComponent,
    PopupTabNavigationComponent,
    BottomNavItemComponent,
    BottomNavigationComponent,
    BerryComponent,
    PopupFooterComponent,
    PopupHeaderComponent,
    UserVerificationDialogComponent,
    CurrentAccountComponent,
    FormFieldModule,
    ExtensionAnonLayoutWrapperComponent,
    CalloutModule,
    LinkModule,
  ],
  declarations: [AppComponent, TabsV2Component],
  exports: [CalloutModule],
  providers: [
    CurrencyPipe,
    DatePipe,
    { provide: KEEPER_SSO_TAB_MONITOR, useClass: BrowserKeeperSsoTabMonitor },
    { provide: LASTPASS_IMPORT_PAGE_FOCUS, useClass: BrowserLastPassImportPageFocus },
    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
    safeProvider({
      provide: CipherReportExclusionService,
      useClass: DefaultCipherReportExclusionService,
      deps: [ApiService, CipherService, ConfigService],
    }),
    safeProvider({
      provide: VaultHealthReportService,
      useClass: DefaultVaultHealthReportService,
      deps: [CipherRiskService, LogService, CipherReportExclusionService],
    }),
  ],
  bootstrap: [AppComponent],
})
export class AppModule {}
