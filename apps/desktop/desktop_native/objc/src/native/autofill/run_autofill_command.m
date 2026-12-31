#import <Foundation/Foundation.h>
#import "commands/sync.h"
#import "commands/settings.h"
#import "commands/status.h"
#import "commands/user_verification.h"
#import "../interop.h"
#import "../utils.h"
#import "run_autofill_command.h"

void runAutofillCommand(void* context, NSDictionary *input) {
  NSString *command = input[@"command"];
  NSDictionary *params = input[@"params"];

  if ([command isEqual:@"status"]) {
    return status(context, params);
  } else if ([command isEqual:@"sync"]) {
    return runSync(context, params);
  }
  else if ([command isEqual:@"userVerification"]) {
    return userVerification(context, params);
  }
  else if ([command isEqual:@"cancelUserVerification"]) {
    return cancelUserVerification(context, params);
  }
  else if ([command isEqual:@"requestEnable"]) {
    return requestEnable(context, params);
  } else if ([command isEqual:@"openSettings"]) {
    return openSettings(context, params);
  }

  _return(context, _error([NSString stringWithFormat:@"Unknown command: %@", command]));
}

