import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, input, signal } from "@angular/core";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  FormFieldModule,
  IconButtonModule,
  SectionHeaderComponent,
  TypographyModule,
} from "@bitwarden/components";

import { getCertificateData, parseCertificate } from "../../utils/certificate";
import { ReadOnlyCipherCardComponent } from "../read-only-cipher-card/read-only-cipher-card.component";

@Component({
  selector: "app-certificate-view",
  templateUrl: "certificate-view.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormFieldModule,
    IconButtonModule,
    JslibModule,
    ReadOnlyCipherCardComponent,
    SectionHeaderComponent,
    TypographyModule,
  ],
})
export class CertificateViewComponent {
  readonly cipher = input.required<CipherView>();

  protected readonly data = computed(() => getCertificateData(this.cipher()));
  protected readonly info = computed(() => parseCertificate(this.data().certificate));
  protected readonly revealPrivateKey = signal(false);
}
