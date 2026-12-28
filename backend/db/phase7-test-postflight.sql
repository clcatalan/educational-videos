BEGIN READ ONLY;
DO $$ BEGIN
 IF current_database()<>'tmr_phase1_test' OR inet_server_addr() IS NULL OR inet_client_addr() IS NULL OR NOT (inet_server_addr() <<= inet '127.0.0.0/8' OR inet_server_addr()=inet '::1') OR NOT (inet_client_addr() <<= inet '127.0.0.0/8' OR inet_client_addr()=inet '::1') THEN RAISE EXCEPTION 'Wrong test target'; END IF;
 IF to_regclass('public.asleep_identity_claims') IS NULL THEN RAISE EXCEPTION 'Missing claims table'; END IF;
 IF (NOT has_table_privilege('sc3020_tester','public.asleep_identity_claims','SELECT') OR NOT has_table_privilege('sc3020_tester','public.asleep_identity_claims','INSERT')) OR NOT has_table_privilege('sc3020_tester','public.participant_asleep_identities','INSERT') OR NOT has_column_privilege('sc3020_tester','public.asleep_identity_claims','state','UPDATE') OR NOT has_column_privilege('sc3020_tester','public.asleep_identity_claims','sdk_user_id','UPDATE') THEN RAISE EXCEPTION 'Missing restricted-role privileges'; END IF;
END $$;
SELECT 'phase7 postflight passed' AS result;
COMMIT;