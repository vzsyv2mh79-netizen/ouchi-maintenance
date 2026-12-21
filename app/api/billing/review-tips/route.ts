import {
  billingDatabase, ledgerEntitlementAfterAuth, persistBillingTransaction, readBillingBody,
  reviewTipConfiguration, verifiedPurchaseAccount, verifyBillingTransaction,
} from '@/lib/billing-server';
import {billingProducts} from '@/lib/billing';
export const runtime = 'nodejs';

// TestFlight and App Review run the submission binary. This endpoint never
// returns plan data, chooses a verifier from the request or enables live sales.
const reply = (body: object, status = 200) =>
  Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

async function handle(request: Request, submit: boolean) {
  const config = reviewTipConfiguration();
  if (!config) return reply({error: 'テスト購入を利用できません。'}, 503);
  const bearer = request.headers.get('authorization');
  if (!bearer || bearer.length > 16384 || !/^Bearer \S+$/.test(bearer)) {
    return reply({error: 'ログインしてください。'}, 401);
  }
  const token = bearer.slice(7);
  try {
    const db = billingDatabase(config, request.signal);
    const {data, error} = await db.auth.getUser(token);
    if (error || !data.user) return reply({error: 'ログインを確認できません。'}, 401);
    const account = await verifiedPurchaseAccount(db, token, data.user.id);
    if (!account) return reply({error: '現在の登録を確認できません。'}, 403);
    if (!submit) {
      // Confirm the ledger is available, but never propagate a sandbox plan.
      await ledgerEntitlementAfterAuth(db, token, data.user.id, account, 'Sandbox');
      return reply({plan: 'free', environment: 'Sandbox', salesEnabled: false,
        reviewTipsEnabled: true, purchaseAccountToken: account});
    }
    let signed: string;
    let transaction;
    try {
      const body = await readBillingBody(request);
      if (Object.keys(body).length !== 1 || typeof body.signedTransaction !== 'string' || !body.signedTransaction) {
        throw new Error('Invalid proof input');
      }
      signed = body.signedTransaction;
      transaction = await verifyBillingTransaction(signed, config);
      if (transaction.environment !== 'Sandbox' || billingProducts[transaction.productId]?.kind !== 'tip' ||
          transaction.expiresAt !== undefined || transaction.isUpgraded) throw new Error('Not a test tip');
    } catch {
      return reply({error: 'テスト取引を確認できません。'}, 400);
    }
    if (transaction.accountToken !== account) return reply({error: '購入時のアカウントで確認してください。'}, 403);
    await persistBillingTransaction(db, config, signed, transaction);
    return reply({saved: true, environment: 'Sandbox', reviewTip: true});
  } catch {
    return reply({error: '通信を確認して、未完了の取引を再確認してください。'}, 503);
  }
}

export function GET(request: Request) { return handle(request, false); }
export function POST(request: Request) { return handle(request, true); }
