export class TrustPolicyView {
  id!: string;
  name!: string;
  issuerUrl!: string;
  template!: string;
  /** Undefined when the stored policy does not match the template. */
  namespace?: string;
  serviceAccount?: string;
  creationDate!: Date;
  revisionDate!: Date;
}
