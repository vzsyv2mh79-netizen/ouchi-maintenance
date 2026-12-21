import Link from 'next/link';
export default function Plans(){
  return <main className="page narrow">
    <h1>ご利用料金と開発の応援</h1>
    <section className="settings-group">
      <h2>無料で使えること</h2>
      <p>家電とお手入れの登録、完了履歴、次回予定、家族共有、通知、品番照合、カレンダーや記録の書き出しを無料で使えます。</p>
    </section>
    <section className="settings-group">
      <h2>開発を応援する</h2>
      <p>応援チップは任意の一回払いです。自動更新はありません。応援の有無や金額で使える機能は変わりません。</p>
      <p>iPhone版の設定に「開発を応援する」が表示されている場合に、Appleの購入画面で金額を確認できます。Web版では購入できません。</p>
    </section>
    <p><Link href="/">アプリに戻る</Link></p>
  </main>;
}
