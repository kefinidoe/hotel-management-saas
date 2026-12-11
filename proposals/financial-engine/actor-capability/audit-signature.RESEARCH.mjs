// Disposable research only. The caller must independently authenticate and
// authorize the actor, retrieve PostgreSQL's JSONB text in the SAME transaction,
// bind this capability to that transaction, and protect the test key. This helper
// is not a signer service or a production authorization boundary.
import { createHmac } from 'node:crypto';

export function signAuditResearch(secret, claim) {
  if (!Buffer.isBuffer(secret) || secret.length !== 32) throw new Error('Invalid test key');
  const { exp, nonce, txid, id, hotelId, userId, action, entity, entityId, metadataCanonical, ipAddress, createdAtMs } = claim;
  if (!Number.isSafeInteger(exp) || !/^[0-9]{10}$/.test(String(exp)) ||
      typeof nonce !== 'string' || !/^[a-f0-9]{32}$/.test(nonce) ||
      typeof txid !== 'string' || !/^[0-9]{1,20}$/.test(txid) ||
      ![id, action, entity].every(x => typeof x === 'string' && x.length > 0 && x.length <= 512) ||
      ![hotelId, userId, entityId, metadataCanonical, ipAddress].every(x => x === null || typeof x === 'string') ||
      (metadataCanonical !== null && Buffer.byteLength(metadataCanonical, 'utf8') > 65536) ||
      !Number.isSafeInteger(createdAtMs)) throw new Error('Invalid audit research claim');
  const hex = x => Buffer.from(x, 'utf8').toString('hex');
  const optional = x => x === null ? 'N' : 'V' + hex(x);
  const data = ['audit-actor-research-v1', String(exp), nonce, txid, hex(id), optional(hotelId), optional(userId), hex(action), hex(entity), optional(entityId), optional(metadataCanonical), optional(ipAddress), String(createdAtMs)].join('|');
  return createHmac('sha256', secret).update(data, 'utf8').digest('hex');
}
