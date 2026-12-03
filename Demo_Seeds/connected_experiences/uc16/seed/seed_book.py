"""UC-16 book seed: checking, savings and a debit card for every client TriageInboxFeed can rotate into
Kim Johnson's Triage inbox (person accounts she owns with an email on file), plus Snowflake history.

Same approach as seed_crm.apex + seed_snowflake.py, at book scale:
  CRM records carry External_ID__c 'uc16:chk|sav|card:<Account Id>' (bulk upsert, so reruns update in place).
  Snowflake master rows carry LOADED_AT '2026-12-03 00:00:00'; history comes from gen_core.generate.

Phases (run in order from this folder; WORK holds the exports and generated files):
  python3 seed_book.py fas    <WORK>   clients.csv + fas.csv + cards.csv (exports) -> fa_upsert.csv
  sf data upsert bulk -s FinServ__FinancialAccount__c -i External_ID__c -f <WORK>/fa_upsert.csv --line-ending LF -w 30 -o jdo-oe0sdd
  (export seeded FAs -> <WORK>/seeded_fas.csv: Id, External_ID__c, Name, FinServ__PrimaryOwner__c)
  python3 seed_book.py cards  <WORK>   -> card_upsert.csv
  sf data upsert bulk -s FinServ__Card__c -i External_ID__c -f <WORK>/card_upsert.csv --line-ending LF -w 30 -o jdo-oe0sdd
  python3 seed_book.py snow   <WORK>   -> fta.csv + tx.csv + load_book.sql
  snow sql -c SFDC_DC_TECH_ARCH_jwt -f <WORK>/load_book.sql
"""
import csv, math, os, sys
from collections import defaultdict
from datetime import date, datetime
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../../../React-Headless/scripts/snowflake_transactions'))
from gen_core import generate, rng

OWNER_USER = '005am000003PbCLAA0'  # every FinServ FA in the book is owned by this integration user
BANKING_RT = '012am000001mraCAAQ'  # BankingAccount
NOW = datetime(2026, 12, 3, 3, 5, 0)  # today's DAILY_TRANSACTION_GENERATOR run
LOADED = '2026-12-03 00:00:00'
START = date(2026, 7, 24)
MASTER_COLS = ['SFACCOUNTID', 'ACCOUNTID', 'CONTACTID', 'ACCOUNTTYPE', 'DIRECT_DEPOSIT_AMOUNT', 'BONUS_AMOUNT', 'ACTIVE',
               'ACCOUNT_NAME', 'FINANCIAL_ACCOUNT_TYPE', 'RECORD_TYPE', 'PRODUCT_KIND', 'BALANCE', 'INTEREST_RATE',
               'OPEN_DATE', 'LOAN_END_DATE', 'CREDIT_LIMIT', 'SOURCE_OBJECT', 'LOADED_AT']
# The 6 FAs seed_crm.apex created for Maureen, Erin and Sean: already covered, never re-seeded.
SKIP = {'001am00002A8XjXAAV', '001am00002A8XjZAAV', '001am00002A8XjaAAF'}


def read(work, name):
    return list(csv.DictReader(open(os.path.join(work, name))))


def write(work, name, header, rows):
    with open(os.path.join(work, name), 'w', newline='') as fh:
        w = csv.writer(fh, lineterminator='\n')
        w.writerow(header)
        w.writerows(rows)
    print(name, len(rows), 'rows')


def holdings(work):
    clients = {r['Id']: r for r in read(work, 'clients.csv')}
    checking, debit = {}, set()
    for r in read(work, 'fas.csv'):
        if r['FinServ__Status__c'] == 'Open' and 'checking' in r['Name'].lower() and r['FinServ__PrimaryOwner__c'] in clients:
            checking.setdefault(r['FinServ__PrimaryOwner__c'], r)
    for r in read(work, 'cards.csv'):
        if r['Card_Type__c'] == 'Debit': debit.add(r['FinServ__AccountHolder__c'])
    return clients, checking, debit


def plan(acct_id):
    """Deterministic account traits for one client."""
    S = rng(acct_id, 'uc16book')
    premier = S.random() < 0.35
    chk_bal = round(min(60000, max(600, math.exp(S.gauss(math.log(9000 if premier else 3200), 0.7)))), 2)
    sav_bal = round(min(150000, max(500, math.exp(S.gauss(math.log(14000), 0.9)))), 2)
    opened = date(S.randint(2012, 2024), S.randint(1, 12), S.randint(1, 28))
    return {'premier': premier, 'chk_no': f'{S.randint(1000, 9999)}', 'sav_no': f'{S.randint(1000, 9999)}',
            'chk_bal': chk_bal, 'sav_bal': sav_bal, 'open': opened.isoformat(),
            'dd': round(min(12000, max(1800, chk_bal * S.uniform(0.6, 1.4))), 2)}


def phase_fas(work):
    clients, checking, _ = holdings(work)
    rows = []
    for acct in sorted(clients):
        if acct in checking or acct in SKIP: continue
        p = plan(acct)
        chk = f"Cumulus {'Premier' if p['premier'] else 'Everyday'} Checking - {p['chk_no']}"
        rows.append([f'uc16:sav:{acct}', BANKING_RT, OWNER_USER, f"Cumulus Statement Savings - {p['sav_no']}", acct, 'Deposits',
                     'Open', 'Individual', '****' + p['sav_no'], p['sav_bal'], p['open'], 0.5, 'false'])
        rows.append([f'uc16:chk:{acct}', BANKING_RT, OWNER_USER, chk, acct, 'Deposits', 'Open', 'Individual',
                     '****' + p['chk_no'], p['chk_bal'], p['open'], 0.01, 'true'])
    write(work, 'fa_upsert.csv', ['External_ID__c', 'RecordTypeId', 'OwnerId', 'Name', 'FinServ__PrimaryOwner__c',
                                  'FinServ__FinancialAccountType__c', 'FinServ__Status__c', 'FinServ__Ownership__c',
                                  'FinServ__FinancialAccountNumber__c', 'FinServ__Balance__c', 'FinServ__OpenDate__c',
                                  'FinServ__InterestRate__c', 'FinServ__OverdraftProtection__c'], rows)


def phase_cards(work):
    clients, checking, debit = holdings(work)
    seeded = {r['External_ID__c']: r for r in read(work, 'seeded_fas.csv')}
    rows = []
    for acct in sorted(clients):
        if acct in debit or acct in SKIP: continue
        fa = checking.get(acct) or seeded.get(f'uc16:chk:{acct}')
        if not fa: continue
        S = rng(acct, 'uc16card')
        visa = S.random() < 0.6
        number = int(('4485' if visa else '5412') + ''.join(str(S.randint(0, 9)) for _ in range(12)))
        issued = date(S.randint(2023, 2025), S.randint(1, 12), S.randint(1, 28))
        c = clients[acct]
        premier = 'Premier' in fa['Name']
        rows.append([f'uc16:card:{acct}', f'Debit Card ****{str(number)[-4:]}', acct, fa['Id'], 'Debit', 'Active', 'true',
                     'Premier Checking Debit' if premier else 'Everyday Checking Debit', 'Visa' if visa else 'Mastercard',
                     number, f"{c['FirstName']} {c['LastName']}".strip(), issued.isoformat(),
                     date(issued.year + 4, issued.month, 28).isoformat(), 'Physical', 'true', 2500 if premier else 1000])
    write(work, 'card_upsert.csv', ['External_ID__c', 'Name', 'FinServ__AccountHolder__c', 'FinServ__FinancialAccount__c',
                                    'Card_Type__c', 'Card_Status__c', 'FinServ__Active__c', 'Card_Product__c',
                                    'Payment_Network__c', 'Card_Number__c', 'Name_On_Card__c', 'Issued_Date__c',
                                    'FinServ__ValidUntil__c', 'Card_Format__c', 'Contactless_Enabled__c',
                                    'Daily_Spend_Limit__c'], rows)


def phase_snow(work):
    clients = {r['Id']: r for r in read(work, 'clients.csv')}
    master = []
    for r in read(work, 'seeded_fas.csv'):
        acct = r['FinServ__PrimaryOwner__c']
        p = plan(acct)
        is_chk = r['External_ID__c'].startswith('uc16:chk:')
        # INTEREST_RATE is a fraction here; CRM FinServ__InterestRate__c stores percent.
        master.append(dict(zip(MASTER_COLS, [acct, r['Id'], clients[acct]['PersonContactId'], 'Personal',
                                             p['dd'] if is_chk else None, 0 if is_chk else None, True, r['Name'], 'Deposits',
                                             'BankingAccount', 'deposit', p['chk_bal'] if is_chk else p['sav_bal'],
                                             0.0001 if is_chk else 0.005, p['open'], None, None,
                                             'FinServ__FinancialAccount__c', LOADED])))
    write(work, 'fta.csv', MASTER_COLS, [['' if m[c] is None else m[c] for c in MASTER_COLS] for m in master])
    with open(os.path.join(work, 'tx.csv'), 'w', newline='') as fh:
        w = csv.writer(fh, lineterminator='\n')
        n = 0
        for t in generate(master, START, NOW.date(), NOW):
            w.writerow(['' if v is None else v for v in t]); n += 1
    print('tx.csv', n, 'rows')
    T = 'DATA_JEDAIS.FINS__PUBLIC.'
    fmt = "FILE_FORMAT = (TYPE = CSV FIELD_OPTIONALLY_ENCLOSED_BY = '\"' EMPTY_FIELD_AS_NULL = TRUE NULL_IF = ('')"
    open(os.path.join(work, 'load_book.sql'), 'w').write(f"""-- UC-16 book seed (generated by seed_book.py snow). Idempotent: clears the LOADED_AT tag first.
CREATE TEMPORARY STAGE {T}UC16_BOOK_STAGE;
PUT file://{os.path.abspath(os.path.join(work, 'fta.csv'))} @{T}UC16_BOOK_STAGE AUTO_COMPRESS = TRUE OVERWRITE = TRUE;
PUT file://{os.path.abspath(os.path.join(work, 'tx.csv'))} @{T}UC16_BOOK_STAGE AUTO_COMPRESS = TRUE OVERWRITE = TRUE;
BEGIN;
DELETE FROM {T}FINANCIAL_TRANSACTIONS WHERE ACCOUNTID IN (SELECT ACCOUNTID FROM {T}FINANCIAL_TRANSACTION_ACCOUNTS WHERE LOADED_AT = '{LOADED}');
DELETE FROM {T}FINANCIAL_TRANSACTION_ACCOUNTS WHERE LOADED_AT = '{LOADED}';
COPY INTO {T}FINANCIAL_TRANSACTION_ACCOUNTS ({', '.join(MASTER_COLS)}) FROM @{T}UC16_BOOK_STAGE/fta.csv.gz {fmt} SKIP_HEADER = 1);
COPY INTO {T}FINANCIAL_TRANSACTIONS FROM @{T}UC16_BOOK_STAGE/tx.csv.gz {fmt});
COMMIT;
SELECT (SELECT COUNT(*) FROM {T}FINANCIAL_TRANSACTION_ACCOUNTS WHERE LOADED_AT = '{LOADED}') AS fta_rows,
       (SELECT COUNT(*) FROM {T}FINANCIAL_TRANSACTIONS WHERE ACCOUNTID IN (SELECT ACCOUNTID FROM {T}FINANCIAL_TRANSACTION_ACCOUNTS WHERE LOADED_AT = '{LOADED}')) AS tx_rows;
""")
    print('load_book.sql written')


if __name__ == '__main__':
    {'fas': phase_fas, 'cards': phase_cards, 'snow': phase_snow}[sys.argv[1]](sys.argv[2])
