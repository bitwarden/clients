import { DatePipe } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  OnInit,
  signal,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule, Validators } from "@angular/forms";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  CardComponent,
  FormFieldModule,
  IconButtonModule,
  SectionHeaderComponent,
  TypographyModule,
} from "@bitwarden/components";

import {
  getCertificateData,
  parseCertificate,
  setCertificateData,
} from "../../../utils/certificate";
import { CipherFormContainer } from "../../cipher-form-container";

@Component({
  selector: "vault-certificate-section",
  templateUrl: "./certificate-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CardComponent,
    DatePipe,
    FormFieldModule,
    IconButtonModule,
    JslibModule,
    ReactiveFormsModule,
    SectionHeaderComponent,
    TypographyModule,
  ],
})
export class CertificateSectionComponent implements OnInit {
  private readonly cipherFormContainer = inject(CipherFormContainer);
  private readonly formBuilder = inject(FormBuilder);

  readonly originalCipherView = input<CipherView | null>(null);
  readonly disabled = input(false);

  readonly certificateForm = this.formBuilder.nonNullable.group({
    certificate: ["", Validators.required],
    privateKey: [""],
    chain: [""],
  });

  private readonly certificate = toSignal(this.certificateForm.controls.certificate.valueChanges, {
    initialValue: "",
  });

  readonly info = computed(() => parseCertificate(this.certificate()));
  protected readonly revealPrivateKey = signal(true);
  protected readonly viewPrivateKey = signal(true);

  constructor() {
    this.cipherFormContainer.registerChildForm("certificateDetails", this.certificateForm);
    this.certificateForm.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
      const value = this.certificateForm.getRawValue();
      this.cipherFormContainer.patchCipher((cipher) => setCertificateData(cipher, value));
    });
  }

  ngOnInit() {
    const cipher = this.cipherFormContainer.getInitialCipherView() ?? this.originalCipherView();
    if (cipher != null) {
      const data = getCertificateData(cipher);
      this.certificateForm.setValue(data);
      this.revealPrivateKey.set(!data.privateKey);
      if (this.cipherFormContainer.originalCipherView?.viewPassword === false) {
        this.viewPrivateKey.set(false);
        this.certificateForm.controls.privateKey.disable();
      }
    } else {
      this.certificateForm.updateValueAndValidity();
    }
    if (this.disabled()) {
      this.certificateForm.disable();
    }
  }
}
