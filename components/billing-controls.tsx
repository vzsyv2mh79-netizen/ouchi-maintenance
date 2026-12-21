import Link from 'next/link';
export function BillingControls(){
  return <div className="settings-group">
    <h2>開発を応援する</h2>
    <p>おうちメンテの機能は無料です。Web版でのお支払いはありません。</p>
    <p><Link href="/plans">無料で使える機能と応援チップについて</Link></p>
  </div>;
}
