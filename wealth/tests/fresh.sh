# A clean local test database "w5" (never the live one). Run as the postgres user, from the wealth folder.
psql -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname='w5'" >/dev/null; dropdb --if-exists w5; createdb w5; psql -q -d w5 -f tests/stub.sql 2>&1 | grep -v "already exists"
for f in 001_wealth 002_members_push 003_letter_notifications 004_people 005_sync 006_trips 007_protection 008_invites 009_pay 010_trip_photos 011_name 012_lang 013_bills_news 014_pay_test 015_due 016_doors; do sed '/create extension.*pg_net/Id' sql/$f.sql | psql -q -d w5 -v ON_ERROR_STOP=1 2>&1 | grep -i error; done
psql -q -d w5 -c "grant usage on schema public to anon, authenticated"
