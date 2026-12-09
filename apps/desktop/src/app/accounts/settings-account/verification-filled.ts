import { Verification, verificationHasSecret } from "@bitwarden/common/auth/types/verification";

export function isVerificationFilled(verification: Verification | null | undefined): boolean {
  return (
    verification != null && verificationHasSecret(verification) && !!verification.secret?.length
  );
}
