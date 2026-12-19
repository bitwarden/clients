import { NgModule } from "@angular/core";

import { ControlCardComponent } from "./control-card.component";
import { FormControlCardComponent } from "./form-control-card.component";
import { FormControlGroupComponent } from "./form-control-group.component";
import { FormControlComponent } from "./form-control.component";
import { BitHintDirective } from "./hint.directive";
import { BitLabelComponent } from "./label.component";

@NgModule({
  imports: [
    BitLabelComponent,
    FormControlComponent,
    BitHintDirective,
    FormControlCardComponent,
    FormControlGroupComponent,
    ControlCardComponent,
  ],
  exports: [
    FormControlComponent,
    BitLabelComponent,
    BitHintDirective,
    FormControlCardComponent,
    FormControlGroupComponent,
    ControlCardComponent,
  ],
})
export class FormControlModule {}
