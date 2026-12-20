import { notFound } from 'next/navigation';
import Link from 'next/link';
import policy from './ja.json';
import styles from './policy.module.css';

type Kind = 'terms' | 'privacy';
// No production fallback to draft text, including on Preview deployments.
export const published = Boolean(policy.effective);
export function policyMetadata(kind: Kind) {
  return { title: policy[kind].title + ' | おうちメンテ', description: policy[kind].lead,
    robots: {index: published, follow: published} };
}
export function Policy({kind}: {kind: Kind}) {
  if (!published && (process.env.VERCEL || process.env.OUCHI_LOCAL_POLICY_PREVIEW !== '1')) notFound();
  const doc = policy[kind];
  const other = kind === 'terms' ? 'privacy' : 'terms';
  return <main className={styles.page} id="top">
    <div className={styles.links}><Link href="/">おうちメンテ</Link><Link href={'/'+other}>{policy[other].title}</Link></div>
    {!published && <aside>下書き · {policy.revision}<br/>未施行です。購入・保管・退会には提供前の機能を含みます。</aside>}
    <h1>{doc.title}</h1>
    {published && <p>施行日　{policy.effective}</p>}
    <p>{doc.lead}</p>
    <nav aria-label="目次"><h2>目次</h2>
      <ol>{doc.sections.map(([title], i) => <li key={title}><a href={'#section-'+(i+1)}>{title}</a></li>)}
        <li><a href="#contact">運営者・お問い合わせ</a></li></ol>
    </nav>
    {doc.sections.map(([title,...paragraphs],i) =>
      <section key={title} id={'section-'+(i+1)}><h2>{i+1}. {title}</h2>
        {paragraphs.map(p => <p key={p}>{p}</p>)}
      </section>)}
    <section id="contact"><h2>運営者・お問い合わせ</h2>
      <p>{policy.operator}<br/><a href={'mailto:'+policy.contact}>{policy.contact}</a></p>
      <p>パスワード、確認コード、カード番号は送らないでください。</p>
      <div className={styles.links}><Link href="/support">使い方・問い合わせ</Link>
        <a href="https://apps.apple.com/account/subscriptions">Appleの定期購入を管理</a>
        {kind === 'terms' && <a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/">Appleの標準使用許諾契約</a>}
      </div>
    </section>
    <footer className={styles.links}><a href="#top">ページの先頭へ</a><Link href={'/'+other}>{policy[other].title}</Link></footer>
  </main>;
}
