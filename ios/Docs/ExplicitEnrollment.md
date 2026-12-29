# Free explicit enrollment release gate

The Settings entry and the shortcut on Home when no records are accessible both require OUCHI_EXPLICIT_ENROLLMENT_ENABLED. It is absent by default. It requires a configured household API and a signed-in user, but no household records or paid entitlement. Signed-in state survives household loading errors, so the entry does not depend on a successful old enrollment. No Info.plist activation or shared policy update is included.

The API uses the fixed production HTTPS enrollment path. Isolated Debug sessions use the local enrollment handler on port 3000, alongside the local Auth gateway on port 54321. Mixing isolation with the sandbox review server or a zero port prevents any enrollment request. Release refuses isolated enrollment. Regular review and distribution sessions use their preselected HTTPS origins. The original token payload is parsed only to compare receipt user/session scope. Actual Auth verification, fresh password authentication and grant checks remain on the server. Neither a client flag nor token payload can grant a purchase or enrollment.

Registration requires a separate consent toggle and password. A fresh request UUID is sent once; an uncertain response leaves the result unconfirmed and asks the user to read status before trying again. Successful POST is followed by exact GET readback under the unchanged account, token, generation and binding. Status reads bypass purchase/ledger initialization. Wrong account/session/epoch, unexpected fields, invalid Boolean, foreign response URL, MIME/cache/size mismatch and cancellation refuse confirmation.

The view clears password, consent and result on disappearance, backgrounding and account binding changes. It does not sign out or replace the original session. Temporary password authentication and scoped cleanup occur on the server. Record reload is an explicit action after confirmed enrollment. It does not restore deleted records or transfer another application's purchases.

Required before activation: actual native UI to verified Auth/PostgreSQL flow, incorrect-password recovery, acknowledgement-loss readback, cancellation/temporary-session cleanup, first-use/legacy-user migration, Dynamic Type/VoiceOver and real-device screen proof. Compiled synthetic transports and unsigned SDK builds alone do not prove these. Final account erasure, receipt retention and reconciliation of unfinished consumable tips remain separate checks. Japan 1.0 has no subscriptions. Shared policy stays disabled until these paths are complete.

## Actual native HTTP evidence

AccountEnrollmentHTTPIntegration.swift is compiled against current core and uses actual URLSession streaming over an isolated loopback server. account-enrollment-http.mjs invokes the actual accountEnrollmentResponse handler with synthetic Auth/DB adapters. Sixteen real HTTP requests verify absent status, a committed grant with lost acknowledgement followed by readback, incorrect password/proof/changed Auth refusal, redirects never reaching the sink, response identity/MIME/cache/declared and streamed size refusal, precancellation making no request, and midflight cancellation after a committed grant followed by readback of the same epoch. Two synthetic grants occur, with five scoped temporary-cleanup calls covering successful and failed authentication paths. No purchase or legacy lazy-enrollment RPC is used.

The HTTP suite above uses synthetic adapters. The separate simulator run on 2026-12-25 passed with GoTrue, PostgREST and PostgreSQL on a disposable database. The original session received a database refusal before consent. A single successful enrollment returned a simulated 503. After restart, status confirmation and the explicit reload recovered the existing product. The gateway recorded one sign-in, two enrollment reads, one submission, one lost reply and two successful household reads. Database assertions verified one surviving login, one consent, one app epoch and an unchanged family snapshot. No production enrollment changes were made. The shared deployment and a physical phone still require verification.

## Isolated iPhone registration rehearsal

Start the simulator preflight before creating any test login. Use the dedicated UI runner and a fresh empty output directory. It requires the local iOS 27 simulator runtime. The preflight transfers its own booted simulator to the test run, which removes that simulator on completion.

```sh
python3 ios/scripts/test-explicit-enrollment-interactions.py --prepare-only --output "$PREPARED"
OUCHI_ENROLLMENT_UI_PREPARED="$PREPARED" OUCHI_ENROLLMENT_UI_OUTPUT="$RESULTS" \
python3 scripts/test-scoped-shared-consent-native.py \
  --postgres-bin "$PG_BIN" --node "$NODE" --auth-runtime "$GOTRUE_DIR" \
  --test-file tests/explicit-enrollment-handler.native.mjs --enrollment-full-http \
  --postgrest-binary "$POSTGREST" --postgrest-library "$POSTGREST_LIB"
```

Use disposable PostgREST binaries and libraries under /private/tmp, a local GoTrue test runtime and a new output directory for RESULTS. Leave the app’s production switches untouched. Do not publish the raw XCTest logs or the prepared simulator files. The test host uses randomly generated fixture credentials. Never provide live account information. Both local ports must be free.

Check that the real database rejects the initial household RPC, one enrollment commits before a deliberately lost HTTP response, and a status read after restart confirms enrollment. Require one surviving login, one consent, one registration, two successful household reads and an unchanged family snapshot. The simulator result alone cannot verify the database assertions. Run the same database command without the two UI variables to exercise rejected proof and separate family sessions.
