# Tasks

"Score it" means scoring `train` and `dev` with form-corpus against the result before. Never score `test` here.

## 1. Rules

- [x] 1.1 Test then leave out the words of list rows in `signals.ts`; verify the scenarios of "Rows of a list" and score it
- [x] 1.2 Test then give a username in a card form the fill type none in `fill-type-table.ts`; verify the scenario of "Username in a card form" and score it
- [x] 1.3 Test then add customer service and support to the words of `none` in `vocabulary.ts`; verify the scenario of "Contacts of a company" and score it
- [x] 1.4 Test then add "org name" and "school district" to the words of `organization` in `vocabulary.ts`; verify the scenarios of "Organization a login is for" and score it
- [x] 1.5 Test then read a form's only password as the current one in `signals.ts`; verify the scenarios of "Only password of a form" and score it
- [x] 1.6 Test then leave the menu off a password input without any cue in `menu-offers.ts`; verify the scenarios of "Password input without any cue", check that a fill still reaches it, and score it
- [x] 1.7 Describe each rule in `design.md` of the module

## 2. Checks

- [x] 2.1 Verify that both flags off still give the same answers and fills
- [x] 2.2 Run ESLint and Prettier on the changed files, `pnpm run test:types` and the autofill tests
- [x] 2.3 In a browser, run the built content script on a card form with a nickname, a list of guests, a split code, a read-only field in a login and a plain login, with the menu flag on and off
- [x] 2.4 Check the same pages in the installed extension with an account, including the fill. Done by Cesar on 2026-12-31. A code field on a site without a saved login listed identities; that came from the menu's sign-up fallback, not from this change, and is fixed separately in `overlay.background.ts`
