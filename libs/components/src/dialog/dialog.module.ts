import { DialogModule as CdkDialogModule } from "@angular/cdk/dialog";
import { NgModule } from "@angular/core";

import { DialogComponent } from "./dialog/dialog.component";
import { DialogService } from "./dialog.service";
import { DialogCloseDirective } from "./directives/dialog-close.directive";
import { DialogHeaderIconTileDirective } from "./directives/dialog-header-icon-tile.directive";
import { DialogHeaderImageDirective } from "./directives/dialog-header-image.directive";
import { DialogTitleContainerDirective } from "./directives/dialog-title-container.directive";
import {
  DialogFooterDirective,
  IconDirective,
  SimpleDialogComponent,
} from "./simple-dialog/simple-dialog.component";

@NgModule({
  imports: [
    CdkDialogModule,
    DialogCloseDirective,
    DialogComponent,
    DialogHeaderIconTileDirective,
    DialogHeaderImageDirective,
    DialogTitleContainerDirective,
    SimpleDialogComponent,
    IconDirective,
    DialogFooterDirective,
  ],
  exports: [
    CdkDialogModule,
    DialogCloseDirective,
    DialogComponent,
    DialogHeaderIconTileDirective,
    DialogHeaderImageDirective,
    DialogTitleContainerDirective,
    IconDirective,
    DialogFooterDirective,
    SimpleDialogComponent,
  ],
  providers: [DialogService],
})
export class DialogModule {}
