#import <Foundation/Foundation.h>
#import "../../interop.h"
#import "../user_verification_panel.h"
#import "user_verification.h"

void userVerification(void* context, NSDictionary *params) {
  NSString *displayHint = params[@"displayHint"];
  if (displayHint == nil) {
    return _return(context, _error(@"No display hint was provided for the user verification prompt"));
  }

  dispatch_async(dispatch_get_main_queue(), ^{
    presentUserVerificationPanel(params, ^(UserVerificationOutcome outcome, NSError *error) {
      if (error != nil) {
        return _return(context, _error_er(error));
      }
      // Dismissing the prompt is an answer, not a failure, so it is reported as
      // an outcome the caller can act on rather than an error.
      NSString *value = outcome == UserVerificationOutcomeVerified ? @"verified" : @"cancelled";
      _return(context, _success(@{@"outcome": value}));
    });
  });
}

void cancelUserVerification(void* context, __attribute__((unused)) NSDictionary *params) {
  dispatch_async(dispatch_get_main_queue(), ^{
    cancelUserVerificationPanels();
    _return(context, _success(@{}));
  });
}
