export async function ensureStorageWatchSchema(db){
 await db.query("CREATE TABLE IF NOT EXISTS storage_watches(source TEXT NOT NULL CHECK(source IN ('proxmox','truenas')),entry_id UUID NOT NULL REFERENCES entries(id) ON DELETE CASCADE,node TEXT NOT NULL DEFAULT '',resource TEXT NOT NULL,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(source,entry_id,node,resource))");
}
