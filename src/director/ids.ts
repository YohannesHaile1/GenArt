const ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/** Time-sortable id: `Date.now()` in base36 followed by 8 random base36 chars (crypto.getRandomValues). */
export function newId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let rand = "";
  for (const b of bytes) rand += ALPHABET[b % 36];
  return Date.now().toString(36) + rand;
}
