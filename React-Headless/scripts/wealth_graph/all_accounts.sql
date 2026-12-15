-- Run together in one Snowflake session. This file only creates session-local tables.
-- The 36,251 JDO IDs matched the current Salesforce Account roster on 2026-12-15.
CREATE TEMPORARY TABLE JDO_REL_ACCOUNTS AS
SELECT account_id AS id, client_category AS category, industry, birthdate,
  LOWER(SPLIT_PART(TRIM(account_name),' ',-1)) AS surname,
  CASE WHEN client_category='Wealth Management' THEN 'Wealth'
       WHEN client_category='Retail' AND birthdate IS NOT NULL THEN 'Retail'
       WHEN client_category='Household' OR account_name ILIKE '% Household' THEN 'Household'
       WHEN client_category IN ('Small Business','Commercial Banking') AND industry IS NOT NULL
            AND industry<>'' AND account_name NOT ILIKE '%trust%' THEN 'Commercial'
       ELSE 'Other' END AS segment
FROM DATA_JEDAIS.FINS__PUBLIC.V_ACCOUNT_ANCHORS
WHERE org_id='JDO' AND REGEXP_LIKE(account_id,'001am[a-zA-Z0-9]{13}')
QUALIFY ROW_NUMBER() OVER (PARTITION BY account_id ORDER BY snapshot_date DESC NULLS LAST,account_name,client_category)=1;

CREATE TEMPORARY TABLE JDO_REL_BASE AS
SELECT g.src_account_id src,g.dst_account_id dst,g.edge_type kind FROM DATA_JEDAIS.FINS__PUBLIC.SYNTH_RELATIONSHIP_GRAPH g
WHERE org_id='JDO' AND TRY_PARSE_JSON(metadata):seed::string='wealth_v2_demo_01';

-- Round-robin over independently shuffled, bounded pools. An existing demo firm
-- keeps its specialty, and different specialties use different firms.
CREATE TEMPORARY TABLE JDO_REL_PROVIDERS AS
WITH specialists AS (
 SELECT a.id, COALESCE(b.kind, CASE MOD(ROW_NUMBER() OVER (ORDER BY SHA2(a.id||'service')),3)
   WHEN 0 THEN 'CPA_FOR' WHEN 1 THEN 'ATTORNEY_FOR' ELSE 'ESTATE_PLANNER_FOR' END) kind
 FROM JDO_REL_ACCOUNTS a LEFT JOIN (
  SELECT src,MIN(kind) kind FROM JDO_REL_BASE WHERE kind IN ('CPA_FOR','ATTORNEY_FOR','ESTATE_PLANNER_FOR') GROUP BY src
 ) b ON b.src=a.id
 WHERE a.segment='Commercial' AND a.industry LIKE 'Professional Services%'
), pools AS (
 SELECT id,kind FROM specialists
 UNION ALL SELECT id,'EMPLOYER' FROM JDO_REL_ACCOUNTS WHERE segment='Commercial'
 UNION ALL SELECT id,'MERCHANT' FROM JDO_REL_ACCOUNTS WHERE segment='Commercial' AND industry IN ('Retail Trade','Restaurant','Hospitality')
 UNION ALL SELECT id,'SUPPLIES' FROM JDO_REL_ACCOUNTS WHERE segment='Commercial' AND industry IN ('Wholesale','Wholesale Distribution','Manufacturing')
 UNION ALL SELECT id,'LOGISTICS_FOR' FROM JDO_REL_ACCOUNTS WHERE segment='Commercial' AND industry='Logistics'
 UNION ALL SELECT id,'SERVICE_FOR' FROM JDO_REL_ACCOUNTS WHERE segment='Commercial' AND industry LIKE 'Professional Services%'
)
SELECT id,kind,ROW_NUMBER() OVER(PARTITION BY kind ORDER BY SHA2(id||kind)) seq,
 COUNT(*) OVER(PARTITION BY kind) pool_size FROM pools;

-- Simulate a subset of intergenerational families. Avoid existing assignments,
-- multiple assignments of the same child and unbounded fan-out for common names.
CREATE TEMPORARY TABLE JDO_REL_FAMILY AS
WITH pairs AS (
 SELECT p.id src,c.id dst
 FROM JDO_REL_ACCOUNTS p JOIN JDO_REL_ACCOUNTS c ON p.surname=c.surname
 WHERE p.segment='Wealth' AND c.segment='Retail' AND LENGTH(p.surname)>2
   AND c.birthdate BETWEEN DATEADD(year,23,p.birthdate) AND DATEADD(year,38,p.birthdate)
   AND c.birthdate <= '2001-12-14' AND MOD(ABS(HASH(p.id||'family')),3)=0
   AND NOT EXISTS (SELECT 1 FROM JDO_REL_BASE b WHERE b.kind='PARENT_OF' AND b.src=p.id)
   AND NOT EXISTS (SELECT 1 FROM JDO_REL_BASE b WHERE b.kind='PARENT_OF' AND b.dst=c.id)
 QUALIFY ROW_NUMBER() OVER (PARTITION BY p.id ORDER BY SHA2(p.id||c.id))=1
)
SELECT src,dst,'PARENT_OF' AS kind FROM pairs
QUALIFY ROW_NUMBER() OVER(PARTITION BY dst ORDER BY SHA2(src))=1;

CREATE TEMPORARY TABLE JDO_REL_CANDIDATES AS
WITH clients AS (
 SELECT a.*,MOD(ABS(HASH(a.id||'mix')),3) AS mix
 FROM JDO_REL_ACCOUNTS a
), requests AS (
 -- One professional per client plus a complementary specialty if needed.
 SELECT id,CASE mix WHEN 0 THEN 'CPA_FOR' WHEN 1 THEN 'ATTORNEY_FOR' ELSE 'ESTATE_PLANNER_FOR' END kind
 FROM clients WHERE segment IN ('Wealth','Household','Other')
 UNION ALL SELECT id,CASE mix WHEN 0 THEN 'ESTATE_PLANNER_FOR' WHEN 1 THEN 'CPA_FOR' ELSE 'ATTORNEY_FOR' END
 FROM clients WHERE segment IN ('Wealth','Household','Other') AND NOT EXISTS (
  SELECT 1 FROM JDO_REL_FAMILY f WHERE f.src=clients.id)
 UNION ALL SELECT id,'EMPLOYER' FROM clients WHERE segment='Retail' AND birthdate<='2008-12-14'
 UNION ALL SELECT id,'MERCHANT' FROM clients WHERE segment='Retail'
 UNION ALL SELECT id,'CPA_FOR' FROM clients WHERE segment='Retail' AND birthdate>'2008-12-14'
 UNION ALL SELECT id,CASE WHEN industry IN ('Wholesale','Manufacturing','Retail Trade','Wholesale Distribution') THEN 'LOGISTICS_FOR'
                          WHEN industry IN ('Restaurant','Construction','Hospitality','Healthcare','Logistics') THEN 'SUPPLIES'
                          ELSE 'SERVICE_FOR' END
 FROM clients WHERE segment='Commercial'
), demand AS (
 SELECT id,kind,ROW_NUMBER() OVER(PARTITION BY kind ORDER BY SHA2(id||'request'||kind)) AS seq
 FROM requests r WHERE NOT EXISTS (SELECT 1 FROM JDO_REL_BASE b WHERE b.dst=r.id AND b.kind=r.kind)
), assigned AS (
 SELECT d.id,d.kind,p.id AS provider,
   IFF(p.id=d.id,1,0) AS advance,p.seq,p.pool_size
 FROM demand d JOIN JDO_REL_PROVIDERS p ON p.kind=d.kind AND p.seq=1+MOD(d.seq-1,p.pool_size)
), endpoints AS (
 -- Keep an individual's employer and merchant distinct even when the pools overlap.
 SELECT a.id,a.kind,p.id provider
 FROM assigned a LEFT JOIN assigned job ON a.kind='MERCHANT' AND job.kind='EMPLOYER' AND job.id=a.id
 JOIN JDO_REL_PROVIDERS p ON p.kind=a.kind
   AND p.seq=1+MOD(a.seq-1+a.advance+IFF(a.provider=job.provider,1,0),a.pool_size)
), links AS (
 SELECT src,dst,kind FROM JDO_REL_FAMILY
 UNION ALL
 SELECT IFF(e.kind IN ('EMPLOYER','MERCHANT'),e.id,e.provider),
        IFF(e.kind IN ('EMPLOYER','MERCHANT'),e.provider,e.id),
        CASE WHEN e.kind='MERCHANT' THEN 'CUSTOMER_OF'
             WHEN e.kind='EMPLOYER' AND c.birthdate<='1960-12-14' THEN 'FORMER_EMPLOYEE'
             WHEN e.kind='EMPLOYER' THEN 'EMPLOYED_BY' ELSE e.kind END
 FROM endpoints e JOIN clients c ON c.id=e.id
)
SELECT DISTINCT src,dst,kind, UUID_STRING('9b5062c4-48d0-4f32-8701-b3bf57a78a0f','JDO|'||src||'|'||dst||'|'||kind) seed_id
FROM links;

CREATE TEMPORARY TABLE JDO_REL_CHECK AS
WITH all_demo AS (
 SELECT src,dst FROM JDO_REL_BASE UNION ALL SELECT src,dst FROM JDO_REL_CANDIDATES
), reach AS (
 SELECT src id,dst other FROM all_demo UNION ALL SELECT dst,src FROM all_demo
)
SELECT a.id,a.segment,COUNT(DISTINCT r.other) AS degree FROM JDO_REL_ACCOUNTS a LEFT JOIN reach r ON r.id=a.id GROUP BY 1,2;

SELECT segment,COUNT(*) AS accounts,MIN(degree) AS least_links,MAX(degree) AS most_links,
 COUNT_IF(degree<2) AS needs_more FROM JDO_REL_CHECK GROUP BY 1 ORDER BY 1;
SELECT kind, COUNT(*) n,COUNT(DISTINCT seed_id) distinct_keys,COUNT_IF(src=dst) loops
 FROM JDO_REL_CANDIDATES GROUP BY 1 ORDER BY 1;
SELECT COUNT(*) AS n,COUNT(DISTINCT c.seed_id) AS u, COUNT_IF(a.id IS NULL OR b.id IS NULL) AS missing,
 COUNT(g.record_id) AS conflicts,HASH_AGG(c.seed_id) AS fingerprint
FROM JDO_REL_CANDIDATES c LEFT JOIN JDO_REL_ACCOUNTS a ON a.id=c.src LEFT JOIN JDO_REL_ACCOUNTS b ON b.id=c.dst
LEFT JOIN DATA_JEDAIS.FINS__PUBLIC.SYNTH_RELATIONSHIP_GRAPH g ON
 g.org_id='JDO' AND g.src_account_id=c.src AND g.dst_account_id=c.dst AND g.edge_type=c.kind;

SELECT COUNT(DISTINCT id) roster, HASH_AGG(id) roster_hash FROM JDO_REL_ACCOUNTS;
