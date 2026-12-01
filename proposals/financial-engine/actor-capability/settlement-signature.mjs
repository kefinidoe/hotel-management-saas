// Research prototype only. The caller must independently authenticate and
// authorize the actor and keep this key separate from database credentials.
import { createHmac } from 'node:crypto';
export function signSettlement(secret, claim) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32) throw new Error('Invalid key');
  const { expires, paymentId, hotelId, actorId, folioId, methodId, amount, reference, idempotencyKey, requestFingerprint, reason } = claim;
  if (!Number.isSafeInteger(expires) || expires < 1000000000 || expires > 9999999999 ||
      ![paymentId,hotelId,actorId,folioId,methodId].every(x => typeof x === 'string' && x.length > 0) ||
      typeof amount !== 'string' || !/^(?:0|[1-9][0-9]{0,7})\.[0-9]{2}$/.test(amount) ||
      ![reference,idempotencyKey,requestFingerprint].every(x => x === null || typeof x === 'string') || typeof reason !== 'string' || !reason.length) throw new Error('Invalid claim');
  const hex = x => Buffer.from(x, 'utf8').toString('hex');
  const nullable = x => x === null ? 'N' : 'V' + hex(x);
  const data = ['settlement-v1', String(expires), ...[paymentId,hotelId,actorId,folioId,methodId,amount].map(hex), nullable(reference), nullable(idempotencyKey), nullable(requestFingerprint), hex(reason)].join('|');
  return createHmac('sha256', secret).update(data, 'utf8').digest('hex');
}

export function signReversal(secret, claim) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32) throw new Error('Invalid key');
  const { expires, paymentId, hotelId, actorId, folioId, methodId, amount, originalId, reason, idempotencyKey, requestFingerprint } = claim;
  if (!Number.isSafeInteger(expires) || expires < 1000000000 || expires > 9999999999 ||
      ![paymentId,hotelId,actorId,folioId,methodId,originalId,reason].every(x => typeof x === 'string' && x.length > 0) ||
      typeof amount !== 'string' || !/^-(?:0|[1-9][0-9]{0,7})\.[0-9]{2}$/.test(amount) ||
      ![idempotencyKey,requestFingerprint].every(x => x === null || typeof x === 'string')) throw new Error('Invalid claim');
  const hex = x => Buffer.from(x, 'utf8').toString('hex');
  const nullable = x => x === null ? 'N' : 'V' + hex(x);
  const data = ['reversal-v1', String(expires), ...[paymentId,hotelId,actorId,folioId,methodId,amount,originalId,reason].map(hex), nullable(idempotencyKey), nullable(requestFingerprint)].join('|');
  return createHmac('sha256', secret).update(data, 'utf8').digest('hex');
}

export function signCorrection(secret, claim) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32) throw new Error('Invalid key');
  const { expires, correctionId, hotelId, actorId, folioId, sourceId, postingId, amount, reason, idempotencyKey, requestFingerprint } = claim;
  if (!Number.isSafeInteger(expires) || expires < 1000000000 || expires > 9999999999 ||
      ![correctionId,hotelId,actorId,folioId,sourceId,postingId,reason,idempotencyKey,requestFingerprint].every(x => typeof x === 'string' && x.length > 0) ||
      typeof amount !== 'string' || !/^-?(?:0|[1-9][0-9]{0,7})\.[0-9]{2}$/.test(amount) || amount === '0.00' || amount === '-0.00') throw new Error('Invalid claim');
  const hex = x => Buffer.from(x, 'utf8').toString('hex');
  const data = ['correction-v1', String(expires), ...[correctionId,hotelId,actorId,folioId,sourceId,postingId,amount,reason,idempotencyKey,requestFingerprint].map(hex)].join('|');
  return createHmac('sha256', secret).update(data, 'utf8').digest('hex');
}

export function signCheckout(secret, claim) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32) throw new Error('Invalid key');
  const { expires, reservationId, hotelId, actorId, action, balances, reason, idempotencyKey, requestFingerprint } = claim;
  if (!Number.isSafeInteger(expires) || expires < 1000000000 || expires > 9999999999 ||
      ![reservationId,hotelId,actorId].every(x => typeof x === 'string' && x.length > 0) ||
      !['CHECK_OUT','CHECK_OUT_WITH_BALANCE'].includes(action) || !Array.isArray(balances) || balances.length === 0 ||
      !balances.every(x => x && typeof x.folioId === 'string' && x.folioId.length && typeof x.balance === 'string' && /^-?(?:0|[1-9][0-9]*)\.[0-9]{2}$/.test(x.balance) && typeof x.wasClosed === 'boolean') ||
      new Set(balances.map(x => x.folioId)).size !== balances.length ||
      ![reason,idempotencyKey,requestFingerprint].every(x => x === null || typeof x === 'string')) throw new Error('Invalid claim');
  const hex = x => Buffer.from(x, 'utf8').toString('hex');
  const nullable = x => x === null ? 'N' : 'V' + hex(x);
  const entries = [...balances].sort((a,b) => Buffer.compare(Buffer.from(a.folioId,'utf8'),Buffer.from(b.folioId,'utf8'))).map(x => `${hex(x.folioId)}:${hex(x.balance)}:${x.wasClosed ? '1' : '0'}`).join(',');
  const data = ['checkout-v1',String(expires),... [reservationId,hotelId,actorId,action].map(hex),entries,nullable(reason),nullable(idempotencyKey),nullable(requestFingerprint)].join('|');
  return createHmac('sha256', secret).update(data, 'utf8').digest('hex');
}
