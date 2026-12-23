// The nightly locked copy, kept outside the database provider. Once a day (see "crons" in vercel.json) this fetches the copy the
// backup function made, stores it in a private store, reads it back, and removes copies older than 30 days.
// Everything here is locked: neither this code nor Vercel can open it. GET ?latest=1 with the admin's sign-in returns the newest copy.
const crypto = require("crypto");
const SB = "https://jbhhgxgkypjotyaqehzu.supabase.co", PK = "sb_publishable_JFQf-suKuonfKYTAyFMsrA_puiJI2Sz", DIR = "wealth/", DAYS = 30;
const sha = b => crypto.createHash("sha256").update(b).digest("hex");
const fn = (body, key) => fetch(SB + "/functions/v1/wealth-backup", { method: "POST", headers: { "x-backup-key": key, "Content-Type": "application/json" }, body: JSON.stringify(body) });
async function read(get, pathname){ const r = await get(pathname, { access: "private", useCache: false }); return r && r.stream ? Buffer.from(await new Response(r.stream).arrayBuffer()) : null; }
async function all(list){ let out = [], cursor; do { const r = await list({ prefix: DIR, cursor }); out = out.concat(r.blobs); cursor = r.hasMore ? r.cursor : null; } while (cursor); return out.sort((a, b) => a.pathname < b.pathname ? 1 : -1); }
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  try {
    const { put, get, list, del } = await import("@vercel/blob");
    if (req.query && req.query.latest){
      const who = await fetch(SB + "/rest/v1/rpc/pw_admin_status", { method: "POST", headers: { apikey: PK, Authorization: String(req.headers.authorization || ""), "Content-Type": "application/json" }, body: "{}" });
      if (!who.ok) return res.status(403).json({ error: "admins only" });
      const b = (await all(list))[0]; if (!b) return res.status(404).json({ error: "no copy yet" });
      const f = await read(get, b.pathname); if (!f) return res.status(404).json({ error: "no copy yet" });
      res.setHeader("Content-Type", "application/octet-stream"); return res.status(200).send(f);
    }
    const key = process.env.PW_BACKUP_KEY; if (!key || !(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID)) return res.status(503).json({ error: "no storage" });
    // Anyone may knock: the database makes at most one good copy every 20 hours, and the answer says nothing about it.
    const r = await fn({}, key), type = r.headers.get("content-type") || "";
    if (!type.includes("octet-stream")){ const j = await r.json().catch(() => ({})); return res.status(j.skip ? 200 : 502).json({ ok: !!j.skip }); }
    const file = Buffer.from(await r.arrayBuffer()), id = r.headers.get("x-backup-id"), want = r.headers.get("x-backup-sha256"), path = DIR + String(r.headers.get("x-backup-at")).replace(/[^0-9T]/g, "-").slice(0, 19) + ".pwbackup";
    let note = "";
    try { await put(path, file, { access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/octet-stream" }); const back = await read(get, path); if (!back || sha(back) !== want) note = "the stored copy reads back differently"; }
    catch (e){ note = "couldn't store it: " + String(e && e.message).slice(0, 120); }
    await fn({ stored: id, sha256: note ? "" : want, note }, key);
    if (note) return res.status(502).json({ ok: false });
    const old = (await all(list)).filter((b, i) => i > 0 && Date.now() - new Date(b.uploadedAt) > DAYS * 864e5).map(b => b.url);
    if (old.length) await del(old);
    return res.status(200).json({ ok: true });
  } catch (e){ return res.status(502).json({ ok: false }); }
};
