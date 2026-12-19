#import <AppKit/AppKit.h>
#import <LocalAuthentication/LocalAuthentication.h>
#import <LocalAuthenticationEmbeddedUI/LocalAuthenticationEmbeddedUI.h>
#import <Security/Security.h>
#import "user_verification_panel.h"

static const CGFloat kPanelWidth = 380;
static const CGFloat kInset = 24;
static const CGFloat kContentWidth = kPanelWidth - 2 * kInset;
// Touch ID only: Apple Watch requests fail in the embedded view and repeat every second.
static const LAPolicy kBiometricPolicy = LAPolicyDeviceOwnerAuthenticationWithBiometrics;

/// The string at `key`, or "" for anything else (missing, NSNull, a number).
static NSString *stringParam(NSDictionary *params, NSString *key) {
  id value = params[key];
  return [value isKindOfClass:NSString.class] ? value : @"";
}

static NSTextField *makeLabel(NSString *text, NSFont *font, NSColor *color) {
  NSTextField *label = [NSTextField labelWithString:text];
  label.font = font;
  label.textColor = color;
  label.translatesAutoresizingMaskIntoConstraints = NO;
  return label;
}

static NSImageView *makeImageView(NSImage *image, CGFloat size) {
  NSImageView *view = [NSImageView imageViewWithImage:image];
  view.imageScaling = NSImageScaleProportionallyUpOrDown;
  view.translatesAutoresizingMaskIntoConstraints = NO;
  [view.widthAnchor constraintEqualToConstant:size].active = YES;
  [view.heightAnchor constraintEqualToConstant:size].active = YES;
  return view;
}

static NSImageView *makeSymbolView(NSString *name, NSString *description, CGFloat pointSize, NSFontWeight weight, NSColor *tint) {
  NSImageSymbolConfiguration *config = [NSImageSymbolConfiguration configurationWithPointSize:pointSize weight:weight];
  NSImage *symbol = [[NSImage imageWithSystemSymbolName:name accessibilityDescription:description] imageWithSymbolConfiguration:config];
  NSImageView *view = makeImageView(symbol, 32);
  view.imageScaling = NSImageScaleNone;
  view.contentTintColor = tint;
  return view;
}

static void pinToEdges(NSView *view, NSView *container) {
  view.translatesAutoresizingMaskIntoConstraints = NO;
  [container addSubview:view];
  [NSLayoutConstraint activateConstraints:@[
    [view.leadingAnchor constraintEqualToAnchor:container.leadingAnchor],
    [view.trailingAnchor constraintEqualToAnchor:container.trailingAnchor],
    [view.topAnchor constraintEqualToAnchor:container.topAnchor],
    [view.bottomAnchor constraintEqualToAnchor:container.bottomAnchor],
  ]];
}

static NSScreen *screenWithMouse(void) {
  NSPoint mouse = [NSEvent mouseLocation];
  for (NSScreen *screen in [NSScreen screens]) {
    if (NSMouseInRect(mouse, screen.frame, NO)) {
      return screen;
    }
  }
  return [NSScreen mainScreen];
}

@interface BWUserVerificationController : NSObject <NSWindowDelegate>
@property (nonatomic, copy) NSDictionary *params;
@property (nonatomic, copy) UserVerificationCompletion completion;
@property (nonatomic, strong) NSPanel *panel;
@property (nonatomic, strong) LAContext *context;
@property (nonatomic) BOOL biometricsPaused;
@property (nonatomic, strong) LAAuthenticationView *authView;
@property (nonatomic, strong) NSImageView *methodGlyph;
@property (nonatomic, strong) NSTextField *methodLabel;
@property (nonatomic, strong) id unlockObserver;
@property (nonatomic) BOOL finished;
@end

/// Keeps each controller alive until it has called its completion.
static NSMutableSet<BWUserVerificationController *> *activeControllers;

@implementation BWUserVerificationController

- (instancetype)initWithParams:(NSDictionary *)params completion:(UserVerificationCompletion)completion {
  if ((self = [super init])) {
    _params = [params copy];
    _completion = [completion copy];
    _context = [[LAContext alloc] init];
  }
  return self;
}

- (void)present {
  BOOL touchId = [self.context canEvaluatePolicy:kBiometricPolicy error:nil];
#ifdef BW_PREVIEW_TOUCH_ID
  touchId = YES;
#endif
  if (!touchId) {
    // Nothing to embed, so go straight to the system prompt for the password.
    return [self evaluateWithSystemPrompt];
  }

  self.panel = [self buildPanel];
  NSRect visible = screenWithMouse().visibleFrame;
  NSSize size = self.panel.frame.size;
  [self.panel setFrameOrigin:NSMakePoint(NSMidX(visible) - size.width / 2,
                                         NSMinY(visible) + visible.size.height * 0.62 - size.height / 2)];
  [self.panel makeKeyAndOrderFront:nil];
  [self evaluateBiometrics];

  // A screen lock cancels Touch ID while the panel stays key, so resume on unlock.
  __weak typeof(self) weakSelf = self;
  self.unlockObserver = [NSDistributedNotificationCenter.defaultCenter addObserverForName:@"com.apple.screenIsUnlocked"
                                                                                  object:nil
                                                                                   queue:NSOperationQueue.mainQueue
                                                                              usingBlock:^(__unused NSNotification *note) {
    [weakSelf resumeBiometricsIfPaused];
  }];

  // Some Macs draw the glyph in LAAuthenticationView, some draw nothing.
  // Show ours only when that view stays empty, so the glyph never doubles.
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.4 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
    LAAuthenticationView *view = weakSelf.authView;
    weakSelf.methodGlyph.hidden = view.subviews.count > 0 || view.layer.sublayers.count > 0 || view.layer.contents != nil;
  });
}

/// Reply handler: success finishes as verified; `onFailure` runs on the main thread.
- (void (^)(BOOL, NSError *))replyWithFailure:(void (^)(NSError *error))onFailure {
  return ^(BOOL success, NSError *_Nullable error) {
    dispatch_async(dispatch_get_main_queue(), ^{
      if (success) {
        return [self finishWithOutcome:UserVerificationOutcomeVerified error:nil];
      }
      onFailure(error);
    });
  };
}

- (void)evaluateBiometrics {
  self.biometricsPaused = NO;
  [self.context evaluatePolicy:kBiometricPolicy
               localizedReason:stringParam(self.params, @"displayHint")
                         reply:[self replyWithFailure:^(NSError *error) {
    switch (error.code) {
      case LAErrorAppCancel:
        // We invalidated the context ourselves.
        break;
      case LAErrorSystemCancel:
        // Another app took Touch ID, or the screen locked. Resume later.
        self.biometricsPaused = YES;
        break;
      default:
        self.methodLabel.stringValue = @"That didn't work. Use your password.";
        self.methodLabel.textColor = NSColor.systemRedColor;
        self.methodGlyph.contentTintColor = NSColor.tertiaryLabelColor;
        break;
    }
  }]];
}

- (void)resumeBiometricsIfPaused {
  if (self.biometricsPaused && !self.finished) {
    [self evaluateBiometrics];
  }
}

/// Password only, typed into the system sheet, so it never reaches this process.
- (void)evaluateWithSystemPrompt {
  self.context = [[LAContext alloc] init];
  SecAccessControlRef access = SecAccessControlCreateWithFlags(NULL, kSecAttrAccessibleWhenUnlocked, kSecAccessControlDevicePasscode, NULL);
  if (access == NULL) {
    NSError *error = [NSError errorWithDomain:LAErrorDomain code:LAErrorPasscodeNotSet userInfo:nil];
    return [self finishWithOutcome:UserVerificationOutcomeCancelled error:error];
  }
  [self.context evaluateAccessControl:access
                            operation:LAAccessControlOperationUseItem
                      localizedReason:stringParam(self.params, @"displayHint")
                                reply:[self replyWithFailure:^(NSError *error) {
    NSInteger code = error.code;
    BOOL dismissed = code == LAErrorUserCancel || code == LAErrorSystemCancel || code == LAErrorAppCancel;
    [self finishWithOutcome:UserVerificationOutcomeCancelled error:dismissed ? nil : error];
  }]];
  CFRelease(access);
}

- (void)usePassword:(id)sender {
  [self.context invalidate];
  [self.panel orderOut:nil];
  [self evaluateWithSystemPrompt];
}

- (void)cancel:(id)sender {
  [self finishWithOutcome:UserVerificationOutcomeCancelled error:nil];
}

- (void)finishWithOutcome:(UserVerificationOutcome)outcome error:(NSError *)error {
  if (self.finished) {
    return;
  }
  self.finished = YES;
  if (self.unlockObserver != nil) {
    [NSDistributedNotificationCenter.defaultCenter removeObserver:self.unlockObserver];
  }
  [self.context invalidate];
  [self.panel orderOut:nil];
  self.completion(outcome, error);
  [activeControllers removeObject:self];
}

- (void)windowDidBecomeKey:(NSNotification *)notification {
  [self resumeBiometricsIfPaused];
}

- (NSTextField *)requestLine {
  // The website asks for the check, so name it rather than the browser that relays it.
  NSString *rpId = stringParam(self.params, @"rpId");
  NSMutableParagraphStyle *style = [[NSMutableParagraphStyle alloc] init];
  style.alignment = NSTextAlignmentCenter;
  NSMutableAttributedString *text = [[NSMutableAttributedString alloc]
    initWithString:[rpId stringByAppendingString:@" is requesting this check for MFA."]
        attributes:@{NSFontAttributeName: [NSFont systemFontOfSize:14], NSForegroundColorAttributeName: NSColor.labelColor,
                     NSParagraphStyleAttributeName: style}];
  [text addAttribute:NSFontAttributeName value:[NSFont boldSystemFontOfSize:14] range:NSMakeRange(0, rpId.length)];

  NSTextField *label = [NSTextField wrappingLabelWithString:@""];
  label.attributedStringValue = text;
  label.preferredMaxLayoutWidth = kContentWidth;
  label.translatesAutoresizingMaskIntoConstraints = NO;
  return label;
}

- (NSView *)credentialCard {
  NSString *operation = stringParam(self.params, @"operation");
  NSString *action = [operation isEqual:@"registration"] ? @"Save new passkey"
    : [operation isEqual:@"overwrite"] ? @"Replace passkey"
    : @"Sign in with passkey";

  NSBox *card = [[NSBox alloc] init];
  card.boxType = NSBoxCustom;
  card.titlePosition = NSNoTitle;
  card.contentViewMargins = NSZeroSize;
  card.cornerRadius = 10;
  card.fillColor = NSColor.controlBackgroundColor;
  card.borderColor = NSColor.separatorColor;
  card.translatesAutoresizingMaskIntoConstraints = NO;

  NSImageView *icon = makeSymbolView(@"person.badge.key.fill", nil, 20, NSFontWeightSemibold, NSColor.systemBlueColor);

  NSTextField *username = makeLabel(stringParam(self.params, @"username"), [NSFont boldSystemFontOfSize:14], NSColor.labelColor);
  username.lineBreakMode = NSLineBreakByTruncatingMiddle;
  NSStackView *text = [NSStackView stackViewWithViews:@[
    username, makeLabel(action, [NSFont systemFontOfSize:12], NSColor.secondaryLabelColor),
  ]];
  text.orientation = NSUserInterfaceLayoutOrientationVertical;
  text.alignment = NSLayoutAttributeLeading;
  text.spacing = 2;
  text.translatesAutoresizingMaskIntoConstraints = NO;

  [card.contentView addSubview:icon];
  [card.contentView addSubview:text];
  [NSLayoutConstraint activateConstraints:@[
    [card.heightAnchor constraintEqualToConstant:58],
    [icon.leadingAnchor constraintEqualToAnchor:card.leadingAnchor constant:14],
    [icon.centerYAnchor constraintEqualToAnchor:card.centerYAnchor],
    [text.leadingAnchor constraintEqualToAnchor:icon.trailingAnchor constant:10],
    [text.trailingAnchor constraintLessThanOrEqualToAnchor:card.trailingAnchor constant:-14],
    [text.centerYAnchor constraintEqualToAnchor:card.centerYAnchor],
  ]];
  return card;
}

- (NSView *)methodRow {
  // Our glyph and Apple's view are siblings, so hiding ours leaves Apple's in place.
  // Apple's view must stay in the window: it is what keeps the system sheet away.
  self.methodGlyph = makeSymbolView(@"touchid", @"Touch ID", 26, NSFontWeightRegular, NSColor.systemPinkColor);
  self.methodGlyph.hidden = YES;
  NSView *slot = [[NSView alloc] initWithFrame:NSZeroRect];
  self.authView = [[LAAuthenticationView alloc] initWithContext:self.context controlSize:NSControlSizeRegular];
  pinToEdges(self.methodGlyph, slot);
  pinToEdges(self.authView, slot);

  self.methodLabel = makeLabel(@"Use Touch ID to continue", [NSFont systemFontOfSize:14], NSColor.labelColor);
  NSStackView *row = [NSStackView stackViewWithViews:@[slot, self.methodLabel]];
  row.orientation = NSUserInterfaceLayoutOrientationHorizontal;
  row.spacing = 10;
  row.translatesAutoresizingMaskIntoConstraints = NO;
  return row;
}

- (NSView *)buttonRow {
  NSButton *password = [NSButton buttonWithTitle:@"Use Password…" target:self action:@selector(usePassword:)];
  NSButton *cancel = [NSButton buttonWithTitle:@"Cancel" target:self action:@selector(cancel:)];
  cancel.keyEquivalent = @"\033";
  password.controlSize = NSControlSizeLarge;
  cancel.controlSize = NSControlSizeLarge;
  [cancel.widthAnchor constraintGreaterThanOrEqualToConstant:84].active = YES;

  NSStackView *row = [[NSStackView alloc] init];
  row.translatesAutoresizingMaskIntoConstraints = NO;
  row.orientation = NSUserInterfaceLayoutOrientationHorizontal;
  [row addView:password inGravity:NSStackViewGravityLeading];
  [row addView:cancel inGravity:NSStackViewGravityTrailing];
  return row;
}

- (NSPanel *)buildPanel {
  // Non-activating, so the browser stays the active app.
  NSPanel *panel = [[NSPanel alloc]
    initWithContentRect:NSMakeRect(0, 0, kPanelWidth, 400)
              styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskFullSizeContentView | NSWindowStyleMaskNonactivatingPanel
                backing:NSBackingStoreBuffered
                  defer:NO];
  panel.title = @"Bitwarden";
  panel.titlebarAppearsTransparent = YES;
  panel.titleVisibility = NSWindowTitleHidden;
  [panel standardWindowButton:NSWindowCloseButton].hidden = YES;
  [panel standardWindowButton:NSWindowMiniaturizeButton].hidden = YES;
  [panel standardWindowButton:NSWindowZoomButton].hidden = YES;
  panel.movableByWindowBackground = YES;
  panel.level = NSModalPanelWindowLevel;
  panel.collectionBehavior = NSWindowCollectionBehaviorCanJoinAllSpaces | NSWindowCollectionBehaviorFullScreenAuxiliary;
  panel.hidesOnDeactivate = NO;
  // Otherwise showing the panel unhides every Bitwarden window after Cmd+H.
  panel.canHide = NO;
  panel.releasedWhenClosed = NO;
  panel.delegate = self;

  NSImageView *appIcon = makeImageView(NSApp.applicationIconImage, 64);
  NSTextField *title = makeLabel(@"Verify it's you", [NSFont boldSystemFontOfSize:20], NSColor.labelColor);
  NSTextField *request = [self requestLine];
  NSView *card = [self credentialCard];
  NSView *method = [self methodRow];
  NSView *buttons = [self buttonRow];

  NSStackView *stack = [NSStackView stackViewWithViews:@[appIcon, title, request, card, method, buttons]];
  stack.orientation = NSUserInterfaceLayoutOrientationVertical;
  stack.alignment = NSLayoutAttributeCenterX;
  stack.edgeInsets = NSEdgeInsetsMake(28, kInset, 20, kInset);
  [stack setCustomSpacing:12 afterView:appIcon];
  [stack setCustomSpacing:6 afterView:title];
  [stack setCustomSpacing:18 afterView:request];
  [stack setCustomSpacing:18 afterView:card];
  [stack setCustomSpacing:22 afterView:method];
  for (NSView *view in @[card, buttons]) {
    [view.widthAnchor constraintEqualToConstant:kContentWidth].active = YES;
  }

  pinToEdges(stack, panel.contentView);
  [panel setContentSize:NSMakeSize(kPanelWidth, stack.fittingSize.height)];
  return panel;
}

@end

void presentUserVerificationPanel(NSDictionary *params, UserVerificationCompletion completion) {
  if (activeControllers == nil) {
    activeControllers = [NSMutableSet set];
  }
  BWUserVerificationController *controller = [[BWUserVerificationController alloc] initWithParams:params completion:completion];
  [activeControllers addObject:controller];
  @try {
    [controller present];
  } @catch (NSException *exception) {
    // runCommand's @try doesn't reach this main-queue work, so report instead of crashing.
    NSError *error = [NSError errorWithDomain:@"com.bitwarden.desktop.userVerification" code:1
                                     userInfo:@{NSLocalizedDescriptionKey: exception.reason ?: exception.name}];
    [controller finishWithOutcome:UserVerificationOutcomeCancelled error:error];
  }
}

void cancelUserVerificationPanels(void) {
  for (BWUserVerificationController *controller in [activeControllers copy]) {
    [controller finishWithOutcome:UserVerificationOutcomeCancelled error:nil];
  }
}
