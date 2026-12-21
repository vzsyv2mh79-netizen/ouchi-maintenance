"use client";
import { useEffect, useState } from "react";
import { getSupabase } from "@/lib/supabase";

import styles from "./account-information.module.css";

// Only an explicit database rejection tells us that the transaction rolled back.
export function sharedHomeProtected(error: unknown) {
  return !!error && typeof error === "object" && "code" in error && error.code === "P0001"
    && "message" in error && error.message === "Family handoff required";
}

function AccountInformation({ showPolicies }: { showPolicies: boolean }) {
  // Keep the form and its unsaved values in place when reading a document.
  return <nav className={styles.links} aria-label="利用条件とお問い合わせ">
    {showPolicies && <>
      <a href="/privacy" target="_blank" rel="noopener noreferrer">プライバシーポリシー</a>
      <a href="/terms" target="_blank" rel="noopener noreferrer">利用規約</a>
    </>}
    <a href="/support" target="_blank" rel="noopener noreferrer">使い方・問い合わせ</a>
  </nav>;
}

export function CloudAccount({ disabled, showPolicies }: { disabled: boolean; showPolicies: boolean }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [reset, setReset] = useState(false);
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [eraseOpen, setEraseOpen] = useState(false);
  const [eraseText, setEraseText] = useState("");
  const [message, setMessage] = useState("");
  const client = getSupabase();
  useEffect(() => {
    if (!client) return;
    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user.email ?? null);
    });
    return () => subscription.unsubscribe();
  }, [client]);
  const information = <AccountInformation showPolicies={showPolicies} />;
  if (!client) return <section className="settings-group">
    <h2>クラウド保存</h2>
    <p className="field-hint">クラウド保存は準備中です。現在の記録はこの端末に保存されます。</p>
    {information}
  </section>;
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      if (reset) {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/reset-password` });
        if (error) throw error;
        setMessage("登録済みのメールアドレスの場合、再設定メールが届きます。迷惑メールフォルダも確認してください。");
        return;
      }
      const result = signup
        ? await client.auth.signUp({ email, password })
        : await client.auth.signInWithPassword({ email, password });
      if (result.error) throw result.error;
      setPassword("");
      if (signup && !result.data.session) setMessage("確認メールを開いてから、ログインしてください。届かない場合は迷惑メールフォルダも確認し、見つかったメールを「迷惑メールではない」にしてください。");
    } catch (error) {
      const code = typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
      const messages: Record<string, string> = {
        email_address_not_authorized: "このメールアドレスへの送信は現在制限されています。運営側のメール送信設定が必要です。",
        over_email_send_rate_limit: "メール送信の上限に達しました。時間をおいて再度お試しください。",
        over_request_rate_limit: "操作が集中しています。数分おいて再度お試しください。",
        email_not_confirmed: "確認メールのリンクを開いてから、ログインしてください。",
      };
      setMessage(typeof code === "string" && messages[code] ? messages[code] : "手続きを完了できませんでした。メール・パスワードと通信状態を確認してください。");
    }
    finally { setBusy(false); }
  };
  return <section className="settings-group"><h2>クラウド保存</h2>{information}{userEmail ? <><p>{userEmail}</p><button className="secondary-button" disabled={busy || disabled} onClick={async () => { setBusy(true); const { error } = await client.auth.signOut(); if (error) setMessage("ログアウトできませんでした。再度お試しください。"); setBusy(false); }}>ログアウト</button><button className="text-button" disabled={busy || disabled} onClick={() => { setEraseText(""); setEraseOpen(!eraseOpen); setMessage(""); }}>このアプリのクラウド記録を削除</button>{eraseOpen && <div><p>所有する住まいに家族が参加中の場合、一括削除はできません。</p><p>削除すると、自分が所有するすべての住まいと記録が消え、他の人の住まいからは退出します。元に戻せません。必要な記録は先に書き出してください。</p><p>この操作は退会ではありません。共通ログインと端末内の記録は残ります。</p><label><span>確認のため「削除」と入力</span><input value={eraseText} onChange={event => setEraseText(event.target.value)} autoComplete="off" /></label><button className="secondary-button" disabled={busy || disabled || eraseText !== "削除"} onClick={async () => {
          setEraseText("");
          if (!window.confirm("自分が所有する住まいと記録を削除し、他の人の住まいから退出しますか？元に戻せません。")) return;
          setBusy(true); setMessage("");
          let erased = false;
          const signOutFailure = "記録は削除しましたがログアウトできませんでした。ログアウトを再実行してください。";
          try {
            const { error } = await client.rpc("erase_maintenance_data");
            if (error) {
              if (error.code === "P0001" && error.message === "Legacy maintenance erasure disabled; use app retirement") {
                setMessage("この画面からの一括削除は停止しています。記録は削除されていません。「使い方・問い合わせ」をご確認ください。");
                return;
              }
              throw error;
            }
            erased = true;
            setEraseOpen(false);
            const { error: signOutError } = await client.auth.signOut({ scope: "local" });
            setMessage(signOutError ? signOutFailure : "このアプリのクラウド記録を削除しました。");
          } catch (error) {
            if (erased) setMessage(signOutFailure);
            else if (sharedHomeProtected(error)) setMessage("所有する住まいに家族が参加中のため、一括削除はできません。記録は削除されていません。");
            else setMessage("削除結果を確認できませんでした。再操作の前に、画面を再読み込みして記録を確認してください。");
          }
          finally { setBusy(false); }
        }}>クラウド記録を永久に削除</button><button className="text-button" disabled={busy} onClick={() => { setEraseText(""); setEraseOpen(false); }}>キャンセル</button></div>}</> : <><p>ログインすると、同じアカウントの端末で記録を共有できます。端末内の記録は残り、クラウドの記録とは自動で合体しません。</p><form onSubmit={submit} className="form-grid"><label className="wide"><span>メールアドレス</span><input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>{!reset && <label className="wide"><span>パスワード（8文字以上）</span><input type="password" minLength={8} required autoComplete={signup ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} /></label>}<button className="primary-button" disabled={busy || disabled}>{busy ? "処理中…" : reset ? "再設定メールを送信" : signup ? "アカウントを作成" : "ログイン"}</button><button className="text-button" type="button" disabled={busy || disabled} onClick={() => { setSignup(reset ? false : !signup); setReset(false); setMessage(""); }}>{signup || reset ? "ログインに戻る" : "はじめての方"}</button>{!reset && <button className="text-button" type="button" disabled={busy || disabled} onClick={() => { setReset(true); setSignup(false); setPassword(""); setMessage(""); }}>パスワードを忘れた方</button>}</form></>}{message && <p role="status">{message}</p>}</section>;
}
