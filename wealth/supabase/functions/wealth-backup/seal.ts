// The locked-copy format, shared by this function, the app (web/account.js) and tools/open_backup.mjs.
//   "PWB1" | 4 bytes: header length | header (JSON) | AES-256-GCM of the gzipped data
// A fresh key pair is made for every copy; combined with the admin's lock it gives the one key that fits. Only the
// admin's own key, which never leaves their hands, can work that key out again.
const te = new TextEncoder(), td = new TextDecoder();
export const b64 = (b: Uint8Array) => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); };
export const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const through = async (b: Uint8Array, t: unknown) => new Uint8Array(await new Response(new Blob([b as BlobPart]).stream().pipeThrough(t as ReadableWritablePair)).arrayBuffer());
export const gzip = (b: Uint8Array) => through(b, new CompressionStream("gzip"));
export const gunzip = (b: Uint8Array) => through(b, new DecompressionStream("gzip"));
async function aesKey(priv: CryptoKey, pub: JsonWebKey, salt: Uint8Array){
  const p = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: pub.x, y: pub.y }, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const bits = await crypto.subtle.deriveBits({ name: "ECDH", public: p }, priv, 256), k = await crypto.subtle.importKey("raw", bits, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: te.encode("phoenix-wealth-backup") }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
export async function seal(text: string, pub: JsonWebKey, about: Record<string, unknown>){
  const pair = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]) as CryptoKeyPair, e = await crypto.subtle.exportKey("jwk", pair.publicKey);
  const iv = crypto.getRandomValues(new Uint8Array(12)), salt = crypto.getRandomValues(new Uint8Array(16)), key = await aesKey(pair.privateKey, pub, salt);
  const head = te.encode(JSON.stringify({ ...about, epk: { x: e.x, y: e.y }, iv: b64(iv), salt: b64(salt) }));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: head }, key, await gzip(te.encode(text)) as BufferSource));
  const out = new Uint8Array(8 + head.length + body.length); out.set(te.encode("PWB1")); new DataView(out.buffer).setUint32(4, head.length); out.set(head, 8); out.set(body, 8 + head.length);
  // open it again straight away with the same key, so what gets checked is the locked copy itself
  const back = td.decode(await gunzip(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: head }, key, out.slice(8 + head.length)))));
  return { file: out, back };
}
export function parts(file: Uint8Array){
  if (td.decode(file.slice(0, 4)) !== "PWB1") throw new Error("This isn't a Phoenix Wealth backup.");
  const n = new DataView(file.buffer, file.byteOffset).getUint32(4), head = file.slice(8, 8 + n);
  return { head, about: JSON.parse(td.decode(head)), body: file.slice(8 + n) };
}
// key: the text the app gave out, "PWK1-" and 128 letters (the secret, then the two halves of the lock)
export async function open(file: Uint8Array, keyText: string){
  const m = keyText.replace(/\s+/g, "").match(/PWK1-([A-Za-z0-9_-]{128})/); if (!m) throw new Error("That isn't a backup key.");
  const raw = unb64(m[1]), [d, x, y] = [0, 32, 64].map((i) => b64(raw.slice(i, i + 32))), { head, about, body } = parts(file);
  const priv = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d, x, y }, { name: "ECDH", namedCurve: "P-256" }, false, ["deriveBits"]);
  const key = await aesKey(priv, about.epk, unb64(about.salt));
  try { return { about, text: td.decode(await gunzip(new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(about.iv), additionalData: head }, key, body)))) }; }
  catch (_) { throw new Error("This key doesn't open this backup."); }
}
