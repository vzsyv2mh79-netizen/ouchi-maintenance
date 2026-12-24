# 初回無料版と任意の応援チップの確認手順

日本向け1.0では全機能を無料で提供する。iPhoneの「設定」→「開発を応援する」に任意の一回払いだけを置く。定期購入や写真保管の提供は見送る。応援の有無・金額で機能を変えず、通常操作では購入を求めない。Webでは購入できない。

## チップの確認

- Appleの消費型3商品だけを対象にする（ouchi.tip.small、ouchi.tip.medium、ouchi.tip.large）。希望額は順に100円、300円、1,000円。アプリではStoreKitから取得した金額を確認画面にも表示する。購入保留時は承認を待ち、通信断時は未完了取引を再確認する。処理済みチップを利用権として復元しない。
- 初期設定では販売停止。公開規約と問い合わせ先、購入データの保持・退会時の処理、本人と取引の紐付け、署名検証、重複処理と返金を確認する。アプリの有効化と別に、認証後の本番台帳でのみ OUCHI_TIP_SALES_ENABLED が true のときにチップを許可する。一般販売用の salesEnabled は false を保つ。サーバーからの許可がない場合に購入画面へ進まないことを確認する。
- Macでは ios/Testing/create-local-storekit-project.py で生成するローカル専用の署名付きホストでテストする。Apple Sandboxと実機での検証は別途必要。特に審査版とTestFlightでのSandbox取引の検証経路は本番台帳と分け、環境不一致の取引を本番に保存しない。提出前に有料アプリ契約、価格・日本での配信設定、商品ごとの審査画像と説明を確認し、[初回の3商品をアプリと同時に提出する](https://developer.apple.com/help/app-store-connect/manage-submissions-to-app-review/submit-an-in-app-purchase/)。

### TestFlight・App Review と一般販売の切り分け

- [Appleの審査手順](https://developer.apple.com/help/app-review/before-submitting-for-review/configure-in-app-purchases/) と [TestFlightのテスト環境](https://developer.apple.com/documentation/storekit/testing-at-all-stages-of-development-with-xcode-and-the-sandbox) に従い、提出用アプリの接続先は本番のままにする。チップのみの設定で [AppTransaction.shared](https://developer.apple.com/documentation/storekit/apptransaction/shared) の検証が成功し、対象アプリと環境が一致した場合だけ購入へ進む。確認に失敗しても通常の家電操作を続けられることを確認する。
- 両方とも初期値は無効。審査用はサーバーの `OUCHI_REVIEW_TIPS_ENABLED` のみを明示的に許可し、`OUCHI_TIP_SALES_ENABLED` は無効にしたまま検証できる。前者では、AppleのSandbox署名・消費型3商品・現在の利用登録を `/api/billing/review-tips` で確認する。一般販売のAPIからこの経路への自動再試行はしない。台帳は同一DB内で環境と取引IDを組み合わせて区別する。どちらも有料機能を付与しない。
- 審査用の画面にはテスト環境と表示されること、保留中に再購入を促さないこと、保存応答が途切れても同じアカウントで再照会できることを確認する。実際のSandbox購入、返金、サーバー通知の到達と台帳反映は別途検証する。停止時は新規販売と未完了取引の照合を区別する。審査用スイッチを切ると照会と保存の両方が止まるため、未処理のテスト取引を先に確認する。

- [Appleの通知先設定](https://developer.apple.com/help/app-store-connect/configure-in-app-purchase-settings/enter-server-urls-for-app-store-server-notifications) はバージョン2を使用する。Sandbox用は本番ドメインの `/api/billing/review-tips/notifications`、一般販売用は `/api/billing/notifications`。Sandbox欄を空にするとテスト通知も一般販売用に届く。設定後、署名付きTEST、チップの返金、再送、退会済みの通知を確認する。端末からの照会と通知の順序が逆でも二重に計上しないことを確かめる。

## 変更を確認する

1. Nodeで `node --test tests/free-*.test.mjs ios/Tests/store-artifact.test.mjs` を実行する。隔離した合成ユーザーで本人以外の取り消し拒否、同日重複、後続の編集、期限切れ、退出・管理引き継ぎ、親項目の削除を確認する。既存の履歴やバックアップから完了者を推測しない。
2. Macで `python3 scripts/test-free-care.py --postgres-bin /path/to/postgres/bin` を実行する。空の一時クラスタを作り、TCP接続を無効にした状態で、同時完了、編集中の取り消し、取り消しの二重送信を試す。続けて変更直前の読み込み・完了関数を復元し、取り消しと非公開の書き込み関数を閉じる。旧版での再送後も予定・履歴が変わらず、直接削除の保護が続くことを確認する。既存DBには接続しない。
3. `swift test --package-path ios` とローカル通知のテストを実行する。通知を延期し、アプリ再起動後も維持すること、再読み込みで期限や完了が変わると解除されること、解除・アカウント変更で混在しないことを確認する。
4. 実機でカメラの許可、拒否、手入力、候補の訂正と明示検索を確認する。家族の2端末で完了後に再読み込みし、登録済みの予定と通知を照合する。通信できない場合に他端末の完了を即時反映することはできない。
5. 最終の署名済みアプリに `python3 ios/scripts/verify-store-artifact.py --stage submission --tips-only --team TEAM_ID --app /path/to/OuchiMaintenance.app` を実行する。無料版の設定と署名、登録・退会、ポリシー、データ申告の各検査がすべて必要。サンプル版の画像は提出に使わない。

## データベースの変更は未適用

`supabase/candidates/free-family-care.sql` は使い捨て環境の検証用。移行一覧には含めない。共有本番にそのまま流さない。担当者の識別子は非公開表、画面には現在の表示名か役割と時刻だけを返す。履歴の関連付けは家族の退出・管理移譲で解除し、製品や予定の削除に追随する。

- 共有環境へ反映する前に、退会の調査対象・保管先一覧、古いクライアントの更新、バックアップからの復元と削除、実際の家族引き継ぎ処理を隔離環境で検証する。過去のバージョンの直接更新には新しい保存条件が付かない。切替時は旧クライアントからの書き戻しを防止すること。
- 切り戻しでは公開関数を適用直前の定義に戻して新しい記録と表示を停止する。取り消し入口と専用権限を閉じる。履歴、製品、予定や非公開表を一括削除しない。整合性、権限、復旧可能性を事前検証する。
- 無料登録と退会の受付、処理期間の説明、通信切断後の再照会、本人情報の整理、残る家族の利用継続を確認する。手続きに実利用者・審査アカウントを使わない。日付と内容を確定した利用規約・プライバシーポリシーを公開し、未ログイン時にも読めることを確認する。

復元前後の確認事項と検証範囲は[家族の完了者情報と退会後の復旧](../../docs/CARE-RESTORE-JA.md)を参照。退会前のデータベース全体を戻す場合は、外部に残した退会記録との照合が必要。
