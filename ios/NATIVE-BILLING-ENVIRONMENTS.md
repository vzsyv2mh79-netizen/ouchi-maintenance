# Native billing environment preparation

## Japan 1.0 — free features and optional tips (2026-12-21)

See [the launch checklist](Docs/FreeLaunch-ja.md). Subscriptions and attachment sales are out of scope. The release uses the production origin. For a tips-only build, a verified StoreKit app transaction selects the environment. Verification failure cannot switch the app to a different verifier.

| Signed environment | Endpoints | Server opt-in |
| --- | --- | --- |
| Sandbox (TestFlight or App Review) | GET and POST /api/billing/review-tips | `OUCHI_REVIEW_TIPS_ENABLED` |
| Production | /api/billing/entitlement and /api/billing/transactions | `OUCHI_TIP_SALES_ENABLED` for new offers |

Both switches default to off. Both require the production deployment and verified ledger configuration with current registration binding. The review endpoint accepts only signed Sandbox tips for the current registration. It returns a free plan and a review-specific acknowledgement. It never enables production offers. Never select the verifier from request data. Ledger records are scoped by environment, including when a transaction identifier exists in both. Local test results do not establish Apple Sandbox delivery.

For [App Store Server Notifications V2](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/enter-server-urls-for-app-store-server-notifications), configure distinct destinations after verification. The Sandbox destination is `/api/billing/review-tips/notifications` on the production origin. The production destination remains `/api/billing/notifications`. A missing Sandbox URL sends test traffic to the production destination where the production verifier will reject it. The review handler uses the review switch, verifies the signed TEST event or a signed Sandbox tip event and its inner transaction, and leaves subscription renewal data out. Acknowledgement of a persisted transaction is independent of any further operational response to a consumption request. Test Apple delivery and retries separately.

## Historical development notes (2026-10-11)

The following notes describe the earlier development configuration and subscription prototype.

BillingAPI and PurchaseManager default to Sandbox. Production must be explicitly selected in both adapters by a future approved release configuration; the current NativeStore still constructs defaults and only binds development billing through the existing debug gate. No environment setting, backend configuration, paid infrastructure or production UI has been enabled.

The native entitlement adapter requires the server response and saved-transaction acknowledgement to match its selected environment. Unconfigured free responses without an environment are accepted only by the disabled Sandbox default. Production requires explicit Production even for free rights. Unknown and Xcode environments cannot provide premium rights. Existing Sandbox screen naming remains as a source-compatible type alias while the real sales UI is prepared.

A paid period does not depend on availability of new sales: production rights remain valid until their verified expiry when salesEnabled is false. Server ownership, nonzero purchase binding, allowlisted subscription product, matching environment and expiry are still required. No local purchase flag grants rights. The StoreKit adapter requires verified AppTransaction/Transaction environment, product type and account binding before delivering the exact signed JWS, and does not finish before server persistence.

Validation: 23 freshly compiled Swift smoke tests, macOS normal/DEBUG typechecks, UI syntax and project/privacy plists passed. Billing tests use synthetic transport replies to prove cross-environment refusal, production acknowledgement scoping, paid-period retention with paused sales and expiry. They do not prove actual signed Apple purchase, restore, refund, renewal, notifications or App Store publication. iOS SDK CI must separately pass.

Release gates still required: actual Apple enrollment/app/products/prices, signed Sandbox lifecycle tests, native/Web same-account validation, production sales UI with actual available benefits/legal links, production backend and database rollout approval, premium availability/retention, archive/TestFlight and App Review. Do not enable production from this document alone.

Official API references checked 2026-10-11:
- https://developer.apple.com/documentation/storekit/apptransaction/environment
- https://developer.apple.com/documentation/storekit/appstore/environment
