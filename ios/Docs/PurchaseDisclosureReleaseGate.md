# Purchase disclosure release gate

The native sign-in and settings screens must provide access to the reviewed policies even if sales are paused. Configure all three destinations below and set the Boolean `OUCHI_PUBLIC_POLICIES_REVIEWED` only after checking the actual public text. A completed purchase disclosure review also qualifies for display. The public review flag cannot enable sales. Before either review, only the exact configured first-party support URL can be shown independently. Test the signed-out and signed-in paths with `test-large-text-interactions.py --test legal-links` and verify live destinations independently. The UI test uses an isolated copy and does not open the URLs.

For submission, this app offers signup. The built app must also expose the account deletion request and progress screens with a reviewed processing explanation. The submission check rejects missing flags or an absent, unresolved or oversized explanation. This cannot verify an operational backend or the accuracy of the stated deadline. Confirm the whole flow and the notice of completion separately. Distribution checks for intermediate builds do not require public release flags.

- https://developer.apple.com/app-store/review/guidelines/#privacy
- https://developer.apple.com/support/offering-account-deletion-in-your-app/

New purchases require the existing environment, account binding, fresh server rights and explicit product rollout gates. They additionally require `OUCHI_PURCHASE_DISCLOSURES_REVIEWED` to be a Boolean `true` and all three published destinations:

- `OUCHI_TERMS_URL` → https://ouchi-maintenance.vercel.app/terms
- `OUCHI_PRIVACY_URL` → https://ouchi-maintenance.vercel.app/privacy
- `OUCHI_SUPPORT_URL` → https://ouchi-maintenance.vercel.app/support

These are planned destinations. The native and submission checks require the matching page on this exact origin without a query, fragment or trailing slash. The listing uses the same privacy and support URLs. For any domain or path change, review the Web links and published content, native configuration and validators together. The support page can stand alone while the policy documents are still drafts.

The review flags default to false. The support URL is configured independently and the two policy URLs default to empty strings. Missing, relative, non-HTTPS, surrounding-whitespace and credential-bearing URLs are refused. Valid syntax is not evidence that a destination works or that its contents are sufficient. Do not set the review flag from a successful URL parse or a test result.

The purchase and contract screen displays the configured links. Until review is complete, it explains that new purchases are unavailable. Existing contract checks and restore remain independent of this new-purchase gate; users must still be able to recover their purchases when new sales are paused. No client setting grants a paid entitlement.

Before enabling the flag, review all three live public destinations in a logged-out browser, on iPhone, and in the submitted build. Record their URLs and the reviewed content version. Confirm the operator and actual support channel, actual feature delivery, capacity and retention, shared-household access, cancellation, purchase restoration, post-expiry reading/export, and actual processing by service providers. Complete App Store metadata separately with the same applicable policy links.

Apple's subscription guidance requires the purchase screen to explain the name, duration, services, full localized renewal price and restore/sign-in, with terms and privacy links in the app and metadata:
https://developer.apple.com/app-store/subscriptions/

The subscription purchase section is prepared separately. It requires the report and reminder environments to equal the purchase environment, the formal attachment switch to be enabled without the isolated lifecycle fixture, and `OUCHI_SUBSCRIPTION_OFFER_REVIEWED` to be Boolean true. Its additional inputs are `OUCHI_ATTACHMENT_MAXIMUM_BYTES`, `OUCHI_ATTACHMENT_MAXIMUM_FILES`, `OUCHI_ATTACHMENT_MAXIMUM_FILE_BYTES` and `OUCHI_ATTACHMENT_RETENTION_DESCRIPTION`. The shipping defaults are zero, empty and false. Positive capacity limits, a per-file limit no greater than total capacity, and a nonempty retention explanation are required. Do not populate these with draft numbers or mark them reviewed before actual service delivery and backend limits are verified. A configuration match is not that verification.

Before offering a subscription, the controller reads the authenticated attachment usage API and requires its total-byte, file-count and per-file limits to match the reviewed disclosure exactly. It repeats this read after fresh server entitlement verification immediately before invoking StoreKit purchase. A missing, failed or mismatching response prevents a new subscription; it does not grant paid access. Cached capacity is cleared when the account binding changes. A delayed response is discarded unless generation, binding revision, account and current token still match. Tips do not depend on attachment capacity. Reading and restoring existing purchases remain separate.

The current API contract fixes these limits at 104857600 bytes, 100 files and 5242880 bytes per file. The approved design uses 100 MiB, 100 files and 5 MiB per file. Verify the live configuration and retention text before making commercial promises. The native parser refuses different limits until the API and reviewed native policy are deliberately updated together. Mock transport tests prove control flow only; actual API/database authorization, provisioned storage, retention operations and real Sandbox service delivery still require end-to-end verification. This change neither applies a shared database migration nor enables an attachment service.

When configured, the section shows the three available benefits, the reviewed capacity/retention description, and StoreKit's full monthly or annual display price and one-month/one-year period. The annual amount is never replaced by an equivalent monthly price. It explains automatic renewal, provides Apple cancellation management, and uses the existing purchase handler with fresh account/server checks. Current rights suppress another subscription purchase. Confirmation is cleared on account or availability changes. Legal/support links and the restore operation are in the surrounding purchase/contract screen. The local hosted UI and actual Apple Sandbox flow of this new section still need verification.

This gate is a configuration prerequisite, not a legal-compliance certification. Actual StoreKit/Sandbox/service verification remains incomplete. Tips remain optional consumable one-time payments without feature rewards. No payment or backend deployment is enabled by adding these keys.

The strictly isolated macOS LocalStoreKit fixture deliberately bypasses shipping configuration through its existing test-only purchase override. It may test purchase persistence and UI with synthetic accounts while shipping sales are disabled. Its success is not evidence of configured production links, real Apple transactions or paid access. Test-only code must remain absent from normal Debug/Release builds.
