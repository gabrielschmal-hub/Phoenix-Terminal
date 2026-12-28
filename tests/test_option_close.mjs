// node --experimental-strip-types tests/test_option_close.mjs
import assert from "node:assert/strict";
import { chainRows, nearQuoted, price, ivFrom, gamma, forward } from "../supabase/functions/option_close/rows.ts";
const S = 100, ts = Date.parse("2026-12-28T21:00:00Z") / 1000, E = Date.parse("2027-02-19T00:00:00Z") / 1000, T = ((E + 21 * 3600 - ts) / 86400) / 365;
const mk = (iv, quoted, vendor = iv) => { const calls = [], puts = []; for (let K = 70; K <= 130; K += 5) for (const [cp, l] of [["C", calls], ["P", puts]]) { const p = price(S, K, T, iv, cp);
  l.push({ strike: K, openInterest: 500, impliedVolatility: vendor, bid: quoted ? p - 0.02 : 0, ask: quoted ? p + 0.02 : 0, lastPrice: p, lastTradeDate: ts - 3600 }); } return [{ expirationDate: E, calls, puts }]; };
let r = chainRows(mk(0.3, true), S, ts);
assert.equal(r.length, 26); assert.equal(nearQuoted(r, S, ts), 1); assert.ok(r.every((x) => Math.abs(x[4] - 0.3) < 0.002));
assert.ok(Math.abs(r.find((x) => x[1] === "C" && x[2] === 100)[5] - gamma(S, 100, T, 0.3)) < 1e-5);
r = chainRows(mk(0.3, false, 0.0625), S, ts);                         // overnight: no quotes, placeholder vol -> the vol of the last trades, and it says "not quoted"
assert.equal(nearQuoted(r, S, ts), 0); assert.ok(r.every((x) => Math.abs(x[4] - 0.3) < 0.02 && x[6] === 0 && x[7] === 0));
r = chainRows(mk(0.3, true, 0.9), S, ts);                               // quotes fine but the vendor's vol is wrong -> the mid price decides
assert.deepEqual(r.filter((x) => Math.abs(x[4] - 0.3) > 0.012).map((x) => x.join()), []);
// interest and dividends: options priced off a forward 1% above the spot still give the true vol, the same for the call and the put
const Fw = 101, carry = mk(0.3, true, 0); for (const [l, cp] of [[carry[0].calls, "C"], [carry[0].puts, "P"]]) for (const c of l) { const p = price(Fw, c.strike, T, 0.3, cp); c.bid = p - 0.01; c.ask = p + 0.01; }
r = chainRows(carry, S, ts); assert.ok(r.every((x) => Math.abs(x[4] - 0.3) < 0.002));
// real closing-hour quotes of 28 Dec against IBKR's own vols (JPM .252, COST .197, IBM .370)
for (const [S1, K, c, p, want] of [[311.28, 310, 12.675, 11.125, 0.252], [1054.89, 1050, 37.175, 26.15, 0.1974], [281.61, 280, 16.825, 14.85, 0.3701]]) {
  const e1 = [{ expirationDate: E, calls: [K, K + 1e-6].map((k) => ({ strike: k, openInterest: 9, bid: c, ask: c })), puts: [K, K + 1e-6].map((k) => ({ strike: k, openInterest: 9, bid: p, ask: p })) }];
  const v = chainRows(e1, S1, Date.parse("2026-12-28T18:17:00Z") / 1000)[0][4]; assert.ok(Math.abs(v - want) < 0.006, `${S1}: ${v} vs ${want}`); }
const z = mk(0.3, true); z[0].calls[0].openInterest = 0; assert.equal(chainRows(z, S, ts).length, 25);
assert.equal(ivFrom(100, 90, T, 9, "C"), 0);
console.log("option_close rows: ok");
