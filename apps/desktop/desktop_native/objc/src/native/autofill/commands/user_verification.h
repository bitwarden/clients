#ifndef USER_VERIFICATION_H
#define USER_VERIFICATION_H

#import <Foundation/Foundation.h>

void userVerification(void *context, NSDictionary *params);
void cancelUserVerification(void *context, NSDictionary *params);

#endif