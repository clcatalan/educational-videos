BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database() <> 'tmr_phase1_test' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL
 OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr() = inet '::1')
 OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr() = inet '::1')
 THEN RAISE EXCEPTION 'Wrong test target'; END IF;
END $$;
SELECT c.relname, p.conname, pg_get_constraintdef(p.oid) AS definition
 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace LEFT JOIN pg_constraint p ON p.conrelid=c.oid
 WHERE n.nspname='public' AND c.relname IN ('study_orders','study_order_items') ORDER BY c.relname,p.conname;
SELECT u.username,u.study_group,count(DISTINCT m.lecture_id) AS mapped_lectures,
 count(DISTINCT o.id) AS orders
 FROM users u LEFT JOIN participant_study_lectures m ON m.user_id=u.id
 LEFT JOIN study_orders o ON o.user_id=u.id WHERE u.username LIKE 'phase2_fixture_%'
 GROUP BY u.id,u.username,u.study_group ORDER BY u.username;
SELECT u.username,o.study_day,o.order_kind,count(i.position) AS items
 FROM study_orders o JOIN users u ON u.id=o.user_id LEFT JOIN study_order_items i ON i.order_id=o.id
 WHERE u.username LIKE 'phase2_fixture_%' GROUP BY o.id,u.username,o.study_day,o.order_kind ORDER BY u.username,o.study_day,o.order_kind;
SELECT 'orders_select' AS privilege,has_table_privilege('sc3020_tester','public.study_orders','SELECT') AS granted
 UNION ALL SELECT 'orders_insert',has_table_privilege('sc3020_tester','public.study_orders','INSERT')
 UNION ALL SELECT 'items_select',has_table_privilege('sc3020_tester','public.study_order_items','SELECT')
 UNION ALL SELECT 'items_insert',has_table_privilege('sc3020_tester','public.study_order_items','INSERT')
 UNION ALL SELECT 'orders_sequence_usage',has_sequence_privilege('sc3020_tester','public.study_orders_id_seq','USAGE');
ROLLBACK;