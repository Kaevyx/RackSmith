// The old column default doubles as a one-time migration marker.
// Once changed, a user can deliberately save the same words without them being cleared.
export async function ensureOptionalProfileSubtitle(client){
 await client.query(`DO $$ BEGIN
  LOCK TABLE workspace IN ACCESS EXCLUSIVE MODE;
  IF (SELECT column_default FROM information_schema.columns WHERE table_schema=current_schema() AND table_name='workspace' AND column_name='profile_subtitle') = '''Local Workspace''::text' THEN
   ALTER TABLE workspace ALTER COLUMN profile_subtitle SET DEFAULT '';
   UPDATE workspace SET profile_subtitle='' WHERE profile_subtitle='Local Workspace';
  END IF;
 END $$;`);
}
