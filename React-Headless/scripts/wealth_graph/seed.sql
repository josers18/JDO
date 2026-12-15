-- Run with the Cumulus Snowflake profile in DATA_JEDAIS.FINS__PUBLIC.
-- Append one tagged 202-edge cohort. Block the entire batch if it has
-- already run, its size changes or any natural key / record ID conflicts.
INSERT INTO DATA_JEDAIS.FINS__PUBLIC.SYNTH_RELATIONSHIP_GRAPH
  (SRC_ACCOUNT_ID,DST_ACCOUNT_ID,EDGE_TYPE,EDGE_WEIGHT,CONFIDENCE_PCT,
   EDGE_DISCOVERED_DATE,EDGE_LAST_SEEN_DATE,METADATA,GENERATED_AT,ORG_ID,RECORD_ID)
-- Frozen JDO demo cohort. No inferred role is a verified CRM or legal fact.
WITH accounts AS (
  SELECT account_id AS id, account_name AS label, client_category AS category,
         industry, birthdate, LOWER(SPLIT_PART(TRIM(account_name),' ',-1)) AS surname
  FROM DATA_JEDAIS.FINS__PUBLIC.V_ACCOUNT_ANCHORS
  WHERE org_id='JDO' AND REGEXP_LIKE(account_id,'001am[a-zA-Z0-9]{13}')
  QUALIFY ROW_NUMBER() OVER (PARTITION BY account_id ORDER BY snapshot_date DESC NULLS LAST, account_name, client_category) = 1
), trusts AS (
  SELECT id, LOWER(SPLIT_PART(label,' ',-3)) AS surname
  FROM accounts WHERE label ILIKE '% Family Trust'
  QUALIFY ROW_NUMBER() OVER (PARTITION BY LOWER(SPLIT_PART(label,' ',-3)) ORDER BY id)=1
), family_pairs AS (
  SELECT p.id AS parent_id, c.id AS child_id, p.surname, t.id AS trust_id
  FROM accounts p JOIN accounts c ON p.surname=c.surname
  LEFT JOIN trusts t ON p.surname=t.surname
  WHERE p.category='Wealth Management' AND c.category='Retail'
    AND p.birthdate BETWEEN '1946-12-15' AND '1974-12-14'
    AND c.birthdate BETWEEN DATEADD(year,23,p.birthdate) AND DATEADD(year,38,p.birthdate)
    AND c.birthdate <= '2001-12-14' AND LENGTH(p.surname)>2
    AND LOWER(p.label)<>LOWER(c.label)
  QUALIFY ROW_NUMBER() OVER (PARTITION BY p.surname ORDER BY SHA2(p.id||c.id))=1
), families AS (
  SELECT *, ROW_NUMBER() OVER (ORDER BY trust_id NULLS LAST,SHA2(parent_id)) AS seq
  FROM family_pairs QUALIFY seq<=48
), firms AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY SHA2(id)) AS seq
  FROM accounts
  WHERE industry='Professional Services' AND category='Small Business'
    AND (label ILIKE '% Partners' OR label ILIKE '% Associates' OR label ILIKE '% Consulting')
  QUALIFY seq<=27
), owners AS (
  SELECT p.id AS owner_id, b.id AS company_id, ROW_NUMBER() OVER (ORDER BY SHA2(p.id||b.id)) AS seq
  FROM DATA_JEDAIS.FINS__PUBLIC.SYNTH_RELATIONSHIP_GRAPH g
  JOIN accounts p ON p.id=g.src_account_id JOIN accounts b ON b.id=g.dst_account_id
  WHERE g.org_id='JDO' AND g.edge_type='BUSINESS_OWNER'
    AND b.category='Commercial Banking' AND p.category='Wealth Management'
    AND g.edge_discovered_date<=DATE '2026-11-23'
    AND p.id NOT IN (SELECT parent_id FROM families)
  QUALIFY seq<=24
), partners AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY SHA2(id||'executive')) AS seq
  FROM accounts
  WHERE category='Wealth Management' AND birthdate BETWEEN '1960-12-15' AND '1976-12-14'
    AND id NOT IN (SELECT owner_id FROM owners)
    AND id NOT IN (SELECT parent_id FROM families)
  QUALIFY seq<=24
), links (src,dst,kind) AS (
  SELECT parent_id,child_id,'PARENT_OF' FROM families
  UNION ALL SELECT f.id,h.parent_id,'CPA_FOR' FROM families h JOIN firms f ON f.seq=1+MOD(h.seq-1,12)
  UNION ALL SELECT f.id,h.parent_id,'ATTORNEY_FOR' FROM families h JOIN firms f ON f.seq=13+MOD(h.seq-1,7) WHERE MOD(h.seq,2)=1
  UNION ALL SELECT f.id,h.parent_id,'ESTATE_PLANNER_FOR' FROM families h JOIN firms f ON f.seq=20+MOD(h.seq-1,7) WHERE MOD(h.seq,2)=0
  UNION ALL SELECT child_id,trust_id,'BENEFICIARY_OF' FROM families WHERE trust_id IS NOT NULL
  -- Keep the existing Salesforce trustees for the Blake trust.
  UNION ALL SELECT parent_id,trust_id,'TRUSTEE_OF' FROM families WHERE trust_id IS NOT NULL AND surname<>'blake'
  -- A corporate trustee connects trusts without a matching family cohort.
  UNION ALL SELECT f.id,t.id,'TRUSTEE_OF' FROM trusts t JOIN firms f ON f.seq=27
    WHERE NOT EXISTS (SELECT 1 FROM families h WHERE h.trust_id=t.id) AND t.surname<>'blake'
  UNION ALL SELECT f.id,t.id,'ESTATE_PLANNER_FOR' FROM trusts t JOIN firms f ON f.seq=21
  UNION ALL SELECT o.owner_id,p.id,'BUSINESS_PARTNER' FROM owners o JOIN partners p ON o.seq=p.seq
  UNION ALL SELECT p.id,o.company_id,'EXECUTIVE_AT' FROM owners o JOIN partners p ON o.seq=p.seq
), candidates AS (
SELECT src,dst,kind,
  UUID_STRING('9b5062c4-48d0-4f32-8701-b3bf57a78a0f','JDO|'||src||'|'||dst||'|'||kind) AS seed_id
FROM links
), valid_batch AS (
  SELECT COUNT(*) AS n FROM candidates
  HAVING COUNT(*)=202 AND COUNT(DISTINCT seed_id)=202 AND COUNT_IF(src=dst)=0
    AND COUNT(DISTINCT kind)=8
)
SELECT src,dst,kind,
       CASE WHEN kind='PARENT_OF' THEN 0.90 WHEN kind IN ('TRUSTEE_OF','BENEFICIARY_OF') THEN 0.85
            ELSE 0.70 END,
       30.00, CURRENT_DATE(), CURRENT_DATE(),
       '{"seed":"wealth_v2_demo_01","synthetic":true,"verified":false}',
       CURRENT_TIMESTAMP()::TIMESTAMP_NTZ,'JDO',seed_id
FROM candidates CROSS JOIN valid_batch
WHERE NOT EXISTS (
  SELECT 1 FROM DATA_JEDAIS.FINS__PUBLIC.SYNTH_RELATIONSHIP_GRAPH g
  WHERE g.org_id='JDO' AND TRY_PARSE_JSON(g.metadata):seed::string='wealth_v2_demo_01'
) AND NOT EXISTS (
  SELECT 1 FROM DATA_JEDAIS.FINS__PUBLIC.SYNTH_RELATIONSHIP_GRAPH g
  JOIN candidates c ON g.org_id='JDO' AND g.src_account_id=c.src AND g.dst_account_id=c.dst AND g.edge_type=c.kind
) AND NOT EXISTS (
  SELECT 1 FROM DATA_JEDAIS.FINS__PUBLIC.SYNTH_RELATIONSHIP_GRAPH g
  JOIN candidates c ON g.record_id=c.seed_id
);
