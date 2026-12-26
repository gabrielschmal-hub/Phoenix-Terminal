/* Phoenix: terms and privacy, two-step login, passwords, and the service page for the person who runs it (ac-).
   Loaded after the main script in index.html and uses its functions. The database checks every rule again (sql/007_protection.sql). */
(() => {
const LEGAL = window.LEGAL_V = "2026-12-26";
/* When the Phoenix account and later the company exist, their name and address go here; the notice must then say who is responsible (GDPR article 13). */
const WHO = "", MAIL = "";
const css = document.createElement("style"); css.textContent = `
.ac-doc{max-width:42em;line-height:1.6} .ac-doc h3{margin:22px 0 4px;font-size:17px} .ac-doc p{margin:0 0 10px} .ac-doc ul{margin:0 0 10px;padding-left:20px} .ac-doc li{margin-bottom:6px} .ac-doc a{color:var(--accent);text-decoration:underline}
.ac-ok{display:flex;gap:12px;align-items:flex-start;margin:4px 0 14px;font-size:14.5px;line-height:1.45;min-height:40px;cursor:pointer} .ac-ok input{width:22px;height:22px;flex:none;margin:0;accent-color:var(--accent)}
.ac-code{font-size:26px!important;letter-spacing:.24em;text-align:center;font-variant-numeric:tabular-nums} .ac-qr{display:block;width:190px;height:190px;background:#fff;border-radius:16px;padding:10px;margin:6px auto 14px;box-sizing:border-box} .ac-key{font:500 13.5px/1.6 ui-monospace,Menlo,Consolas,monospace;word-break:break-all;background:var(--bg);border:1px solid var(--line);border-radius:12px;padding:12px 14px;user-select:all;-webkit-user-select:all}
.ac-steps{padding-left:22px;margin:0 0 14px;line-height:1.55} .ac-steps li{margin-bottom:10px} .ac-m{margin:0 0 16px} .ac-m .row{align-items:baseline;gap:12px} .ac-m .bar{margin-top:8px}
.pv-row .btn{white-space:nowrap;flex:none} .actions + label.f{margin-top:16px}
.sheet #aw-t{font:inherit;font-size:16px;min-height:130px}
.ad-b{display:flex;gap:6px;align-items:center;flex:none} @media (max-width:700px){ .ad-p{flex-wrap:wrap} .ad-p .ad-b:not(:empty){flex:1 0 100%;padding-left:46px;margin-top:-2px;flex-wrap:wrap} }
.ac-leg{display:flex;gap:4px 18px;flex-wrap:wrap} .ac-leg button{min-height:40px}`;
document.head.appendChild(css);
const lnk = (v, t) => `<button type="button" class="lnk" data-act="acLegal" data-v="${v}">${t}</button>`;
window.acLinks = () => `<div class="ac-leg">${lnk("privacy", "Aviso de privacidade")}${lnk("terms", "Termos de uso")}</div>`;

/* ---------- the two documents ---------- */
const mail = MAIL ? `escreva para <a href="mailto:${MAIL}">${MAIL}</a>` : `<button type="button" class="lnk" data-act="acWrite">envie uma mensagem</button>`;
const DOC = {
  privacy: ["Aviso de privacidade", `<p>Aqui está o que o Phoenix guarda sobre você, por quê, e o que você pode fazer.</p>
<h3>Quem é responsável</h3><p>${WHO || "O Phoenix está em beta e é mantido de forma particular, a partir da Itália."} Para qualquer assunto sobre seus dados, ${mail}. Você receberá a resposta por e-mail.</p>
<h3>O que é guardado, e por quê</h3><ul>
<li><b>Sua conta:</b> nome, e-mail, uma forma ilegível da sua senha, quando você entrou, e de qual aparelho e endereço de internet. É preciso para deixar você entrar e manter os outros fora.</li>
<li><b>Seu orçamento:</b> contas, valores, compras, categorias, metas e observações que você digita ou importa. É preciso para o app funcionar. Deixe de fora o que não quiser guardar, como detalhes de saúde em uma observação.</li>
<li><b>Compras do Apple Pay, se você ligar isso:</b> a loja, o valor, o nome do cartão e a hora, enviados pelo seu iPhone. Elas saem da lista de espera quando você as adiciona ao orçamento, ou depois de 60 dias.</li>
<li><b>Viagens:</b> os nomes das pessoas de uma viagem e o que cada uma pagou. Se um amigo colocou seu nome em uma viagem, foi assim que chegou até nós. Se você colocar uma foto sua em uma viagem, uma cópia menor fica guardada com ela. A cópia é feita no seu aparelho e não leva onde nem quando a foto foi tirada.</li>
<li><b>Fotos de contas,</b> só se você tirar uma: a foto é lida uma vez para montar a lista de itens e depois some. O Phoenix guarda os itens e quem os consumiu, nunca a foto. Uma conta pode mostrar parte do número de um cartão, então cubra essa parte se preferir não enviá-la.</li>
<li><b>Pedidos para entrar e mensagens:</b> o nome, o e-mail e o texto que você envia.</li>
<li><b>Registros de segurança:</b> quem recebeu acesso a um orçamento e quando. Ficam guardados por um ano.</li>
<li><b>Notificações,</b> só se você ligar: um endereço que o celular ou o navegador fornece para isso, e as viagens e os orçamentos dos quais você quer notícias. Os lembretes que você envia aos outros são excluídos depois de 30 dias.</li></ul>
<p>Em termos legais: sua conta, seu orçamento e suas viagens são usados para prestar o serviço que você pediu (GDPR, artigo 6.1.b). Os registros de segurança, os pedidos e os nomes de amigos em uma viagem se baseiam no interesse legítimo de manter um app seguro e utilizável (6.1.f). As notificações se baseiam no seu consentimento (6.1.a), que você pode retirar em Ajustes.</p>
<p>Nada é vendido, usado para publicidade nem usado para tomar decisões automáticas sobre você. Não há rastreadores nem cookies. Seu navegador guarda seu login, algumas escolhas de exibição e uma cópia do seu orçamento, para o Phoenix abrir sem conexão. Ao sair, o login e a cópia são apagados. Você pode desligar a cópia em Ajustes.</p>
<h3>Quem pode ver</h3><ul>
<li>As pessoas com quem você divide um orçamento ou uma viagem. Quem tem o link privado de uma viagem pode ver essa viagem.</li>
<li>A <b>Supabase</b> guarda os dados em Frankfurt, na Alemanha. Suas empresas em Singapura e nos Estados Unidos podem participar da operação do serviço, sob as cláusulas contratuais padrão da Comissão Europeia.</li>
<li>A <b>Vercel</b>, nos Estados Unidos, envia as páginas para o seu navegador, então vê seu endereço de internet. Também guarda cópias de segurança trancadas que não consegue abrir, e repassa a foto de uma conta ao Google sem guardá-la.</li>
<li>O <b>Google</b> lê a foto de uma conta quando você tira uma, em seus servidores na União Europeia. Ela não é usada para treinar os modelos dele.</li>
<li>Apple, Google ou Mozilla transportam as notificações, que vão criptografadas no caminho.</li>
<li>Quando você escolhe uma senha, cinco caracteres da forma embaralhada dela são comparados com a lista pública de senhas vazadas em haveibeenpwned.com. A senha em si nunca sai do seu aparelho.</li>
<li>Quem administra o Phoenix vê seu nome, seu e-mail, quando você usou o app pela última vez e quanto espaço ocupa. Essa pessoa cuida do banco de dados e tecnicamente poderia chegar ao que há nele. O app não oferece nenhuma tela com o seu dinheiro, e ela só olha se você pedir para consertar algo.</li></ul>
<h3>Por quanto tempo</h3><p>Enquanto você tiver uma conta. Quando você a exclui, seus dados somem na hora e saem dos backups em até 30 dias. Viagens e gastos removidos também somem depois de 30 dias. A foto de uma viagem some na hora quando você a troca, ou junto com sua conta. Pedidos recusados e mensagens respondidas são apagados depois de 90 dias. Se você ficar dois anos sem entrar, avisaremos antes de excluir a conta.</p>
<h3>Seus direitos</h3><p>Você pode ver, corrigir, baixar, transferir, limitar ou excluir seus dados, e se opor ao uso deles. Quase tudo está em Sua conta; para o resto, ${mail}. Você terá resposta em até um mês. Se não ficar satisfeito, pode reclamar à autoridade italiana de proteção de dados, o <a href="https://www.garanteprivacy.it" target="_blank" rel="noopener">Garante per la protezione dei dati personali</a>, ou à do lugar onde você mora.</p>
<p class="muted small">Versão de 26 de dezembro de 2026. Se algo importante mudar, o app avisa antes de valer.</p>`],
  terms: ["Termos de uso", `<p>O Phoenix é um app gratuito de orçamento, em beta e mantido de forma particular. Ao usar, você concorda com isto.</p>
<h3>Sua conta</h3><p>Você precisa ter pelo menos 18 anos. A conta é só sua: não compartilhe sua senha. Se achar que alguém entrou, troque a senha e desconecte os outros aparelhos.</p>
<h3>Não é consultoria financeira</h3><p>O app faz contas com os números que você dá. Previsões, metas e sugestões são estimativas. Não são consultoria financeira, tributária ou jurídica, e as decisões são suas. O app não pode movimentar seu dinheiro.</p>
<h3>Compartilhamento</h3><p>Quem você adiciona a um orçamento vê tudo nele. Quem tem o link de uma viagem vê essa viagem e a foto dela. Só coloque dados ou fotos de outras pessoas se elas estiverem de acordo.</p>
<h3>O que esperar</h3><p>O Phoenix está em beta e é oferecido como está. Pode ter erros, ficar fora do ar, mudar ou parar. Se for parar, você terá pelo menos 30 dias para baixar seus dados, a menos que algo fora do nosso controle impeça isso. Guarde sua própria cópia do que for importante: você pode baixar tudo em Sua conta.</p>
<h3>Uso responsável</h3><p>Não tente acessar dados de outras pessoas, sobrecarregar o app nem usá-lo para algo ilegal. Uma conta que faça isso pode ser encerrada. Cada conta tem um espaço definido, mostrado em Sua conta. Você pode sair quando quiser.</p>
<h3>Responsabilidade</h3><p>Como o app é gratuito, não respondemos por perdas causadas por confiar nos números dele ou por ele estar indisponível, até onde a lei permite. Nada aqui limita a responsabilidade por dolo ou culpa grave, nem os direitos que a lei dá a você como consumidor.</p>
<h3>Lei</h3><p>Vale a lei italiana. Se você é consumidor e mora em outro país da UE, as proteções da lei desse país continuam valendo para você.</p>
<p class="muted small">Versão de 26 de dezembro de 2026. Alguma dúvida? ${mail.replace("envie uma mensagem", "Envie uma mensagem").replace("escreva para", "Escreva para")}.</p>`] };
V26.acLegal = (id, v, e) => { if (e) e.preventDefault(); const d = DOC[v] || DOC.privacy; openSheet(`<article class="ac-doc"><h2 tabindex="-1">${d[0]}</h2>${d[1]}</article><div class="actions" style="justify-content:space-between">${v === "terms" ? lnk("privacy", "Aviso de privacidade") : lnk("terms", "Termos de uso")}<button class="btn primary" data-act="cancel">Fechar</button></div>`, null, { wide: true }); };
window.acHash = () => { const h = location.hash.slice(1); if (h !== "privacy" && h !== "terms" && h !== "write") return false; history.replaceState(null, "", location.pathname + location.search); setTimeout(() => h === "write" ? V26.acWrite() : V26.acLegal(null, h), 60); return true; };
/* a message to whoever runs the service: from an account it carries that e-mail, otherwise it asks for one */
V26.acWrite = () => { if (BACKEND === "demo") return demoOnly(); openSheet(`<h2>Envie uma mensagem</h2><p>Vai para quem administra o Phoenix. A resposta chega ${session?.email ? `em <b>${esc(session.email)}</b>` : "por e-mail"}.</p>${session?.email ? "" : `<label class="f">Seu e-mail<input id="aw-e" type="email" inputmode="email" autocomplete="email" placeholder="nome@example.com"></label>`}
  <label class="f">Mensagem<textarea id="aw-t" rows="5" maxlength="2000"></textarea></label><div class="actions"><button class="btn" data-act="cancel">Cancelar</button><button class="btn primary" data-act="acWriteGo">Enviar</button></div>`); };
V26.acWriteGo = async (id, v, e, el) => { const t = $("#aw-t").value.trim(), m = $("#aw-e")?.value.trim(); if (m != null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m)){ toast("Digite seu e-mail"); return; } if (!t){ toast("Escreva uma mensagem primeiro"); return; }
  el.disabled = true; try { const h = { apikey: SUPA.key, "Content-Type": "application/json" }; if (session) h.Authorization = "Bearer " + await freshToken(); const q = await fetch(SUPA.url + "/rest/v1/rpc/pw_message", { method: "POST", headers: h, body: JSON.stringify({ p_text: t, p_email: m || null }) }); if (!q.ok) throw new Error(said((await q.json().catch(() => ({}))).message) || "Não foi enviado. Tente de novo."); closeSheet(); toast("Enviado"); } catch (x){ el.disabled = false; toast(rpcMsg(x)); } };
/* asked once per version: accounts made before the terms existed, by e-mail link, or when they change. The person who wrote them isn't asked. */
window.acAsk = async () => {
  if (!canRpc() || !S.me || S.me.admin || !("accepted" in S.me) || (S.me.accepted || "") >= LEGAL) return;
  if (S.termsOk){ S.termsOk = false; try { await rpc("pw_accept", { p_version: LEGAL }); S.me.accepted = LEGAL; return; } catch (_) {} }
  openSheet(`<h2>${S.me.accepted ? "Os termos mudaram" : "Antes de continuar"}</h2><p>Duas páginas curtas explicam o que é o Phoenix e o que ele guarda sobre você.</p>${acLinks()}<label class="ac-ok" style="margin-top:14px"><input type="checkbox" id="ac-y"><span>Tenho 18 anos ou mais e aceito os termos de uso.</span></label><div class="actions"><button class="btn ghost" data-act="signout" style="margin-right:auto">Sair</button><button class="btn primary" data-act="acYes">Continuar</button></div>`);
};
V26.acYes = async () => { if (!$("#ac-y").checked){ toast("Marque a caixa para continuar"); return; } try { await rpc("pw_accept", { p_version: LEGAL }); S.me.accepted = LEGAL; closeSheet(); } catch (e){ toast(rpcMsg(e)); } };

/* ---------- passwords ---------- */
window.pwProblem = async (pw, email) => {
  if (pw.length < 10) return "Use pelo menos 10 caracteres. Três ou quatro palavras aleatórias funcionam bem.";
  const low = pw.toLowerCase(), who = (email || "").toLowerCase().split("@")[0]; if (who.length > 3 && low.includes(who) || /^(.)\1+$/.test(pw) || /phoenix ?wealth/.test(low)) return "É fácil demais de adivinhar. Escolha outra.";
  try {   // only the first five characters of the scrambled password are sent; if the list can't be reached, carry on
    const h = [...new Uint8Array(await crypto.subtle.digest("SHA-1", new TextEncoder().encode(pw)))].map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase(), c = new AbortController(), t = setTimeout(() => c.abort(), 4000);
    const ask = headers => fetch("https://api.pwnedpasswords.com/range/" + h.slice(0, 5), { headers, signal: c.signal, referrerPolicy: "no-referrer" });
    const r = await ask({ "Add-Padding": "true" }).catch(e => { if (c.signal.aborted) throw e; return ask({}); }), x = r.ok ? await r.text() : ""; clearTimeout(t);   // the padding header hides the size of the answer; if a browser may not send it, ask without
    if (x.split("\n").some(l => { const [s, n] = l.trim().split(":"); return s === h.slice(5) && Number(n) > 0; })) return "Esta senha já apareceu em um vazamento de dados. Escolha outra.";
  } catch (_) {}
  return "";
};

/* ---------- two-step login ---------- */
const factors = async () => ((await supaAuth("user", null, "GET", await freshToken())).factors || []).filter(f => f.factor_type === "totp");
const verify = async (fid, code) => { const t = await freshToken(), c = await supaAuth(`factors/${fid}/challenge`, {}, "POST", t); acceptSession(await supaAuth(`factors/${fid}/verify`, { challenge_id: c.id, code }, "POST", t)); };
const sixOf = el => (el?.value || "").replace(/\D/g, "").slice(0, 6), codeMsg = e => /invalid|expired|code/i.test(e.message) ? "O código não está certo. Espere o próximo e tente de novo." : said(e.message);
window.acCodeView = () => `<div class="panel">${S.authMsg ? `<div class="banner" role="alert" style="background:var(--redBg);border-color:transparent">${esc(S.authMsg)}</div>` : ""}
  <label class="f">Código do seu app autenticador<input id="ac-c" class="ac-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"></label>
  <div class="actions" style="justify-content:stretch"><button class="btn primary" style="flex:1;min-height:48px" data-act="acCode" ${S.authBusy ? "disabled" : ""}>${S.authBusy ? "Um momento…" : "Continuar"}</button></div>
  <p class="au-sw">Perdeu os códigos? <button class="lnk" data-act="acWrite">Envie uma mensagem</button> para redefini-los, ou <button class="lnk" data-act="signout">use outra conta</button>.</p></div>`;
V26.acCode = async () => {
  const c = sixOf($("#ac-c")); if (c.length < 6 || S.authBusy) return; S.authBusy = true; S.authMsg = ""; render();
  try { let last; const fs = (await factors()).filter(f => f.status === "verified"); if (!fs.length) throw new Error("A verificação em duas etapas não está ligada nesta conta. Entre de novo."); for (const f of fs){ try { await verify(f.id, c); last = null; break; } catch (e){ last = e; } } if (last) throw last; }
  catch (e){ S.authBusy = false; S.authMsg = codeMsg(e); render(); $("#ac-c")?.focus(); return; }
  S.authBusy = false; S.needCode = false; S.mode = "loading"; render();
  try { if (dirty.size && S.prevUid === session.uid) await flush(); await supaLoad(); S.prevUid = null; S.mode = "cloud"; render(); acAsk(); } catch (e){ S.mode = e.status === 401 || !session ? "auth" : "unreachable"; render(); }
};
document.addEventListener("input", e => { if (e.target.id === "ac-c" && sixOf(e.target).length === 6) V26.acCode(); if (e.target.id === "ac-n" && sixOf(e.target).length === 6) V26.acOnOk(); });
V26.acOn = async () => {
  if (!canRpc()) return demoOnly();
  try {
    const t = await freshToken(), all = await factors(); for (const f of all) if (f.status !== "verified") await supaAuth("factors/" + f.id, null, "DELETE", t).catch(() => {});
    const f = await supaAuth("factors", { factor_type: "totp", friendly_name: "Phoenix " + new Date().toISOString().slice(0, 16), issuer: "Phoenix" }, "POST", t); S.fid = f.id;
    const q = f.totp.qr_code || "", src = q.startsWith("data:") ? q : "data:image/svg+xml;utf8," + encodeURIComponent(q);
    openSheet(`<h2>${all.some(x => x.status === "verified") ? "Adicionar um segundo aparelho" : "Ligar a verificação em duas etapas"}</h2><ol class="ac-steps"><li>Abra um app autenticador. No iPhone, o app Senhas faz isso. Google Authenticator e 1Password também servem.</li><li>Adicione o Phoenix: <a class="btn sm" href="${esc(f.totp.uri)}" style="margin:6px 0;display:inline-flex">Adicionar neste aparelho</a> ou escaneie isto com outro.</li></ol>
      <img class="ac-qr" alt="Código quadrado para escanear com um app autenticador" src="${esc(src)}"><details style="margin-bottom:14px"><summary class="muted small" style="min-height:32px;cursor:pointer">Digitar em vez disso</summary><div class="ac-key">${esc(f.totp.secret)}</div></details>
      <label class="f">Agora digite os 6 números que ele mostra<input id="ac-n" class="ac-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="000000"></label>
      <div class="actions"><button class="btn" data-act="cancel">Agora não</button><button class="btn primary" data-act="acOnOk">Ligar</button></div>`);
  } catch (e){ toast(rpcMsg(e)); }
};
V26.acOnOk = async () => { const c = sixOf($("#ac-n")); if (c.length < 6){ toast("Digite os 6 números"); return; } if (V26.acOnOk.busy) return; V26.acOnOk.busy = 1;
  try { await verify(S.fid, c); const n = (await factors()).filter(f => f.status === "verified").length; if (S.me) S.me.codes = n;
    openSheet(`<h2>${n > 1 ? "Segundo aparelho adicionado" : "A verificação em duas etapas está ligada"}</h2><p>A partir de agora, para entrar é preciso a senha e um código. Seus outros aparelhos foram desconectados.</p>${n > 1 ? "" : `<p><b>Se você perder este celular,</b> perde os códigos. Adicione-os agora em um segundo aparelho, ou envie uma mensagem depois para redefini-los.</p>`}<div class="actions">${n > 1 ? "" : `<button class="btn" data-act="acOn">Adicionar um segundo aparelho</button>`}<button class="btn primary" data-act="cancel">Pronto</button></div>`); }
  catch (e){ toast(codeMsg(e)); const i = $("#ac-n"); if (i){ i.value = ""; i.focus(); } } finally { V26.acOnOk.busy = 0; } };
V26.acOff = async () => { if (!confirm("Desligar a verificação em duas etapas? Só a senha vai abrir seu orçamento.")) return; try { const t = await freshToken(); for (const f of await factors()) await supaAuth("factors/" + f.id, null, "DELETE", t); if (S.me) S.me.codes = 0; toast("A verificação em duas etapas está desligada"); V26.meOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.acOut = async () => { if (!canRpc()) return demoOnly(); if (!confirm("Desconectar todos os outros celulares e computadores?")) return; try { await supaAuth("logout?scope=others", {}, "POST", await freshToken()); toast("Seus outros aparelhos foram desconectados"); } catch (e){ toast(rpcMsg(e)); } };
window.acMe = () => { const n = S.me?.codes || 0; return `<h3 style="margin-top:20px">Login</h3>
  <div class="pv-row"><span><b>Verificação em duas etapas</b><span class="muted small"> · ${n ? `ligada${n > 1 ? `, ${n} aparelhos` : ""}` : "pede também um código do seu celular"}</span></span>${n ? `<span class="row" style="gap:8px">${n < 2 ? `<button class="btn sm" data-act="acOn">Adicionar aparelho</button>` : ""}<button class="btn sm ghost" data-act="acOff">Desligar</button></span>` : `<button class="btn sm primary" data-act="acOn">Ligar</button>`}</div>
  <div class="pv-row"><span><b>Perdeu um celular?</b><span class="muted small"> · desconecte todos os outros</span></span><button class="btn sm" data-act="acOut">Desconectar outros</button></div>`; };

/* ---------- space: what you use of what you have ---------- */
const mbs = n => { const m = n / 1048576; return m >= 10 ? String(Math.round(m)) : m < .05 ? "menos de 0,1" : m.toLocaleString(locale(), { maximumFractionDigits: 1 }); };
const barCol = p => `var(${p >= 100 ? "--red" : p >= 80 ? "--brand" : "--accent"})`;
window.acSpace = () => { const demo = !canRpc(), u = demo ? 130000 : S.me?.used, m = demo ? 5242880 : S.me?.space; if (u == null || !m) return ""; const p = u / m * 100;
  return `<h3 style="margin-top:20px">Seu espaço</h3><div class="ac-m"><div class="row between"><span>${mbs(u)} MB usados</span><b>${mbs(m)} MB</b></div><div class="bar" role="img" aria-label="${Math.round(p)}% usado"><i style="width:${Math.min(100, Math.max(1.5, p)).toFixed(1)}%;background:${barCol(p)}"></i></div>
  <p class="muted small" style="margin:8px 0 0">${p >= 100 ? "Está cheio, então nada novo pode ser salvo. Exclua orçamentos ou viagens antigas, ou " + mail + " para pedir mais." : p >= 80 ? "Quase cheio. Exclua orçamentos ou viagens antigas, ou " + mail + " para pedir mais." : "Conta os orçamentos que são seus e as viagens que você criou. Três anos de compras ocupam cerca de 0,1 MB; a foto de uma viagem, cerca de 0,2 MB."}</p></div>`; };
window.acFull = () => { if (S.fullTold && Date.now() - S.fullTold < 6e5) return; S.fullTold = Date.now(); const own = !S.plan || S.plan.role === "owner";
  openSheet(`<h2>${own ? "Seu espaço está cheio" : "O espaço deste orçamento está cheio"}</h2><p>Suas últimas alterações estão nesta tela, mas não foram salvas. ${own ? "Exclua um orçamento ou uma viagem antiga, ou remova compras de que não precisa, e elas serão salvas sozinhas." : "O dono deste orçamento precisa liberar espaço, e aí elas serão salvas sozinhas."}</p><div class="actions">${own ? `<button class="btn" data-act="acWrite">Pedir mais</button><button class="btn primary" data-act="meOpen">Ver meu espaço</button>` : `<button class="btn primary" data-act="cancel">OK</button>`}</div>`); };

/* ---------- the service page: how full it is, how the backups are doing ---------- */
const kb = n => n > 1048576 ? (n / 1048576).toLocaleString(locale(), { maximumFractionDigits: n > 104857600 ? 0 : 1 }) + " MB" : Math.max(1, Math.round(n / 1024)) + " KB";
const when = d => { const x = new Date(d); return `${dateLabel(new Date(x - x.getTimezoneOffset() * 6e4).toISOString().slice(0, 10))}, ${x.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`; };
const b64 = b => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }, un64 = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
V26.svOpen = async () => {
  let D; try { D = await rpc("pw_admin_status", {}); } catch (e){ toast(rpcMsg(e)); return; } S.sv = D; if (S.me) S.me.messages = (D.messages || []).length;
  const pc = D.db / D.db_max * 100, late = D.key && (!D.good || Date.now() - new Date(D.good) > 30 * 36e5) && Date.now() - new Date(D.key.at) > 30 * 36e5, bad = (D.runs || []).find(r => r.note);
  openSheet(`<h2>Serviço</h2>
    <div class="ac-m"><div class="row between"><b>Banco de dados</b><span>${kb(D.db)} de 500 MB</span></div><div class="bar" role="img" aria-label="${pc.toFixed(0)}% cheio"><i style="width:${Math.max(1, pc).toFixed(1)}%;background:var(${pc > 80 ? "--red" : pc > 60 ? "--brand" : "--accent"})"></i></div></div>
    <div class="pv-row" style="margin-bottom:12px"><span><b>${D.mb_each} MB por pessoa</b><span class="muted small"> · lugar para ${Math.floor(D.db_max / 1048576 / D.mb_each)} pessoas se todas enchessem</span></span><button class="btn sm" data-act="svSpace" data-v="${D.mb_each}">Variação</button></div>
    <p>${D.people} ${D.people === 1 ? "pessoa" : "pessoas"}, ${D.active} ativas nos últimos 30 dias. ${D.plans} ${D.plans === 1 ? "orçamento" : "orçamentos"} e ${D.trips} ${D.trips === 1 ? "viagem" : "viagens"}.${D.others ? ` ${D.others === 1 ? `${D.others} conta antiga` : `${D.others} contas antigas`} sem acesso.` : ""}</p>
    <p class="muted small">O tráfego mensal não aparece aqui. A Supabase mostra em Usage; o plano gratuito inclui 5 GB para todos os seus projetos juntos.</p>
    ${(D.messages || []).length ? `<h3 style="margin-top:20px">Mensagens</h3>${D.messages.map(m => `<div class="td"><p><span class="muted small">${esc(m.email)}, ${esc(when(m.at))}</span><br><span style="white-space:pre-wrap;overflow-wrap:anywhere">${esc(m.body)}</span></p><div class="row" style="gap:8px"><a class="btn sm primary" href="mailto:${encodeURIComponent(m.email)}?subject=Phoenix">Responder</a><button class="btn sm" data-act="svDone" data-id="${esc(m.id)}">Pronto</button></div></div>`).join("")}` : ""}
    <h3 style="margin-top:20px">Backups</h3>
    ${!D.key ? `<p>Uma cópia criptografada de tudo, toda noite, fora do banco de dados. Só a sua chave abre, então ninguém mais consegue ler.</p><div class="actions" style="justify-content:flex-start"><button class="btn primary" data-act="svKey">Configurar backups</button></div>`
    : `${late ? `<div class="banner" role="alert" style="background:var(--redBg);border-color:transparent">Falta a cópia da última noite.${bad ? ` ${esc(bad.note)}.` : ""}</div>` : ""}<p>${D.good ? `Última cópia boa: <b>${esc(when(D.good))}</b>${D.runs?.[0]?.bytes ? `, ${kb(D.runs.find(r => r.stored_at)?.bytes || 0)}` : ""}. ${D.kept} ${D.kept === 1 ? "cópia" : "cópias"} dos últimos 30 dias.` : "A primeira cópia é feita hoje à noite."}</p>
      <p class="muted small">Cada cópia é aberta, recolocada em tabelas vazias e comparada linha por linha antes de valer como boa. Ela abre com a sua chave ${esc(D.key.print.slice(0, 4) + " " + D.key.print.slice(4))}.</p>
      <div class="actions" style="justify-content:flex-start"><button class="btn" data-act="svNow">${D.good ? "Testar uma agora" : "Fazer a primeira agora"}</button>${D.good ? `<button class="btn" data-act="svTest">Conferir com minha chave</button><button class="btn" data-act="svSave">Salvar uma cópia aqui</button>` : ""}<button class="btn ghost" data-act="svKey">Nova chave</button></div>`}
    <div class="actions"><button class="btn" data-act="cancel">Fechar</button></div>`);
};
V26.svDone = async id => { try { await rpc("pw_admin_done", { p_id: id }); V26.svOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.svSpace = (id, v) => promptSheet("Espaço por pessoa", "MB por pessoa (o banco de dados todo tem 500)", v, async n => { const m = Math.round(Number(String(n).replace(",", "."))); if (!(m >= 1 && m <= 500)){ toast("Escolha entre 1 e 500 MB"); return V26.svOpen(); } try { await rpc("pw_admin_space", { p_mb: m }); } catch (e){ toast(rpcMsg(e)); } V26.svOpen(); });
V26.adSpace = (id, v) => promptSheet(`Espaço para ${id}`, "MB para esta pessoa (0 dá a quantidade normal)", v, async n => { const m = Math.round(Number(String(n).replace(",", "."))); if (!(m >= 0 && m <= 500)){ toast("Escolha entre 0 e 500 MB"); return V26.adOpen(); } try { await rpc("pw_admin_set", { p_email: id, p_action: "mb:" + m }); toast("Salvo"); } catch (e){ toast(rpcMsg(e)); } V26.adOpen(); });
window.adUse = p => p.used == null ? "" : `, ${mbs(p.used)} de ${p.space} MB`;
V26.svKey = async () => {
  if (S.sv?.key && !confirm("Criar uma nova chave? Guarde também a antiga: ela ainda abre as cópias feitas até agora.")) return;
  const kp = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]), j = await crypto.subtle.exportKey("jwk", kp.privateKey), raw = new Uint8Array([...un64(j.d), ...un64(j.x), ...un64(j.y)]);
  const print = [...new Uint8Array(await crypto.subtle.digest("SHA-256", raw.slice(32)))].slice(0, 4).map(x => x.toString(16).padStart(2, "0")).join("").toUpperCase(); S.newKey = { text: "PWK1-" + b64(raw), pub: { kty: "EC", crv: "P-256", x: j.x, y: j.y }, print };
  openSheet(`<h2>A chave dos seus backups</h2><p>Ela abre seus backups, e nada mais abre. Foi criada neste aparelho e não é enviada para lugar nenhum. <b>Se você a perder, ninguém consegue abri-los.</b></p><div class="ac-key" id="sv-k">${S.newKey.text}</div>
    <div class="actions" style="justify-content:flex-start"><button class="btn" data-act="svCopy">Copiar</button><button class="btn" data-act="svFile">Salvar como arquivo</button></div>
    <label class="f">Guarde no seu gerenciador de senhas. Depois cole aqui de novo, para ter certeza<input id="sv-p" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="PWK1-…"></label>
    <div class="actions"><button class="btn" data-act="cancel">Cancelar</button><button class="btn primary" data-act="svKeyOk">Usar esta chave</button></div>`);
};
V26.svCopy = async () => { try { await navigator.clipboard.writeText(S.newKey.text); toast("Copiado"); } catch (_) { toast("Selecione a chave e copie"); } };
const save = (name, body) => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([body])); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
V26.svFile = () => save(`Chave dos backups do Phoenix ${S.newKey.print}.txt`, `Chave dos backups do Phoenix ${S.newKey.print}, criada em ${today()}
Abre as cópias de backup criptografadas. Mantenha em segredo e não perca.

${S.newKey.text}
`);
V26.svKeyOk = async () => { if ($("#sv-p").value.replace(/\s/g, "") !== S.newKey.text){ toast("Não é a mesma chave. Cole de onde você a guardou."); return; } try { await rpc("pw_backup_key_set", { p_pub: S.newKey.pub, p_print: S.newKey.print }); S.newKey = null; toast("Os backups estão configurados"); V26.svOpen(); } catch (e){ toast(rpcMsg(e)); } };
V26.svNow = async (id, v, e, el) => { if (el) { el.disabled = true; el.textContent = "Criando…"; } const was = S.sv?.good; let ok = false, none = false; try { const r = await fetch("api/backup"); ok = r.ok; none = r.status === 503; } catch (_) {} await V26.svOpen(); toast(none ? "O armazenamento dos backups ainda não existe. Ele precisa ser criado antes na Vercel." : !ok ? "Não funcionou. Tente de novo em alguns minutos." : S.sv.good === was ? "A cópia de hoje já existe" : "Cópia feita e conferida"); };
const latest = async () => { const r = await fetch("api/backup?latest=1", { headers: { Authorization: "Bearer " + await freshToken() } }); if (!r.ok) throw new Error(r.status === 404 ? "Ainda não há cópia" : "Não foi possível obter a cópia. Tente mais tarde."); return new Uint8Array(await r.arrayBuffer()); };
const part = f => { if (new TextDecoder().decode(f.slice(0, 4)) !== "PWB1") throw new Error("Isso não é um backup do Phoenix"); const n = new DataView(f.buffer, f.byteOffset).getUint32(4), head = f.slice(8, 8 + n); return { head, about: JSON.parse(new TextDecoder().decode(head)), body: f.slice(8 + n) }; };
/* same steps as supabase/functions/wealth-backup/seal.ts */
window.acUnlock = async (file, keyText) => {
  const m = keyText.replace(/\s+/g, "").match(/PWK1-([A-Za-z0-9_-]{128})/); if (!m) throw new Error("Isso não é uma chave de backup"); const raw = un64(m[1]), [d, x, y] = [0, 32, 64].map(i => b64(raw.slice(i, i + 32))), { head, about, body } = part(file), C = { name: "ECDH", namedCurve: "P-256" };
  const priv = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d, x, y }, C, false, ["deriveBits"]), pub = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", ...about.epk }, C, false, []);
  const k = await crypto.subtle.importKey("raw", await crypto.subtle.deriveBits({ name: "ECDH", public: pub }, priv, 256), "HKDF", false, ["deriveKey"]), key = await crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: un64(about.salt), info: new TextEncoder().encode("phoenix-wealth-backup") }, k, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  let z; try { z = await crypto.subtle.decrypt({ name: "AES-GCM", iv: un64(about.iv), additionalData: head }, key, body); } catch (_) { throw new Error("Esta chave não abre esta cópia"); }
  return { about, data: JSON.parse(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"))).text()) };
};
V26.svTest = () => openSheet(`<h2>Confira com a sua chave</h2><p>Isto pega a cópia mais recente e abre aqui, neste aparelho, para provar que a chave funciona.</p><label class="f">A chave dos seus backups<input id="sv-t" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="PWK1-…"></label><div id="sv-r" role="status"></div><div class="actions"><button class="btn" data-act="svOpen">Voltar</button><button class="btn primary" data-act="svTestGo">Abrir a cópia</button></div>`);
V26.svTestGo = async () => { const out = $("#sv-r"); out.innerHTML = `<p class="muted">Abrindo…</p>`; try { const { data } = await acUnlock(await latest(), $("#sv-t").value), T = data.tables, tx = T["wealth.docs"].filter(d => d.doc_id.startsWith("tx-")).reduce((n, d) => n + (d.body.list || []).length, 0); $("#sv-t").value = "";
    out.innerHTML = `<div class="banner gold"><span><b>Sua chave funciona.</b> A cópia (${esc(when(data.at))}) tem ${T["auth.users"].length} contas, ${T["wealth.plans"].length} ${T["wealth.plans"].length === 1 ? "orçamento" : "orçamentos"}, ${tx.toLocaleString(locale())} transações e ${T["wealth.trips"].length} ${T["wealth.trips"].length === 1 ? "viagem" : "viagens"}.</span></div>`; }
  catch (e){ out.innerHTML = `<div class="banner" style="background:var(--redBg);border-color:transparent">${esc(rpcMsg(e))}.</div>`; } };
V26.svSave = async () => { try { const f = await latest(); save(`Phoenix ${part(f).about.at.slice(0, 10)}.pwbackup`, f); } catch (e){ toast(rpcMsg(e)); } };
V26.adCodes = async id => { if (!confirm(`Redefinir a verificação em duas etapas de ${id}? Faça isso só se tiver certeza de que é mesmo essa pessoa pedindo. Ela vai entrar só com a senha.`)) return; try { await rpc("pw_admin_set", { p_email: id, p_action: "codes_off" }); toast("Redefinida. A pessoa pode entrar com a senha."); V26.adOpen(); } catch (e){ toast(rpcMsg(e)); } };
})();
