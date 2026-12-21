import {
  billingDatabase, billingVerifier, persistBillingTransaction, readBillingBody,
  reviewTipConfiguration, verifyBillingTransaction,
} from '@/lib/billing-server';
import {billingProducts, type VerifiedTransaction} from '@/lib/billing';
import {normalizedVerifiedNotification, persistVerifiedNotification} from '@/lib/billing-notification-inbox';

export const runtime = 'nodejs';
const reply = (body: object, status = 200) =>
  Response.json(body, {status, headers: {'Cache-Control': 'no-store'}});

// App Store Server Notifications V2. The device may be offline when Apple refunds
// a consumable. Only signed Apple data can supply the original account binding.
export async function POST(request: Request) {
  const config = reviewTipConfiguration();
  if (!config || config.environment !== 'Sandbox') return reply({error: 'Disabled'}, 503);
  let payload: string;
  let signed: string | undefined;
  let tip: VerifiedTransaction | undefined;
  let record: ReturnType<typeof normalizedVerifiedNotification>;
  try {
    const body = await readBillingBody(request);
    if (typeof body.signedPayload !== 'string' || !body.signedPayload) throw new Error();
    payload = body.signedPayload;
    const event = await billingVerifier(config).verifyAndDecodeNotification(payload) as unknown as Record<string, unknown>;
    const data = event.data as Record<string, unknown> | undefined;
    if (data?.environment !== 'Sandbox' || data.bundleId !== config.bundleId ||
        data.signedRenewalInfo !== undefined) throw new Error();
    if (event.notificationType === 'TEST') {
      if (data.signedTransactionInfo !== undefined) throw new Error();
    } else {
      if (typeof data.signedTransactionInfo !== 'string' || !data.signedTransactionInfo) throw new Error();
      signed = data.signedTransactionInfo;
      tip = await verifyBillingTransaction(signed, config);
      if (tip.environment !== 'Sandbox' || billingProducts[tip.productId]?.kind !== 'tip' ||
          tip.expiresAt !== undefined || tip.isUpgraded) throw new Error();
    }
    record = normalizedVerifiedNotification(event, 'Sandbox', !!tip, tip);
  } catch {
    return reply({error: 'Invalid test notification'}, 400);
  }
  try {
    const db = billingDatabase(config, request.signal);
    if (signed && tip) {
      const result = await persistBillingTransaction(db, config, signed, tip, 'notification');
      if (result === 'retired') return reply({received: true});
    }
    await persistVerifiedNotification(payload, record, (name, args) => Promise.resolve(db.rpc(name, args)));
    return reply({received: true});
  } catch {
    return reply({error: 'Retry notification'}, 503);
  }
}
