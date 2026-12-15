WITH e AS (
  SELECT src_account_id src,dst_account_id dst,edge_type kind,record_id
  FROM DATA_JEDAIS.FINS__PUBLIC.SYNTH_RELATIONSHIP_GRAPH
  WHERE org_id='JDO' AND TRY_PARSE_JSON(metadata):seed::string IN ('wealth_v2_demo_01','jdo_network_demo_02')
), arcs AS (
  SELECT src id,dst peer FROM e UNION ALL SELECT dst,src FROM e
), coverage AS (
  SELECT id,COUNT(DISTINCT peer) n FROM arcs GROUP BY 1
)
SELECT COUNT(*) accounts,MIN(n) min_links, MAX(n) max_links,HASH_AGG(id) roster_hash,
  (SELECT COUNT(*) FROM e) links,(SELECT COUNT(DISTINCT record_id) FROM e) record_ids,
  (SELECT COUNT(DISTINCT src,dst,kind) FROM e) natural_keys,
  (SELECT COUNT_IF(src=dst) FROM e) loops FROM coverage;
