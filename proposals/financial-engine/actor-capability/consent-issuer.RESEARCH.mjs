// ISOLATED RESEARCH ONLY. Not an application integration, authentication
// service, deployment configuration, or production signing authority.
// Private user keys and the HMAC test key must never be supplied by the shared
// database/runtime principal in a real design.
import { createPublicKey, verify } from 'node:crypto';
import { signAuditResearch } from './audit-signature.RESEARCH.mjs';

const fields = ['keyId','exp','nonce','txid','id','hotelId','action','entity','entityId','metadataCanonical','ipAddress','createdAtMs'];
const requiredText = (x,max=200) => typeof x === 'string' && x.length > 0 && x.length <= max && !/[\u0000-\u001f]/.test(x);

/** Fixed-order consent bytes, signed by a user's own Ed25519 test key. The
 * actor is intentionally absent from untrusted intent: it must be derived from
 * a separately protected key registry by an independently trusted issuer. */
export function consentBytes(intent) {
  if (!intent || typeof intent !== 'object' || Array.isArray(intent) || Object.keys(intent).length !== fields.length || fields.some(key => !Object.hasOwn(intent,key))) throw new Error('Invalid consent intent');
  const {keyId,exp,nonce,txid,id,hotelId,action,entity,entityId,metadataCanonical,ipAddress,createdAtMs} = intent;
  if (!requiredText(keyId) || !Number.isSafeInteger(exp) || !/^[0-9]{10}$/.test(String(exp)) ||
      typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce) || typeof txid !== 'string' || !/^[0-9]{1,20}$/.test(txid) ||
      ![id,hotelId,entityId].every(value=>requiredText(value)) || action !== 'PLATFORM_MANUAL_PAYMENT_ACTIVATED' || entity !== 'Subscription' ||
      typeof metadataCanonical !== 'string' || Buffer.byteLength(metadataCanonical,'utf8')>65536 ||
      (ipAddress !== null && !requiredText(ipAddress,128)) || !Number.isSafeInteger(createdAtMs)) throw new Error('Invalid consent intent');
  // The signer and user must display/verify the canonical payload independently;
  // arbitrary JSON is not sufficient to establish financial correctness.
  try { if (JSON.parse(metadataCanonical) === null || Array.isArray(JSON.parse(metadataCanonical)) || typeof JSON.parse(metadataCanonical) !== 'object') throw Error(); } catch { throw new Error('Invalid consent metadata'); }
  return Buffer.from(JSON.stringify(['manual-payment-audit-consent-research-v1',...fields.map(key=>intent[key])]),'utf8');
}

/** Test boundary only: registry must be controlled outside the runtime's
 * authority and must bind key, user, live role and this exact operation. The
 * simulated resolver does not prove any real account or business authorization. */
export async function issueConsentResearch({intent, signature, resolveAuthorization, key, now = Date.now()}) {
  const bytes = consentBytes(intent);
  if (!Buffer.isBuffer(signature) || signature.length !== 64 || !Number.isSafeInteger(now) || typeof resolveAuthorization !== 'function' || !Buffer.isBuffer(key) || key.length !== 32) throw new Error('Invalid issuer input');
  const current = Math.floor(now / 1000);
  if (intent.exp < current || intent.exp > current + 30) throw new Error('Consent expired');
  const binding = await resolveAuthorization({keyId:intent.keyId,hotelId:intent.hotelId,subscriptionId:intent.entityId,action:intent.action});
  if (!binding || binding.active !== true || binding.authorized !== true || !requiredText(binding.actorId) || !binding.publicKey) throw new Error('Consent authorization denied');
  let publicKey;
  try { publicKey=createPublicKey(binding.publicKey); } catch { throw new Error('Invalid registered key'); }
  if (publicKey.asymmetricKeyType !== 'ed25519' || !verify(null,bytes,publicKey,signature)) throw new Error('Consent signature invalid');
  const claim = {exp:intent.exp,nonce:intent.nonce,txid:intent.txid,id:intent.id,hotelId:intent.hotelId,userId:binding.actorId,action:intent.action,entity:intent.entity,entityId:intent.entityId,metadataCanonical:intent.metadataCanonical,ipAddress:intent.ipAddress,createdAtMs:intent.createdAtMs};
  return {actorId:binding.actorId, signature:signAuditResearch(key,claim)};
}
