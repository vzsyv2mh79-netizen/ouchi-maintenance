"use client";
import { useState } from "react";
import { normalizeModel, type ProductCandidate } from "@/lib/product-lookup";
import { manualRequest } from "@/lib/lookup-request";
import { manualMaker, manualTermsUrl, matchesManualPage, officialManualUrl } from "@/lib/manual-evidence";

type Props = { model: string; initialUrl?: string; onSelect: (value: ProductCandidate) => void };

export function ManualLookupControls({ model, initialUrl = "", onSelect }: Props) {
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [consent, setConsent] = useState(false);
  const [candidate, setCandidate] = useState<ProductCandidate | null>(null);
  const selectedModel = normalizeModel(model);
  const termsUrl = manualTermsUrl(selectedModel, url);

  async function readManual(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !termsUrl || !consent) return;
    setBusy(true);
    setMessage("");
    setCandidate(null);
    try {
      const documentUrl = officialManualUrl(url);
      const response = await manualRequest(selectedModel, documentUrl, consent);
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error ?? "説明書を確認できませんでした。");
        return;
      }
      if (result.manualUrl !== documentUrl || result.maker !== manualMaker(documentUrl) ||
          !Array.isArray(result.suggestions) || !Number.isInteger(result.pageCount) ||
          result.pageCount < 1 || result.pageCount > 100 ||
          !result.suggestions.every((row: ProductCandidate["suggestions"][number]) => {
            if (row.sourceKind !== "取扱説明書" || !row.sourceUrl) return false;
            return matchesManualPage(documentUrl, row.sourceUrl, result.pageCount);
          })) {
        setMessage("説明書と根拠ページの一致を確認できませんでした。");
        return;
      }
      if (!result.suggestions.length) {
        setMessage("品番は一致しましたが、周期を確実に読み取れる項目がありませんでした。説明書を確認して手入力してください。");
        return;
      }
      setCandidate({
        maker: result.maker, name: result.name, modelNumber: selectedModel, categoryId: "air-purifier",
        productUrl: termsUrl, productLinkLabel: "メーカーの利用条件", manualUrl: result.manualUrl,
        verifiedAt: new Date().toISOString().slice(0, 10), suggestions: result.suggestions,
        lookupNote: "説明書から自動抽出した候補です。根拠ページの対象・周期・条件を確認してください。"
      });
    } catch {
      setMessage("説明書を読み取れませんでした。品番、URLと通信状態を確認してください。");
    } finally {
      setBusy(false);
    }
  }

  return <section className="settings-group">
    <h3>公式説明書から候補を読み取る</h3>
    <p>SHARP・Panasonicの空気清浄機の公式PDFに対応しています。説明書の品番を照合し、明記されたお手入れ周期を確認します。読み取れない項目は手入力してください。</p>
    <form className="form-grid" onSubmit={readManual}>
      <label className="wide"><span>メーカー公式PDFのURL</span>
        <input type="url" required disabled={busy} value={url} onChange={event => {
          setUrl(event.target.value); setCandidate(null); setConsent(false); setMessage("");
        }} placeholder="https://jp.sharp/…pdf または https://panasonic.jp/…pdf" />
      </label>
      {termsUrl ? <div className="wide">
        <p><a href={termsUrl} target="_blank" rel="noreferrer">メーカー公式ページで説明書の利用条件を確認</a></p>
        <p>読み取り時に、品番とPDFのURLをおうちメンテのサーバーに送ります。</p>
        <label><input type="checkbox" checked={consent} disabled={busy} onChange={event => {
          setConsent(event.target.checked); setCandidate(null); setMessage("");
        }} />メーカーの説明書利用条件を確認し、同意しました</label>
      </div> : url && <p className="wide" role="status">品番と、対応するメーカー公式PDFのURLを確認してください。</p>}
      <button className="secondary-button" disabled={busy || !termsUrl || !consent}>
        {busy ? "説明書を確認中…" : "この品番の説明書を確認"}
      </button>
    </form>
    {consent && candidate && candidate.modelNumber === selectedModel && <div>
      <h4>{candidate.maker} {candidate.modelNumber}</h4>
      <p>{candidate.lookupNote}</p>
      {candidate.suggestions.map(item => <p key={item.name}>{item.name} · {item.frequency}<br />
        <a href={item.sourceUrl} target="_blank" rel="noreferrer">根拠ページを確認</a>
      </p>)}
      <button className="primary-button" onClick={() => onSelect(candidate)}>確認して、お手入れ候補を選ぶ</button>
    </div>}
    {message && <p role="status">{message}</p>}
  </section>;
}
