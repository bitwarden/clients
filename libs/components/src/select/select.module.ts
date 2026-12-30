import { NgModule } from "@angular/core";

import { OptionComponent } from "./option.component";
import { SelectCardComponent } from "./select-card.component";
import { SelectComponent } from "./select.component";

@NgModule({
  imports: [SelectComponent, OptionComponent, SelectCardComponent],
  exports: [SelectComponent, OptionComponent, SelectCardComponent],
})
export class SelectModule {}
