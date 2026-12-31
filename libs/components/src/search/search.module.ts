import { NgModule } from "@angular/core";

import { SearchOptionDirective } from "./search-option.directive";
import { SearchComponent } from "./search.component";

@NgModule({
  imports: [SearchComponent, SearchOptionDirective],
  exports: [SearchComponent, SearchOptionDirective],
})
export class SearchModule {}
