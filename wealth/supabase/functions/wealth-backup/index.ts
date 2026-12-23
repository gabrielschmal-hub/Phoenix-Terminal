// Makes the nightly locked copy. Called only by our own /api/backup on Vercel (shared key); answers with the locked file, never with data.
// Steps: take everything, lock it, open the locked copy again, put it back into empty tables and compare every row, then hand it over.
import { seal, hex } from "./seal.ts";
const URL_ = Deno.env.get("SUPABASE_URL")!, SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const rpc = async (fn: string, args: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { "Content-Type": "application/json" } });
Deno.serve(async (req) => {
  try {
    const cfg = await rpc("pw_push_config", {});
    if (!cfg?.backup_key || req.headers.get("x-backup-key") !== cfg.backup_key) return json({ error: "forbidden" }, 403);
    const q = await req.json().catch(() => ({}));
    if (q.stored) { await rpc("pw_backup_log", { p_id: q.stored, p_run: { sha256: q.sha256, note: q.note || "" } }); return json({ ok: true }); }
    const d = await rpc("pw_backup_dump", {});
    if (d.skip) return json({ skip: d.skip });
    const { file, back } = await seal(JSON.stringify(d.data), d.pub, { v: 1, at: d.data.at, print: d.print, counts: d.counts });
    const checked = await rpc("pw_backup_drill", { p_data: JSON.parse(back) }), sha256 = hex(await crypto.subtle.digest("SHA-256", file));
    const id = await rpc("pw_backup_log", { p_id: null, p_run: { print: d.print, bytes: file.length, sha256, counts: d.counts, checked: checked === "ok", note: checked === "ok" ? "" : checked } });
    if (checked !== "ok") return json({ error: "check failed: " + checked }, 500);
    return new Response(file, { headers: { "Content-Type": "application/octet-stream", "x-backup-id": id, "x-backup-at": d.data.at, "x-backup-sha256": sha256 } });
  } catch (e) { return json({ error: (e as Error).message }, 500); }
});
