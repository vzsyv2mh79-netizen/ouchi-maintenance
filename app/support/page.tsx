import { visible } from '../_policies/visibility';
import styles from '../_policies/policy.module.css';
import type { Metadata } from 'next';
import Link from 'next/link';

// Confirmed public support details; independent of unpublished release drafts.
const information = {operator: '滝浪イチロー', contact: 'soccer16black@gmail.com'};

export const metadata: Metadata = {
  title: '使い方・問い合わせ | おうちメンテ',
  description: 'おうちメンテの使い方と問い合わせ先をご案内します。',
};
export default function SupportPage() {
  return <main className={styles.page} id="top">
    <div className={styles.links}><Link href="/">おうちメンテに戻る</Link></div>
    <h1>使い方・問い合わせ</h1>
    <nav aria-label="困っていることから探す">
      <h2>困っていることから探す</h2>
      <ol>
        <li><a href="#records">記録が見つからない</a></li>
        <li><a href="#registration">iPhoneでクラウド登録を確認する</a></li>
        <li><a href="#model">品番とお手入れを登録する</a></li>
        <li><a href="#family">家族と記録を共有する</a></li>
        <li><a href="#export">記録を書き出す</a></li>
        <li><a href="#withdrawal">iPhoneで退会を依頼する・状況を確認する</a></li>
        <li><a href="#cloud-records">Web版でクラウド記録を削除する</a></li>
        <li><a href="#purchases">応援チップの購入を確認する</a></li>
        <li><a href="#contact">問い合わせ</a></li>
      </ol>
    </nav>
    <section aria-labelledby="records">
      <h2 id="records">記録が見つからないとき</h2>
      <p>ログインしているアカウントと、選択している住まいをご確認ください。複数のメールアドレスや住まいを利用している場合、別の記録を表示していることがあります。</p>
    </section>
    <section aria-labelledby="registration">
      <h2 id="registration">iPhoneでクラウド登録を確認する</h2>
      <p>ホームに「クラウド登録の確認へ」が出たら、そこから「登録状態を確認」を押します。「設定」→「おうちメンテへの登録」からも確認できます。</p>
      <p>登録済みなら「記録を読み込み直す」を押します。未登録で、このアカウントを使う場合だけ、アプリ内で本人確認のパスワードを入力し、同意欄をオンにして「無料で登録する」を押してください。</p>
      <p>通信が途切れたら、もう一度登録する前に「登録状態を確認」で結果を確認してください。</p>
    </section>
    <section aria-labelledby="model">
      <h2 id="model">品番とお手入れを登録する</h2>
      <p>iPhone版では「製品」→「製品を追加」で製品名を入力します。品番は任意です。手入力するか、対応端末で「カメラで品番を読む」を選び、読み取った文字をラベルと照らし合わせてください。</p>
      <p>製品を保存したら、その製品を開いて「お手入れ項目を追加」を選びます。お手元の説明書を確認し、項目名、周期、初回の予定日を入力してください。</p>
      <p>品番から候補を探す機能はWeb版の対応機種で使えます。Web版で登録した予定は、iPhone版でも同じアカウントと住まいで確認できます。保存済みの出典は書き出したデータに含まれます。</p>
    </section>
    <section aria-labelledby="family">
      <h2 id="family">家族と使うとき</h2>
      <p>家族はそれぞれ自分のアカウントでログインし、共有する住まいに参加します。招待情報は、参加してほしい相手にだけ渡してください。記録が共有されない場合は、家族と同じ住まいを選んでいるかご確認ください。</p>
    </section>
    <section aria-labelledby="export">
      <h2 id="export">記録を手元に残す</h2>
      <p>設定から記録を書き出せます。保存したファイルは利用者自身で管理してください。ほかのアプリで読み込めるかどうかは、そのアプリの対応形式によって異なります。</p>
    </section>
    <section aria-labelledby="withdrawal">
      <h2 id="withdrawal">iPhoneで退会を依頼する・状況を確認する</h2>
      <p>退会すると、おうちメンテの利用登録と本人に関する削除対象のデータが消えます。必要な記録を先に書き出してください。ログアウトやアプリの削除だけでは退会になりません。</p>
      <p>ログイン後、「設定」→「退会の依頼・状況確認」が表示されている場合は、処理期間と家族への影響を確認して、その画面から依頼できます。メールでの連絡や家族の承認は不要です。</p>
      <p>受付と削除の完了は別です。通信が途切れたら、同じ端末で「設定」から「退会の依頼・状況確認」または「保存した退会依頼の状況」を開き、該当する依頼の「この依頼を確認」を押してください。表示がない場合や状況が分からない場合は、<a href="#contact">問い合わせ先</a>にご相談ください。</p>
      <p>古い共有記録は運営者が確認することがあります。本人の情報を除いた家族の記録や、ほかのアプリで使う共通ログインが残る場合があります。</p>
    </section>
    <section aria-labelledby="cloud-records">
      <h2 id="cloud-records">Web版でクラウド記録を削除するとき</h2>
      <p>「設定」→「クラウド保存」に「このアプリのクラウド記録を削除」が表示されている場合の操作です。一括削除すると、自分が所有する住まいと記録は消え、他の人の住まいからは退出します。退出先の記録は残ります。削除は取り消せません。</p>
      <p>所有する住まいに家族が参加中の場合は、住まいの削除も一括削除もできません。共通ログインや端末内の記録は一括削除の対象外です。一括削除は<a href="#withdrawal">退会</a>とは別の操作です。</p>
    </section>
    <section aria-labelledby="purchases">
      <h2 id="purchases">応援チップの購入を確認するとき</h2>
      <p>iPhone版で「開発を応援する」が表示されている場合に選べる、任意の一回払いです。自動更新はなく、使える機能も変わりません。</p>
      <p>保留中は承認をお待ちください。通信が途切れたときは再購入せず、購入時のアカウントで「設定」→「開発を応援する」→「未完了の取引を再確認」を選んでください。返金の申請は<a href="https://reportaproblem.apple.com/">Appleの「問題を報告」</a>で行えます。</p>
    </section>
    <section aria-labelledby="contact">
      <h2 id="contact">問い合わせ</h2>
      <dl>
        <dt>運営者</dt><dd style={{ marginLeft: 0, marginBottom: '.75rem' }}>{information.operator}</dd>
        <dt>メールアドレス</dt><dd style={{ marginLeft: 0 }}>{information.contact}</dd>
      </dl>
      <p><a href={`mailto:${information.contact}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 44, padding: '.75rem 1rem', border: '1px solid var(--line)', borderRadius: 12 }}>メールアプリを開く</a></p>
      <p>端末の種類、アプリのバージョン、困っている操作、表示されたエラーをお知らせください。パスワード・確認コード・カード番号は送らないでください。画像を添える場合は、不要な個人情報を隠してください。</p>
    </section>
    <footer className={styles.links}>
      <a href="#top">ページの先頭へ</a>
      {visible && <><Link href="/terms">利用規約</Link><Link href="/privacy">プライバシーポリシー</Link></>}
    </footer>
  </main>;
}
