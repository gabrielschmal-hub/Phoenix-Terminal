// Opens a locked copy and writes what's needed to put it back.
//   node --experimental-strip-types tools/open_backup.mjs copy.pwbackup key.txt out        → out.json (everything) and out.sql (puts it back)
// out.sql is for an EMPTY Phoenix Wealth database: run every sql/ script in order first, then out.sql as the postgres user. Delete both files afterwards.
import { readFileSync, writeFileSync } from "node:fs";
import { open } from "../supabase/functions/wealth-backup/seal.ts";
const [file, key, out] = process.argv.slice(2);
const { about, text } = await open(new Uint8Array(readFileSync(file)), readFileSync(key, "utf8")), d = JSON.parse(text), tag = "$pw" + Date.now() + "$";
writeFileSync(out + ".json", text, { mode: 0o600 });
let sql = "begin;\nset local session_replication_role = replica;\n";   // rows go in as they were: no triggers, no order to worry about
for (const [t, rows] of Object.entries(d.tables)) sql += `create temp table r on commit drop as select ${tag}${JSON.stringify(rows)}${tag}::jsonb j;
do $do$ declare c text; begin
  select string_agg(quote_ident(attname), ',' order by attnum) into c from pg_attribute where attrelid = '${t}'::regclass and attnum > 0 and not attisdropped and attgenerated = '';
  execute 'delete from ${t}'; execute format('insert into ${t} (%s) overriding system value select %s from pg_temp.r, jsonb_populate_recordset(null::${t}, r.j)', c, c);
end $do$; drop table pg_temp.r;\n`;
writeFileSync(out + ".sql", sql + "commit;\n", { mode: 0o600 });
console.log(`Opened the copy from ${about.at}: ${Object.entries(about.counts).filter(([, n]) => n).map(([t, n]) => `${t} ${n}`).join(", ")}`);
