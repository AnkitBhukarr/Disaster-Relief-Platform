import crypto from 'node:crypto';

// Crockford-style alphabet without easily confused characters (0/O, 1/I/L).
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

export function generateReferenceCode(length = 8) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length];
  return `DR-${out.slice(0, 4)}-${out.slice(4)}`;
}
