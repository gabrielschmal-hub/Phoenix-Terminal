// The whole backup chain against a local throwaway Postgres ("w5", made by tests/fresh.sh): the real backup function, the real
// /api/backup with a pretend store, then opening the copy with the key and rebuilding an empty database ("w6") from it.
//   node --experimental-strip-types tests/backup.mjs        (needs psql rights on w5 and w6; never the live database)
import { execFileSync } from "node:child_process"; import { writeFileSync, mkdirSync, rmSync } from "node:fs"; import { createRequire } from "node:module";
import { open, b64, unb64 } from "../supabase/functions/wealth-backup/seal.ts";
const sql = (q, db = "w5") => execFileSync("psql", ["-X", "-q", "-At", "-v", "ON_ERROR_STOP=1", "-d", db], { input: q, maxBuffer: 1 << 28 }).toString().trim(), lit = v => v === null ? "null" : "$q9$" + (typeof v === "object" ? JSON.stringify(v) : v) + "$q9$";
let P = 0, F = 0; const ok = (n, c, x = "") => { c ? P++ : F++; if (!c) console.log("  FAIL", n, x); };
sql(`insert into vault.decrypted_secrets values('pw_backup_key','bk')`);
// some data worth losing
sql(`select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000b","email":"bea@x.it"}',false);
 insert into auth.identities(provider_id,user_id,identity_data,provider) values('b','00000000-0000-0000-0000-00000000000b','{"email":"bea@x.it"}','email');
 do $x$ declare p uuid := public.pw_create_plan('Bea "home" 🍕 $pw$'); t uuid; begin
  for m in 1..12 loop perform public.pw_save(p, 'tx-2026-'||lpad(m::text,2,'0'), jsonb_build_object('list', (select jsonb_agg(jsonb_build_object('id', 't'||g, 'amount', -g*37, 'payee', 'Café n° '||g, 'memo', E'line\\nbreak \\\\ "q" $q$')) from generate_series(1,200) g)), 0); end loop;
  t := public.pw_trip_new('Rome','EUR','',array['Zed']); perform public.pw_trip_photo_set(t, '/9j/'||repeat('AbC/',60000)||'AP/Z', '/9j/'||repeat('AbC/',100)||'AP/Z'); perform public.pw_accept('2026-12-24'); end $x$;`);
// the key, as the app makes it
const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]), j = await crypto.subtle.exportKey("jwk", kp.privateKey);
const keyText = "Phoenix Wealth backup key\nPWK1-" + b64(new Uint8Array([...unb64(j.d), ...unb64(j.x), ...unb64(j.y)])) + "\n";
sql(`select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000a","email":"gabrielschmal@gmail.com"}',false); select public.pw_backup_key_set(${lit({ kty: "EC", crv: "P-256", x: j.x, y: j.y })}::jsonb,'AB12CD34')`);
// pretend outside world: rest calls go to psql, function calls go to the real handler, the store is a Map
let handler; globalThis.Deno = { env: { get: k => k === "SUPABASE_URL" ? "https://jbhhgxgkypjotyaqehzu.supabase.co" : "srk" }, serve: h => { handler = h; } };
let twist = null; const types = { p_id: "uuid", p_run: "jsonb", p_data: "jsonb" };
globalThis.fetch = async (u, o) => {
  u = String(u); const body = JSON.parse(o.body || "{}"), h = new Headers(o.headers);
  if (u.endsWith("/functions/v1/wealth-backup")) { const r = await handler(new Request(u, o)); if (process.env.DBG && r.status >= 400) console.log(await r.clone().text()); return r; }
  const fn = u.split("/").pop();
  if (fn === "pw_admin_status") return new Response("{}", { status: h.get("authorization") === "Bearer admin" ? 200 : 403 });
  if (twist) { const t = twist(fn, body); if (t) return t; }
  const r = sql(`select to_jsonb(public.${fn}(${Object.entries(body).map(([k, v]) => `${k} => ${lit(v)}::${types[k] || "text"}`).join(",")}))`);
  return new Response(r || "null", { status: 200 });
};
await import("../supabase/functions/wealth-backup/index.ts");
const store = new Map(), now = () => new Date(); let spoil = false;
const blob = { put: async (p, b) => { store.set(p, { pathname: p, url: "u/" + p, uploadedAt: now(), b: Buffer.from(b) }); }, get: async p => { const x = store.get(p); if (!x) return null; const b = Buffer.from(x.b); if (spoil) b[b.length - 1] ^= 1; return { statusCode: 200, stream: new Blob([b]).stream() }; },
  list: async () => ({ blobs: [...store.values()], hasMore: false }), del: async us => { for (const u of us) store.delete(u.slice(2)); } };
mkdirSync("node_modules/@vercel/blob", { recursive: true }); writeFileSync("node_modules/@vercel/blob/package.json", '{"name":"@vercel/blob","version":"0.0.0","type":"module","main":"i.js"}'); writeFileSync("node_modules/@vercel/blob/i.js", "const b = globalThis.__blob; export const put = (...a) => b.put(...a), get = (...a) => b.get(...a), list = (...a) => b.list(...a), del = (...a) => b.del(...a);"); globalThis.__blob = blob;
const api = createRequire(import.meta.url)("../api/backup.js"), call = async (query = {}, headers = {}) => { const r = { h: {}, code: 0, setHeader(k, v){ this.h[k] = v; }, status(c){ this.code = c; return this; }, json(o){ this.body = o; return this; }, send(b){ this.body = b; return this; } }; await api({ query, headers }, r); return r; };
const fresh = () => sql("delete from wealth_admin.backup_runs");
try {
  let r = await call(); ok("without the shared key nothing happens", r.code === 503); process.env.PW_BACKUP_KEY = "wrong"; r = await call(); ok("without storage nothing is taken", r.code === 503 && r.body.error === "no storage"); process.env.BLOB_READ_WRITE_TOKEN = "t"; r = await call(); ok("wrong shared key refused", r.code === 502 && !store.size); process.env.PW_BACKUP_KEY = "bk";
  store.set("wealth/2026-01-01.pwbackup", { pathname: "wealth/2026-01-01.pwbackup", url: "u/wealth/2026-01-01.pwbackup", uploadedAt: new Date(Date.now() - 31 * 864e5), b: Buffer.from("x") });
  store.set("wealth/2026-12-01.pwbackup", { pathname: "wealth/2026-12-01.pwbackup", url: "u/wealth/2026-12-01.pwbackup", uploadedAt: new Date(Date.now() - 20 * 864e5), b: Buffer.from("x") });
  r = await call(); ok("nightly copy made and stored", r.code === 200 && r.body.ok, JSON.stringify(r.body)); ok("31-day-old copy removed, 20-day-old kept", store.size === 2 && store.has("wealth/2026-12-01.pwbackup"), [...store.keys()].join());
  ok("logged as checked and stored", sql("select checked and stored_at is not null and note='' from wealth_admin.backup_runs") === "t");
  const n = store.size; r = await call(); ok("a second knock the same day makes nothing", r.code === 200 && store.size === n);
  const newest = [...store.keys()].sort().pop(), file = new Uint8Array(store.get(newest).b), raw = Buffer.from(file).toString("latin1");
  ok("nothing readable in the stored file", !/bea@x|Caf|Rome|payee|amount/.test(raw)); console.log(`  2,400 transactions: ${(file.length / 1024).toFixed(0)} KB locked`);
  ok("newest copy is for the admin only", (await call({ latest: "1" })).code === 403 && (await call({ latest: "1" }, { authorization: "Bearer someone" })).code === 403);
  r = await call({ latest: "1" }, { authorization: "Bearer admin" }); ok("admin gets the newest copy", r.code === 200 && Buffer.compare(r.body, Buffer.from(file)) === 0);
  const o = await open(file, keyText), d = JSON.parse(o.text); ok("the key opens it", d.tables["wealth.docs"].length === 12);
  const k2 = await crypto.subtle.exportKey("jwk", (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])).privateKey), wrong = "PWK1-" + b64(new Uint8Array([...unb64(k2.d), ...unb64(k2.x), ...unb64(k2.y)]));
  ok("another key doesn't", await open(file, wrong).then(() => false, e => /doesn't open/.test(e.message))); const bad = file.slice(); bad[bad.length - 40] ^= 1; ok("a damaged copy is noticed", await open(bad, keyText).then(() => false, () => true)); const bh = file.slice(); bh[20] ^= 1; ok("a changed label is noticed", await open(bh, keyText).then(() => false, () => true));
  // rebuild
  const T = "/tmp/pw_restore"; writeFileSync(T + ".pwbackup", file); writeFileSync(T + ".key", keyText); execFileSync("node", ["--experimental-strip-types", "--no-warnings", "tools/open_backup.mjs", T + ".pwbackup", T + ".key", T]);
  execFileSync("psql", ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-d", "w6", "-f", T + ".sql"]);
  const tabs = sql("select unnest(wealth_backup.tables())").split("\n"), pr = (t, db) => sql(`select wealth_backup.print(coalesce(jsonb_agg(to_jsonb(x)),'[]')) from ${t} x`, db); let same = 0; for (const t of tabs) if (pr(t, "w5") === pr(t, "w6")) same++; else ok("rebuilt " + t, false);
  ok(`rebuilt database is identical in all ${tabs.length} tables`, same === tabs.length); ok("and works", sql(`select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-00000000000b","email":"bea@x.it"}',false); select count(*) from public.pw_load((select plan_id from public.pw_my_plans() limit 1))`, "w6").endsWith("12"));
  for (const e of [".pwbackup", ".key", ".json", ".sql"]) rmSync(T + e);
  // things going wrong
  fresh(); spoil = true; r = await call(); ok("a store that spoils files is noticed", r.code === 502 && sql("select stored_at is null and note like '%differently%' from wealth_admin.backup_runs") === "t"); spoil = false;
  fresh(); const put = blob.put; blob.put = async () => { throw new Error("full"); }; r = await call(); ok("a full store is noticed", r.code === 502 && sql("select stored_at is null and note like '%full%' from wealth_admin.backup_runs") === "t"); blob.put = put;
  fresh(); twist = (fn, b) => { if (fn === "pw_backup_drill") return new Response('"different wealth.docs"'); }; const before = store.size; r = await call(); ok("a copy that fails the check is never stored", r.code === 502 && store.size === before && sql("select not checked and stored_at is null from wealth_admin.backup_runs") === "t"); twist = null;
  r = await call(); ok("and the next try works", r.code === 200 && r.body.ok);
} finally { rmSync("node_modules", { recursive: true, force: true }); }
console.log(`${P} passed, ${F} failed`); process.exit(F ? 1 : 0);
