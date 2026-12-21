# Native privacy manifest and collection inventory

The source manifest declares CA92.1 for app-container preferences and C617.1 for file metadata checks. See the required-reason review in AppPrivacyInventory.json for evidence. OuchiCore is a local package.

Seven data types are declared for app functionality, linked to the user, without tracking. Email address, display name, user ID and other user content cover authentication and households. Photos or videos, purchase history and device ID cover additional paths such as attachments, StoreKit, push and App Attest. A declaration alone does not mean the feature is available. Verify which paths ship, including restoration and account deletion, before answering App Store Connect. Review any differences between the submitted app, the website and intermediate builds.

AppPrivacyInventory.json records per-category evidence and outstanding checks. Review model lookup query logs, diagnostics, processors, support and retention against the deployed configuration. Do not infer that a search query sent in a URL is never retained. Confirm that any files shared with household members, remaining records after cancellation, and deletion timing are accurately described.

Local tests compare data types, purposes, linkage and tracking in the source manifest with the inventory. The artifact verifier checks required categories for selected features. It does not prove final signed-archive inclusion, production provider collection or Apple's acceptance. Before submission, generate the privacy report from the actual archive, inspect all bundled manifests/final dependencies, confirm active data paths and provider retention/tracking, then reconcile the manifest, App Store Connect answers and public privacy policy. Local storage, user-selected exports and Apple-handled card details must not be falsely described as operator collection without evidence.

Official references (checked 2026-10-12):
- https://developer.apple.com/app-store/app-privacy-details/
- https://developer.apple.com/help/app-store-connect/manage-app-information/manage-app-privacy/
- https://developer.apple.com/documentation/technotes/tn3184-adding-data-collection-details-to-your-privacy-manifest
- https://developer.apple.com/documentation/bundleresources/describing-data-use-in-privacy-manifests
- https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api
