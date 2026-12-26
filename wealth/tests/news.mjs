// What a notification about a new expense or a reminder says.  node --experimental-strip-types tests/news.mjs
import { news } from "../supabase/functions/wealth-letters-push/news.ts";
let n = 0, bad = 0; const sp = s => s.replace(/[\u00a0\u202f]/g, " "), is = (l, a, b) => { n++; if (sp(a) !== b){ bad++; console.log("FAIL", l, "\n  got  ", sp(a), "\n  want ", b); } };
const T = { name: "Utrecht", who: "Marta", payer: "Marta", same: true, item: "expense", what: "Dinner", amount: 8600, currency: "EUR", bill: false, ref: "r" }, en = { quiet: false, lang: "en", part: 2150 };
is("trip", news("trip", T, en).body, "Marta added “Dinner”, €86.00. Your part is €21.50."); is("title", news("trip", T, en).title, "Utrecht"); is("opens the trip", news("trip", T, en).view, "trip/r");
is("not in it", news("trip", T, { ...en, part: 0 }).body, "Marta added “Dinner”, €86.00. It's not for you.");
is("someone else paid", news("trip", { ...T, same: false, payer: "Luca" }, en).body, "Marta added “Dinner”, €86.00, paid by Luca. Your part is €21.50.");
is("bill", news("trip", { ...T, bill: true }, en).body, "Marta added “Dinner”, €86.00. Open it and tap what you had.");
is("payment", news("trip", { ...T, item: "payment", to: "Gabriel" }, en).body, "Marta paid Gabriel €86.00.");
is("discreet", news("trip", T, { ...en, quiet: true }).body, "There's something new. Open to see it.");
is("it", news("trip", T, { ...en, lang: "it" }).body, "Marta ha aggiunto “Dinner”, 86,00 €. La tua parte è 21,50 €."); is("pt", news("trip", T, { ...en, lang: "pt" }).body, "Marta adicionou “Dinner”, € 86,00. Sua parte é € 21,50.");
const P = { name: "Casa", who: "Bea", what: "Esselunga", amount: 4500, currency: "EUR", n: 1, ref: "p" };
is("budget", news("plan", P, en).body, "Bea added Esselunga, €45.00."); is("budget, no shop", news("plan", { ...P, what: "" }, en).body, "Bea added a purchase of €45.00."); is("three", news("plan", { ...P, n: 3 }, en).body, "Bea added 3 purchases."); is("opens the list", news("plan", P, en).view, "budgets");
const R = { on: "trip", name: "Utrecht", who: "Gabriel", text: "Add what you paid", ref: "r" }; is("reminder", news("remind", R, { quiet: true, lang: "it" }).title + " | " + news("remind", R, en).body, "Gabriel, Utrecht | Add what you paid"); is("reminder opens the trip", news("remind", R, en).view, "trip/r"); is("budget reminder", news("remind", { ...R, on: "plan" }, en).view, "budgets");
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0);
