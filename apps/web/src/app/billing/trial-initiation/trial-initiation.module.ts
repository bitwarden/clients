import { CdkStepperModule } from "@angular/cdk/stepper";
import { TitleCasePipe } from "@angular/common";
import { NgModule } from "@angular/core";

import { InputPasswordComponent } from "@bitwarden/auth/angular";
import { FormFieldModule } from "@bitwarden/components";
import { safeProvider } from "@bitwarden/ui-common";

import { SharedModule } from "../../shared";

import { CompleteTrialInitiationComponent } from "./complete-trial-initiation/complete-trial-initiation.component";
import { TrialInitiationCopyService } from "./complete-trial-initiation/trial-initiation-copy.service";
import { TrialBillingStepComponent } from "./trial-billing-step/trial-billing-step.component";
import { VerticalStepperModule } from "./vertical-stepper/vertical-stepper.module";

@NgModule({
  imports: [
    SharedModule,
    CdkStepperModule,
    VerticalStepperModule,
    FormFieldModule,
    TrialBillingStepComponent,
    InputPasswordComponent,
  ],
  declarations: [CompleteTrialInitiationComponent],
  exports: [CompleteTrialInitiationComponent],
  providers: [TitleCasePipe, safeProvider(TrialInitiationCopyService)],
})
export class TrialInitiationModule {}
