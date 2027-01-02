// Sends letter notices to devices that asked for them, tells the admin when someone asks to join or a backup is missing, and since 013
// tells people about new expenses in the trips and budgets they follow, and carries reminders. Since 015: on the morning a scheduled payment is due.
// Called by the database only (pg_cron, pw_request_access, the backup watch, wealth._tell), checked by a shared key.
// A letter notice names a category and a percentage, never an amount; people who chose "discreet" get neither, and no names or amounts in news.
// Notices are encrypted to the device. Keys live in Supabase Vault and only the service role can read them.
import webpush from "npm:web-push@3.6.7";
import { headline, quiet, langOf, type Lang, type Notice } from "./headline.ts";
import { news, type News } from "./news.ts";
import { due, type Sched } from "./due.ts";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const rpc = async (fn: string, args: unknown) => {
  const r = await fetch(`${URL_}/rest/v1/rpc/${fn}`, { method: "POST", headers: { apikey: SRK, Authorization: `Bearer ${SRK}`, "Content-Type": "application/json" }, body: JSON.stringify(args) });
  if (!r.ok) throw new Error(`${fn}: HTTP ${r.status}`);
  const t = await r.text(); return t ? JSON.parse(t) : null;
};
const LETTERS = ["weekly", "monthly", "quarterly"], NEWS = ["trip", "plan", "remind"], DUE = "due";
// notices for the person who runs the service, and where they open
const OWNER: Record<string, Record<Lang, [string, string]> & { view: string }> = {
  access: { view: "people", en: ["Someone is asking to join Phoenix", "Open to let them in or decline."], it: ["Qualcuno chiede di entrare in Phoenix", "Apri per farlo entrare o rifiutare."], pt: ["Alguém está pedindo para entrar no Phoenix", "Abra para aceitar ou recusar."] },
  message: { view: "service", en: ["New message about Phoenix", "Open to read it."], it: ["Nuovo messaggio su Phoenix", "Apri per leggerlo."], pt: ["Nova mensagem sobre o Phoenix", "Abra para ler."] },
  backup: { view: "service", en: ["Last night's backup didn't finish", "Open to see what happened."], it: ["Il backup di stanotte non è finito", "Apri per vedere cosa è successo."], pt: ["O backup desta noite não terminou", "Abra para ver o que aconteceu."] },
};
type Target = { endpoint: string; p256dh: string; auth: string; user_id: string; quiet: boolean; lang?: string; ref?: string; currency?: string; list?: Sched[] };

Deno.serve(async (req) => {
  try {
    const cfg = await rpc("pw_push_config", {});
    if (!cfg || !cfg.cron_key || req.headers.get("x-cron-key") !== cfg.cron_key) return new Response("forbidden", { status: 403 });
    const ask = await req.json().catch(() => ({})), { kind, dry } = ask;
    if (!LETTERS.includes(kind) && !OWNER[kind] && !NEWS.includes(kind) && kind !== DUE) return new Response(JSON.stringify({ error: "unknown kind" }), { status: 400 });
    webpush.setVapidDetails("mailto:gabrielschmal@gmail.com", cfg.vapid_public, cfg.vapid_private);
    const what: (News & { targets: (Target & { part?: number | null })[] }) | null = NEWS.includes(kind) ? await rpc("pw_push_news", { p: ask }) : null;
    const targets: (Target & { part?: number | null })[] = NEWS.includes(kind) ? what?.targets || [] : kind === DUE ? await rpc("pw_push_due", {}) || [] : await rpc("pw_push_targets", { p_kind: kind }) || [];
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" }), from = new Date(Date.now() - 500 * 864e5).toISOString().slice(0, 7);
    const written = new Map<string, Notice>();
    const noticeFor = async (t: Target): Promise<Notice> => {
      const lang = langOf(t.lang), key = t.user_id + lang;
      if (OWNER[kind]) { const [title, body] = OWNER[kind][lang]; return { title, body }; }
      if (t.quiet) return quiet(kind, lang);
      if (!written.has(key)) { let n = quiet(kind, lang); try { n = headline(kind, await rpc("pw_push_digest", { p_user: t.user_id, p_from: from }) || {}, today, lang); } catch (_) { /* fall back to the plain notice */ } written.set(key, n); }
      return written.get(key)!;
    };
    let told = 0; const sent: string[] = [], gone: string[] = [], failed: string[] = [];
    for (const t of targets) {
      const n = kind === DUE ? due({ list: t.list, currency: t.currency, ref: t.ref || "" }, { quiet: t.quiet, lang: langOf(t.lang) }, today) : what ? news(kind, what, { quiet: t.quiet, lang: langOf(t.lang), part: t.part }) : { ...await noticeFor(t), view: OWNER[kind] ? OWNER[kind].view : "story-" + kind }; if (!n) continue; told++; if (dry) continue;
      try {
        await webpush.sendNotification({ endpoint: t.endpoint, keys: { p256dh: t.p256dh, auth: t.auth } }, JSON.stringify({ ...n, kind }), { TTL: 60 * 60 * 24 });
        sent.push(t.endpoint);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) gone.push(t.endpoint); else failed.push(String(code || "error"));
      }
    }
    if (sent.length || gone.length) await rpc("pw_push_done", { p_sent: sent, p_gone: gone });
    return new Response(JSON.stringify({ kind, targets: targets.length, told, sent: sent.length, gone: gone.length, failed: failed.length, dry: !!dry }), { headers: { "Content-Type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: (e as Error).message }), { status: 500, headers: { "Content-Type": "application/json" } });
  }
});
