#ifndef USER_VERIFICATION_PANEL_H
#define USER_VERIFICATION_PANEL_H

#import <Foundation/Foundation.h>

NS_ASSUME_NONNULL_BEGIN

typedef NS_ENUM(NSInteger, UserVerificationOutcome) {
  UserVerificationOutcomeVerified,
  UserVerificationOutcomeCancelled,
};

/// `error` is set when verification could not run; `outcome` is then cancelled.
typedef void (^UserVerificationCompletion)(UserVerificationOutcome outcome, NSError *_Nullable error);

/// Verifies the user with Touch ID embedded in Bitwarden's own panel.
/// The password goes through the system sheet, which is also used when
/// Touch ID is not available. Apple Watch is not offered. It was flaky during testing.
///
/// Must be called on the main thread. Calls `completion` once, on the main thread.
///
/// `params` keys: `rpId`, `username`, `operation` ("assertion" | "registration" |
/// "overwrite") and `displayHint` (the reason shown by the system sheet).
void presentUserVerificationPanel(NSDictionary *params, UserVerificationCompletion completion);

/// Ends every open verification as cancelled. Must be called on the main thread.
void cancelUserVerificationPanels(void);

NS_ASSUME_NONNULL_END

#endif
