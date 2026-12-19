-- Every write to participants, responses and file_uploads goes through the
-- service-role client (getServerSupabase), which bypasses RLS. The INSERT
-- policies that 003 created name no role, so they apply to anon and
-- authenticated alike; they have no use in the app, and the anon key ships to
-- every browser, so they go. With RLS on and no INSERT policy, the anon and
-- authenticated roles add no row to these tables.
--
-- IF EXISTS keeps this file safe on a database that never had them.
DROP POLICY IF EXISTS "Register with experiment_id" ON participants;
DROP POLICY IF EXISTS "Submit responses with valid references" ON responses;
DROP POLICY IF EXISTS "Insert file uploads with experiment_id" ON file_uploads;
