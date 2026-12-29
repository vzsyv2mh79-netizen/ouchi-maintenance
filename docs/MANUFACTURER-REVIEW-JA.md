# 日本版 1.0　メーカー情報の利用確認

2026年12月24日時点の提出前メモ。以下は公開条件の一次調査で、各社からの許諾書ではない。アプリは無料で、iOS版に任意の一回払いのチップを予定。非営利の個人利用に限った許可を運営者の利用に流用しない。

## 審査前の判断

[Apple 審査ガイドライン 5.2.2](https://developer.apple.com/app-store/review/guidelines/#intellectual-property) と [App Store Connect のコンテンツ配信権](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/) を参照。外部サービスの利用条件と、必要な場合に示せる許可の記録を確認してから申告する。リンクの可否と、説明書を取得・解析し候補を表示する可否は分けて確認する。利用者がチェックを入れても、運営者の許諾を得たことにはならない。

- 固定データは10社336品番、お手入れ候補1,656件。東芝とTOSHIBAは合算。製品、説明書、根拠ページ、発売情報には別ドメインも含む。リンク先が更新されていないか、表示の際に対象品番、条件、出典を確認する。
- 登録済みの品番に一致しない場合は `app/api/product-lookup/route.ts` が機種に応じて SHARP の一覧、Panasonic の製品別ページ、ダイキンの検索結果を照会する。ダイキンは固定の10社に含まれない。SHARP 一覧の取得には再検証間隔の指定がある。
- PDFからの追加候補は SHARP・Panasonic の一部の空気清浄機向け。品番と公式PDFのURLをサーバーに送って解析する。PDFの本文や図をアプリが配布する許諾とは別に、サーバーによる取得と解析、条件・周期の要約表示と保存が可能かを確認する。
- 下記の確認が解消しない場合は、未確認の参照先に限って新たな提案、リンク表示、サーバー照会を止める提出構成を検討する。既存記録は保持し、手入力、閲覧、完了、書き出しを維持する。現時点でこの制限は本番に適用していない。

## 事前連絡や承諾の記載がある3社

| 参照先 | 品番数 | 確認する内容 |
| --- | ---: | --- |
| [アイリスオーヤマ](https://www.irisohyama.co.jp/attention/) | 107 | 連絡先へ利用形態を説明する。原則トップページ指定のため、製品・説明書への直接リンクは例外の可否を確認する。無回答を許可と扱わない。 |
| [象印](https://www.zojirushi.co.jp/terms/) | 16 | 問い合わせ窓口へ事前に申し込み、承諾範囲を記録する。 |
| [iRobot](https://www.irobot-jp.com/link/) | 25 | 対象箇所・URL、アプリ名・概要・URL、目的を明記して事前連絡する。ストアと別ドメインの説明書の窓口も確認する。 |

## 取得・表示の範囲を別途確認する参照先

| 参照先 | 確認する内容 |
| --- | --- |
| [SHARP の例](https://cs.sharp.co.jp/select/download?productId=KI-RX75)・[Panasonic の例](https://panasonic.jp/airrich/products/F-VXF45/support.html) | 品番ごとの説明書利用条件、索引やページの自動取得、サーバー解析、根拠ページへの直接リンク、構造化した候補の表示・保存。条件ページと資料の対応も実機で確認する。 |
| [ダイキン DT-NET](https://www.free.dtnet.daikin.co.jp/DT-NET/torisetu/search?tAuth=free)・[サイトポリシー](https://www.daikin.co.jp/policy) | 自動照会と検索結果への直接リンク。検索結果から周期を提案する実装はない。 |
| [日立](https://kadenfan.hitachi.co.jp/support/download/caution.html)・[AQUA](https://aqua-has.com/sitepolicy/) | 説明書を個人が読む場合と、運営者のデータ作成や表示に利用する場合を区別する。 |
| [三菱電機](https://www.mitsubishielectric.co.jp/ja/terms/)・[シロカ](https://www.siroca.co.jp/terms/)・[東芝ライフスタイル](https://www.toshiba-lifestyle.com/jp/terms/) | リンク条件、リンク先の明示、提携との誤認防止、説明書やFAQの個別規約を確認する。第三者の配信サイトについても別に確認する。 |

## 記録と再確認

各社ごとに対象URL・用途・媒体・地域・確認日・根拠URLまたは回答・期限・変更時の手続き・未解決事項を非公開で管理する。窓口の個人情報や返信本文はGitHubに置かない。審査用の説明は実際の提出ビルドで使用する範囲に合わせる。

1. 固定品番、未登録品番、別の色記号、誤ったPDF、別文書の根拠ページを試す。
2. 利用条件と送信先を確認でき、同意前にPDF解析を開始できないことを確認する。
3. 品番やURLの変更、同意撤回、通信中の編集で古い候補が登録されないことを確認する。
4. 候補を使わずに登録でき、保存した記録と書き出しが維持されることを確認する。
