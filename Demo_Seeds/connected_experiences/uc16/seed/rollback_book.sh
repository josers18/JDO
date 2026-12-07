#!/usr/bin/env bash
# Removes the UC-16 book seed (seed_book.py + seed_book_extras.sql + book_holds_task.sql): the nightly hold task,
# FS-UC16-BOOK-* transactions (on the seeded and the
# 319 pre-existing checking accounts; the pre-existing accounts and their other history stay) and the Snowflake
# rows tagged LOADED_AT 2026-12-03, then the
# uc16:* debit cards and financial accounts in jdo-oe0sdd. Cards go first (they look up the FAs).
set -euo pipefail
ORG=jdo-oe0sdd
T=DATA_JEDAIS.FINS__PUBLIC
W=$(mktemp -d)

# Drop the nightly hold refresh (book_holds_task.sql) first so it can't run mid-rollback.
snow sql -c SFDC_DC_TECH_ARCH_jwt -q "DROP TASK IF EXISTS $T.TASK_DAILY_UC16_BOOK_HOLDS"

snow sql -c SFDC_DC_TECH_ARCH_jwt -q "BEGIN;
DELETE FROM $T.FINANCIAL_TRANSACTIONS WHERE TRANSACTIONID LIKE 'FS-UC16-BOOK-%';
DELETE FROM $T.FINANCIAL_TRANSACTIONS WHERE ACCOUNTID IN (SELECT ACCOUNTID FROM $T.FINANCIAL_TRANSACTION_ACCOUNTS WHERE LOADED_AT = '2026-12-03 00:00:00');
DELETE FROM $T.FINANCIAL_TRANSACTION_ACCOUNTS WHERE LOADED_AT = '2026-12-03 00:00:00';
COMMIT;"

for OBJ in FinServ__Card__c FinServ__FinancialAccount__c; do
  sf data export bulk -q "SELECT Id FROM $OBJ WHERE External_ID__c LIKE 'uc16:%'" --output-file "$W/$OBJ.csv" \
    --result-format csv --line-ending LF -w 10 -o $ORG
  sf data delete bulk -s $OBJ -f "$W/$OBJ.csv" --line-ending LF -w 30 -o $ORG
done
