// Deleting inventory never calls a remote service or changes its power state.
export async function deleteEntry(pool,id){
 const client=await pool.connect();
 try{
  await client.query('BEGIN');
  const found=await client.query('SELECT id FROM entries WHERE id=$1 FOR UPDATE',[id]);
  if(!found.rowCount){await client.query('ROLLBACK');return false}
  const linked=await client.query('DELETE FROM integrations WHERE entry_id=$1 RETURNING id',[id]);
  if(linked.rows.some(x=>x.id==='unifi'))await client.query("DELETE FROM integrations WHERE id='unifi-cloud'");
  await client.query('DELETE FROM entries WHERE id=$1',[id]);
  await client.query('COMMIT');return true;
 }catch(error){await client.query('ROLLBACK');throw error}finally{client.release()}
}
