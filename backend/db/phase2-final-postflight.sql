BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database() <> 'tmr_lectures' OR current_schema() <> 'public'
 OR inet_client_addr() IS NULL OR inet_server_addr() IS NULL
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1')
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1')
 THEN RAISE EXCEPTION 'Expected local tmr_lectures'; END IF;
END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['study_orders','study_order_items'] LOOP
  IF to_regclass('public.'||t) IS NULL THEN RAISE EXCEPTION 'Missing table %',t; END IF;
  IF NOT has_table_privilege('sc3020_tester','public.'||t,'SELECT')
     OR NOT has_table_privilege('sc3020_tester','public.'||t,'INSERT')
     OR has_table_privilege('sc3020_tester','public.'||t,'UPDATE')
     OR has_any_column_privilege('sc3020_tester','public.'||t,'UPDATE')
     OR has_table_privilege('sc3020_tester','public.'||t,'DELETE')
     OR has_table_privilege('sc3020_tester','public.'||t,'TRUNCATE')
     OR has_table_privilege('sc3020_tester','public.'||t,'REFERENCES')
     OR has_any_column_privilege('sc3020_tester','public.'||t,'REFERENCES')
     OR has_table_privilege('sc3020_tester','public.'||t,'TRIGGER')
  THEN RAISE EXCEPTION 'Unexpected backend table privileges for %',t; END IF;
 END LOOP;
 IF NOT has_sequence_privilege('sc3020_tester','public.study_orders_id_seq','USAGE')
 OR has_sequence_privilege('sc3020_tester','public.study_orders_id_seq','UPDATE')
 THEN RAISE EXCEPTION 'Unexpected order sequence privileges'; END IF;
 IF EXISTS (SELECT 1 FROM public.study_orders) OR EXISTS (SELECT 1 FROM public.study_order_items)
 THEN RAISE EXCEPTION 'Expected zero initial orders and items'; END IF;
 IF (SELECT count(*) FROM pg_constraint WHERE conrelid IN ('public.study_orders'::regclass,'public.study_order_items'::regclass) AND contype IN ('p','u','f','c')) <> 12
 THEN RAISE EXCEPTION 'Unexpected order constraint count; inspect definitions'; END IF;
END $$;
SELECT c.relname,p.conname,pg_get_constraintdef(p.oid) AS definition
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 JOIN pg_constraint p ON p.conrelid=c.oid
 WHERE n.nspname='public' AND c.relname IN ('study_orders','study_order_items')
 ORDER BY c.relname,p.conname;
SELECT 'study_orders' AS table_name,count(*) AS rows FROM public.study_orders
 UNION ALL SELECT 'study_order_items',count(*) FROM public.study_order_items;
SELECT n AS table_name,p AS privilege,has_table_privilege('sc3020_tester','public.'||n,p) AS granted
 FROM (VALUES ('study_orders','SELECT'),('study_orders','INSERT'),('study_orders','UPDATE'),('study_orders','DELETE'),
 ('study_order_items','SELECT'),('study_order_items','INSERT'),('study_order_items','UPDATE'),('study_order_items','DELETE')) AS x(n,p)
 ORDER BY n,p;
SELECT has_sequence_privilege('sc3020_tester','public.study_orders_id_seq','USAGE') AS sequence_usage;
ROLLBACK;