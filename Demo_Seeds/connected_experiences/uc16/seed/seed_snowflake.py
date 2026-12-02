"""UC-16 triage seed, Snowflake side: master rows + history for the 6 FAs from seed_crm.apex.

Writes seed_snowflake.sql (idempotent: deletes then re-inserts only these 6 ACCOUNTIDs).
History comes from the production generator (scripts/snowflake_transactions/gen_core.py),
2026-07-24 .. today, exactly like the cross-sell backfill (runbook step 7). Scenario rows are
added on top with fixed 'FS-UC16-*' ids:
  Maureen: card spend on her debit card in the 3 days before the missing-card text.
  Erin:    a pending mobile check deposit (hold until 2026-12-04) next to her 12/01 payroll.
  Sean:    paid checks (#1041-1046) so the check-order request has check history.
Usage: python3 seed_snowflake.py && snow sql -c SFDC_DC_TECH_ARCH_jwt -f seed_snowflake.sql
"""
import sys
from datetime import date, datetime
sys.path.insert(0, '../../../../React-Headless/scripts/snowflake_transactions')
from gen_core import generate, COLUMNS

NOW = datetime(2026, 12, 2, 3, 5, 0)  # today's DAILY_TRANSACTION_GENERATOR run
LOADED = '2026-12-02 00:00:00'
MAUREEN, ERIN, SEAN = '001am00002A8XjXAAV', '001am00002A8XjZAAV', '001am00002A8XjaAAF'
CONTACT = {MAUREEN: '003am00000e6MryAAE', ERIN: '003am00000e6Ms0AAE', SEAN: '003am00000e6Ms1AAE'}
# (owner, FA Id, name, balance, rate as a fraction (CRM stores percent), open, direct deposit / month)
FAS = [
    (MAUREEN, 'a7kam00000YcCpNAAV', 'Cumulus Statement Savings - 8832', 12950.00, 0.005, '2019-03-11', None),
    (MAUREEN, 'a7kam00000YcCpOAAV', 'Cumulus Everyday Checking - 4417', 4812.37, 0.0001, '2019-03-11', 5200.00),
    (ERIN, 'a7kam00000YcCpPAAV', 'Cumulus Statement Savings - 7704', 8300.00, 0.005, '2021-08-23', None),
    (ERIN, 'a7kam00000YcCpQAAV', 'Cumulus Everyday Checking - 5160', 2146.90, 0.0001, '2021-08-23', 4400.00),
    (SEAN, 'a7kam00000YcCpRAAV', 'Cumulus Statement Savings - 9145', 21400.00, 0.005, '2018-11-05', None),
    (SEAN, 'a7kam00000YcCpSAAV', 'Cumulus Premier Checking - 2739', 6390.15, 0.0001, '2018-11-05', 7800.00),
]
MASTER_COLS = ['SFACCOUNTID', 'ACCOUNTID', 'CONTACTID', 'ACCOUNTTYPE', 'DIRECT_DEPOSIT_AMOUNT', 'BONUS_AMOUNT', 'ACTIVE',
               'ACCOUNT_NAME', 'FINANCIAL_ACCOUNT_TYPE', 'RECORD_TYPE', 'PRODUCT_KIND', 'BALANCE', 'INTEREST_RATE',
               'OPEN_DATE', 'LOAN_END_DATE', 'CREDIT_LIMIT', 'SOURCE_OBJECT', 'LOADED_AT']
master = [dict(zip(MASTER_COLS, [o, fa, CONTACT[o], 'Personal', dd, 0 if dd else None, True, name, 'Deposits',
                                 'BankingAccount', 'deposit', bal, rate, opened, None, None,
                                 'FinServ__FinancialAccount__c', LOADED]))
          for o, fa, name, bal, rate, opened, dd in FAS]

txns = list(generate(master, date(2026, 7, 24), NOW.date(), NOW))

def row(fa, owner, tid, posted, when, amount, desc, cat, mcc, mcc_desc, status, typ):
    return (fa, tid, posted, when, amount, desc, cat, mcc, mcc_desc, status, 'USD', typ, typ,
            NOW.strftime('%Y-%m-%d %H:%M:%S'), owner, CONTACT[owner], 'Personal')

M_CHK, E_CHK, S_CHK = 'a7kam00000YcCpOAAV', 'a7kam00000YcCpQAAV', 'a7kam00000YcCpSAAV'
FIN = 'Financial Institutions - Merchandise and Services'
txns += [
    # Maureen: last uses of the debit card before it went missing (text arrived 12/02 00:23 ET).
    row(M_CHK, MAUREEN, 'FS-UC16-M01', '2026-11-29 18:02:11', '2026-11-28 12:41:09', 86.42, 'TRADER JOES #118', 'Food & Dining', 5411, 'Grocery Stores and Supermarkets', 'Posted', 'Debit'),
    row(M_CHK, MAUREEN, 'FS-UC16-M02', '2026-11-30 09:15:40', '2026-11-29 15:07:52', 54.10, 'SHELL OIL 57442', 'Auto & Transport', 5541, 'Service Stations (With or Without Ancillary Services)', 'Posted', 'Debit'),
    row(M_CHK, MAUREEN, 'FS-UC16-M03', '2026-12-02 08:00:00', '2026-12-01 19:26:33', 23.75, 'BLUE BOTTLE COFFEE', 'Food & Dining', 5814, 'Fast Food Restaurants', 'Pending', 'Debit'),
    # Erin: mobile check deposit on hold, after the 12/01 payroll (22:36) so the deposit card leads with it.
    row(E_CHK, ERIN, 'FS-UC16-E01', '2026-12-04 09:00:00', '2026-12-01 23:12:48', 1850.00, 'MOBILE CHECK DEPOSIT', 'Transfer', 6012, FIN, 'Pending', 'Credit'),
    # Sean: paid checks from his Premier Checking checkbook.
    *[row(S_CHK, SEAN, f'FS-UC16-S{n:02d}', p, t, a, f'CHECK #{1040 + n}', 'Transfer', 6012, FIN, 'Posted', 'Debit')
      for n, (t, p, a) in enumerate([('2026-09-08 10:00:00', '2026-09-09 10:00:00', 1450.00),
                                     ('2026-10-06 10:00:00', '2026-10-07 10:00:00', 1450.00),
                                     ('2026-10-21 10:00:00', '2026-10-22 10:00:00', 212.50),
                                     ('2026-11-05 10:00:00', '2026-11-06 10:00:00', 1450.00),
                                     ('2026-11-18 10:00:00', '2026-11-19 10:00:00', 380.00),
                                     ('2026-11-28 10:00:00', '2026-11-30 10:00:00', 95.00)], 1)],
]

def lit(v):
    if v is None: return 'NULL'
    if isinstance(v, bool): return 'TRUE' if v else 'FALSE'
    if isinstance(v, (int, float)): return repr(v)
    return "'" + str(v).replace("'", "''") + "'"

ids = ', '.join(lit(fa) for _, fa, *_ in FAS)
T = 'DATA_JEDAIS.FINS__PUBLIC.'
out = ['BEGIN;',
       f'DELETE FROM {T}FINANCIAL_TRANSACTIONS WHERE ACCOUNTID IN ({ids});',
       f'DELETE FROM {T}FINANCIAL_TRANSACTION_ACCOUNTS WHERE ACCOUNTID IN ({ids});',
       f'INSERT INTO {T}FINANCIAL_TRANSACTION_ACCOUNTS ({", ".join(MASTER_COLS)}) VALUES\n' +
       ',\n'.join('(' + ', '.join(lit(m[c]) for c in MASTER_COLS) + ')' for m in master) + ';']
for i in range(0, len(txns), 500):
    out.append(f'INSERT INTO {T}FINANCIAL_TRANSACTIONS ({", ".join(COLUMNS)}) VALUES\n' +
               ',\n'.join('(' + ', '.join(lit(v) for v in t) + ')' for t in txns[i:i + 500]) + ';')
out.append('COMMIT;')
open('seed_snowflake.sql', 'w').write('\n'.join(out) + '\n')
from collections import Counter
print(len(txns), 'transactions', Counter(t[0][-6:] for t in txns))
