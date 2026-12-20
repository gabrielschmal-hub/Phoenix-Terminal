// Sends "your letter is ready" to devices that asked for it. Called by pg_cron only.
// The notice carries no money figures: the letter itself is written on the person's
// device from their plan. Keys live in Supabase Vault and are read through a function
// only the service role may call.
import webpush from "npm:web-push@3.6.7";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const rpc = async (fn: string, args: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status} ${await r.text()}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
};
const TEXT: Record<string, { title: string; body: string; view: string }> = {
  weekly: { title: "Your weekly letter is ready", body: "Last week, what you can spend per day, and what's coming up.", view: "overview" },
  monthly: { title: "Your monthly letter is ready", body: "How last month went, in a minute's read.", view: "overview" },
  quarterly: { title: "Your quarterly letter is ready", body: "The bigger picture of the last three months.", view: "overview" },
};

Deno.serve(async (req) => {
  try {
    const cfg = await rpc("pw_push_config", {});
    if (!cfg || req.headers.get("x-cron-key") !== cfg.cron_key) return new Response("forbidden", { status: 403 });
    const { kind, dry } = await req.json().catch(() => ({}));
    if (!TEXT[kind]) return new Response(JSON.stringify({ error: "kind must be weekly, monthly or quarterly" }), { status: 400 });
    webpush.setVapidDetails("mailto:gabrielschmal@gmail.com", cfg.vapid_public, cfg.vapid_private);
    const targets: { endpoint: string; p256dh: string; auth: string }[] = await rpc("pw_push_targets", { p_kind: kind }) || [];
    const sent: string[] = [], gone: string[] = [], failed: string[] = [];
    if (!dry) for (const t of targets) {
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, JSON.stringify({ ...TEXT[kind], kind }), { TTL: 60 * 60 * 24 });
        sent.push(t.endpoint);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.push(t.endpoint); else failed.push(String(code || (e as Error).message));
      }
    }
    if (sent.length || gone.length) await rpc("pw_push_done", { p_sent: sent, p_gone: gone });
    return new Response(JSON.stringify({ kind, targets: targets.length, sent: sent.length, gone: gone.length, failed: failed.length, dry: !!dry }), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
