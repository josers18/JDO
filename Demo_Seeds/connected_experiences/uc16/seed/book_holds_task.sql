-- Nightly refresh of the UC-16 book pending deposits (FS-UC16-BOOK-DEP-*, from seed_book_extras.sql), so every client in
-- Kim Johnson's TriageInboxFeed pool always has a mobile check deposit on hold a few days out.
-- Runs at 03:45 ET, after DAILY_TRANSACTION_GENERATOR (03:05) has flipped due holds to Posted. For run date D (ET) each row
-- becomes: made D-1 18:00-23:00, posting D+3 or D+4 09:00 (Sat/Sun moved to Mon), Pending. Times hashed from the FA Id
-- as in seed_book_extras.sql; IDs and amounts are kept. TriageInboxFeed (00:05 ET) reads deposits up to a day after arrival.
-- The task runs as SYSADMIN, which has INSERT/DELETE but not UPDATE on FINANCIAL_TRANSACTIONS, so one transaction inserts
-- the re-dated copy (DATA_DATE = this run) and deletes the older version.
-- Run: snow sql -c SFDC_DC_TECH_ARCH_jwt -f seed/book_holds_task.sql      Revert: DROP TASK (in seed/rollback_book.sh)
CREATE OR REPLACE TASK DATA_JEDAIS.FINS__PUBLIC.TASK_DAILY_UC16_BOOK_HOLDS
  WAREHOUSE = MAIN_WH_XS
  SCHEDULE = 'USING CRON 45 3 * * * America/New_York'
  COMMENT = 'UC-16: re-date FS-UC16-BOOK-DEP-* pending mobile check deposits so a hold is always a few days out (Demo_Seeds/connected_experiences/uc16/seed/book_holds_task.sql)'
AS
EXECUTE IMMEDIATE $$
DECLARE
  now_et TIMESTAMP_NTZ DEFAULT CONVERT_TIMEZONE('America/New_York', CURRENT_TIMESTAMP())::TIMESTAMP_NTZ;
  d DATE DEFAULT CONVERT_TIMEZONE('America/New_York', CURRENT_TIMESTAMP())::DATE;
BEGIN
  BEGIN TRANSACTION;
  INSERT INTO DATA_JEDAIS.FINS__PUBLIC.FINANCIAL_TRANSACTIONS
    (ACCOUNTID, TRANSACTIONID, POSTINGDATE, TRANSACTIONDATE, AMOUNT, DESCRIPTION, TRANSACTION_CATEGORY, MCC, MCC_DESCRIPTION,
     TRANSACTION_STATUS, CURRENCY, TRANSACTION_TYPE, SOURCE_TRANSACTION_TYPE, DATA_DATE, SFACCOUNTID, CONTACTID, ACCOUNT_TYPE)
  SELECT ACCOUNTID, TRANSACTIONID,
         DATEADD(hour, 9, DATEADD(day,
           CASE DAYOFWEEKISO(DATEADD(day, 3 + ABS(HASH(ACCOUNTID)) % 2, :d)) WHEN 6 THEN 2 WHEN 7 THEN 1 ELSE 0 END,
           DATEADD(day, 3 + ABS(HASH(ACCOUNTID)) % 2, :d))::TIMESTAMP_NTZ),
         DATEADD(second, ABS(HASH(ACCOUNTID)) % 18000, DATEADD(hour, 18, DATEADD(day, -1, :d)::TIMESTAMP_NTZ)),
         AMOUNT, DESCRIPTION, TRANSACTION_CATEGORY, MCC, MCC_DESCRIPTION,
         'Pending', CURRENCY, TRANSACTION_TYPE, SOURCE_TRANSACTION_TYPE, :now_et, SFACCOUNTID, CONTACTID, ACCOUNT_TYPE
  FROM DATA_JEDAIS.FINS__PUBLIC.FINANCIAL_TRANSACTIONS
  WHERE TRANSACTIONID LIKE 'FS-UC16-BOOK-DEP-%' AND DATA_DATE < :now_et;
  DELETE FROM DATA_JEDAIS.FINS__PUBLIC.FINANCIAL_TRANSACTIONS
  WHERE TRANSACTIONID LIKE 'FS-UC16-BOOK-DEP-%' AND DATA_DATE < :now_et;
  COMMIT;
END;
$$;

ALTER TASK DATA_JEDAIS.FINS__PUBLIC.TASK_DAILY_UC16_BOOK_HOLDS RESUME;
