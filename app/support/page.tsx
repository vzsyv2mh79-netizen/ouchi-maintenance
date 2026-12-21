import { visible } from '../_policies/visibility';
import type { Metadata } from 'next';
import Link from 'next/link';

// Confirmed public support details; independent of unpublished release drafts.
const information = {operator: '滝浪イチロー', contact: 'soccer16black@gmail.com'};

export const metadata: Metadata = {
  title: '使い方・問い合わせ | おうちメンテ',
  description: 'おうちメンテの使い方と問い合わせ先をご案内します。',
};
const section = { padding: '1.25rem 0', borderBottom: '1px solid var(--line)' };
const paragraph = { lineHeight: 1.9, overflowWrap: 'anywhere' as const };

export default function SupportPage() {
  return <main style={{ maxWidth: 760, margin: '0 auto', padding: '1.5rem 1.25rem 5rem', color: 'var(--ink)', fontSize: '1rem' }}>
    <p><Link href="/">おうちメンテに戻る</Link></p>
    <h1 style={{ fontSize: 'clamp(1.65rem, 5vw, 2.25rem)', lineHeight: 1.5 }}>使い方・問い合わせ</h1>
    <p style={paragraph}>家電のお手入れ予定や記録について、困ったときはこちらをご確認ください。</p>
    <section style={section} aria-labelledby="records">
      <h2 id="records">記録が見つからないとき</h2>
      <p style={paragraph}>ログインしているアカウントと、選択している住まいをご確認ください。複数のメールアドレスや住まいを利用している場合、別の記録を表示していることがあります。</p>
    </section>
    <section style={section} aria-labelledby="family">
      <h2 id="family">家族と使うとき</h2>
      <p style={paragraph}>家族はそれぞれ自分のアカウントでログインし、共有する住まいに参加します。招待情報は、参加してほしい相手にだけ渡してください。記録が共有されない場合は、家族と同じ住まいを選んでいるかご確認ください。</p>
    </section>
    <section style={section} aria-labelledby="export">
      <h2 id="export">記録を手元に残す</h2>
      <p style={paragraph}>設定から記録を書き出せます。保存したファイルは利用者自身で管理してください。ほかのアプリで読み込めるかどうかは、そのアプリの対応形式によって異なります。</p>
    </section>
    <section style={section} aria-labelledby="cloud-records">
      <h2 id="cloud-records">Web版でクラウド記録を削除するとき</h2>
      <p style={paragraph}>「設定」の「クラウド保存」から一括削除すると、自分が所有する住まいと記録は消え、他の人の住まいからは退出します。退出先の記録は残ります。削除は取り消せません。</p>
      <p style={paragraph}>所有する住まいに家族が参加中の場合は、住まいの削除も一括削除もできません。共通ログインや端末内の記録は一括削除の対象外です。退会や個人情報の削除については、<a href="#contact">問い合わせ先</a>にご相談ください。</p>
    </section>
    <section style={section} aria-labelledby="purchases">
      <h2 id="purchases">応援チップの購入を確認するとき</h2>
      <p style={paragraph}>iPhone版で「開発を応援する」が表示されている場合に選べる、任意の一回払いです。自動更新はなく、使える機能も変わりません。</p>
      <p style={paragraph}>保留中は承認をお待ちください。通信が途切れたときは再購入せず、購入時のアカウントで「設定」→「開発を応援する」→「未完了の取引を再確認」を選んでください。返金の申請は<a href="https://reportaproblem.apple.com/">Appleの「問題を報告」</a>で行えます。</p>
    </section>
    <section style={section} aria-labelledby="contact">
      <h2 id="contact">問い合わせ</h2>
      <dl style={paragraph}>
        <dt>運営者</dt><dd style={{ marginLeft: 0, marginBottom: '.75rem' }}>{information.operator}</dd>
        <dt>メールアドレス</dt><dd style={{ marginLeft: 0 }}>{information.contact}</dd>
      </dl>
      <p><a href={`mailto:${information.contact}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '.75rem 1rem', border: '1px solid var(--line)', borderRadius: 12 }}>メールアプリを開く</a></p>
      <p style={paragraph}>端末の種類、アプリのバージョン、困っている操作、表示されたエラーをお知らせください。パスワード・確認コード・カード番号は送らないでください。画像を添える場合は、不要な個人情報を隠してください。</p>
    </section>
    {visible && <p><Link href="/terms">利用規約</Link>　<Link href="/privacy">プライバシーポリシー</Link></p>}
  </main>;
}
