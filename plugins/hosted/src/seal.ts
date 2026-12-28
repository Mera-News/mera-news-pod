// Tokens that carry the news key themselves, encrypted, so the server stores no link between a token
// and a key. A token of one kind never opens as another.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

export type Kind = 'code' | 'access' | 'refresh';

const IV = 12;
const TAG = 16;

export function createSealer(secret: string, now: () => number = Date.now) {
  if (Buffer.byteLength(secret) < 32) throw new Error('MCP_TOKEN_SECRET must be at least 32 bytes.');
  const keyOf = (kind: Kind) => Buffer.from(hkdfSync('sha256', secret, '', `mera-news-mcp:${kind}`, 32));
  const keys = { code: keyOf('code'), access: keyOf('access'), refresh: keyOf('refresh') };
  return {
    seal(kind: Kind, payload: object, ttlSeconds: number): string {
      const iv = randomBytes(IV);
      const cipher = createCipheriv('aes-256-gcm', keys[kind], iv);
      const body = Buffer.concat([cipher.update(JSON.stringify({ ...payload, exp: now() + ttlSeconds * 1000 }), 'utf8'), cipher.final()]);
      return Buffer.concat([iv, body, cipher.getAuthTag()]).toString('base64url');
    },
    /** The payload, or null for a token that is not ours, was changed, or has run out. */
    open<T>(kind: Kind, token: string): T | null {
      try {
        const raw = Buffer.from(token, 'base64url');
        const decipher = createDecipheriv('aes-256-gcm', keys[kind], raw.subarray(0, IV), { authTagLength: TAG });
        decipher.setAuthTag(raw.subarray(-TAG));
        const payload = JSON.parse(Buffer.concat([decipher.update(raw.subarray(IV, -TAG)), decipher.final()]).toString('utf8'));
        return payload.exp > now() ? (payload as T) : null;
      } catch {
        return null;
      }
    },
  };
}
export type Sealer = ReturnType<typeof createSealer>;
