use crate::models::UndoSession;
use rusqlite::{params, Connection};
use std::path::PathBuf;
use std::sync::Mutex;

#[derive(Debug, Clone)]
pub struct FileSnapshotRecord {
    pub file_path: String,
    pub renamed_to: Option<String>,
    pub backup_path: Option<String>,
    pub metadata_json: String,
    pub os_created: Option<String>,
    pub os_modified: Option<String>,
}

pub struct UndoDb {
    conn: Mutex<Connection>,
}

impl UndoDb {
    pub fn open(db_path: PathBuf) -> Result<Self, String> {
        if let Some(parent) = db_path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create app data directory: {}", e))?;
        }
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("Failed to open undo SQLite database: {}", e))?;

        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                created_at TEXT NOT NULL,
                summary TEXT NOT NULL,
                file_count INTEGER NOT NULL,
                rolled_back INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS file_snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                file_path TEXT NOT NULL,
                renamed_to TEXT,
                backup_path TEXT,
                metadata_json TEXT NOT NULL,
                os_created TEXT,
                os_modified TEXT,
                FOREIGN KEY(session_id) REFERENCES sessions(id)
            );
            CREATE INDEX IF NOT EXISTS idx_snapshots_session ON file_snapshots(session_id);
            ",
        )
        .map_err(|e| format!("Failed to initialize undo schema: {}", e))?;

        // Migrate existing databases that predate the renamed_to column
        let _ = conn.execute("ALTER TABLE file_snapshots ADD COLUMN renamed_to TEXT", []);

        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    pub fn create_session(
        &self,
        id: &str,
        created_at: &str,
        summary: &str,
        file_count: usize,
    ) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Undo DB mutex poisoned")?;
        conn.execute(
            "INSERT INTO sessions (id, created_at, summary, file_count, rolled_back) VALUES (?1, ?2, ?3, ?4, 0)",
            params![id, created_at, summary, file_count as i64],
        )
        .map_err(|e| format!("Failed inserting session: {}", e))?;
        Ok(())
    }

    pub fn add_snapshot(&self, session_id: &str, rec: &FileSnapshotRecord) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Undo DB mutex poisoned")?;
        conn.execute(
            "INSERT INTO file_snapshots (session_id, file_path, renamed_to, backup_path, metadata_json, os_created, os_modified)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                session_id,
                rec.file_path,
                rec.renamed_to,
                rec.backup_path,
                rec.metadata_json,
                rec.os_created,
                rec.os_modified
            ],
        )
        .map_err(|e| format!("Failed inserting snapshot: {}", e))?;
        Ok(())
    }

    pub fn list_sessions(&self) -> Result<Vec<UndoSession>, String> {
        let conn = self.conn.lock().map_err(|_| "Undo DB mutex poisoned")?;
        let mut stmt = conn
            .prepare(
                "SELECT id, created_at, summary, file_count, rolled_back
                 FROM sessions ORDER BY created_at DESC LIMIT 50",
            )
            .map_err(|e| format!("Failed preparing sessions query: {}", e))?;

        let rows = stmt
            .query_map([], |row| {
                Ok(UndoSession {
                    id: row.get(0)?,
                    created_at: row.get(1)?,
                    summary: row.get(2)?,
                    file_count: row.get::<_, i64>(3)? as usize,
                    rolled_back: row.get::<_, i64>(4)? != 0,
                    backup_bytes: 0,
                    backup_folder: None,
                    has_backups: false,
                })
            })
            .map_err(|e| format!("Failed querying sessions: {}", e))?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| format!("Row read error: {}", e))?);
        }

        // Compute live backup disk usage and folder for each session
        for session in &mut list {
            let mut stmt_b = conn
                .prepare("SELECT backup_path FROM file_snapshots WHERE session_id = ?1 AND backup_path IS NOT NULL")
                .map_err(|e| format!("Failed preparing backup query: {}", e))?;
            let b_rows = stmt_b
                .query_map(params![session.id], |row| row.get::<_, String>(0))
                .map_err(|e| format!("Failed querying backups: {}", e))?;

            let mut bytes: u64 = 0;
            let mut folder: Option<String> = None;
            let mut has_any = false;
            for bp_res in b_rows.flatten() {
                let p = std::path::Path::new(&bp_res);
                if p.exists() {
                    has_any = true;
                    if let Ok(m) = std::fs::metadata(p) {
                        bytes += m.len();
                    }
                    if folder.is_none() {
                        folder = p.parent().map(|par| par.to_string_lossy().to_string());
                    }
                }
            }
            session.backup_bytes = bytes;
            session.backup_folder = folder;
            session.has_backups = has_any;
        }

        Ok(list)
    }

    pub fn get_snapshots(&self, session_id: &str) -> Result<Vec<FileSnapshotRecord>, String> {
        let conn = self.conn.lock().map_err(|_| "Undo DB mutex poisoned")?;
        let mut stmt = conn
            .prepare(
                "SELECT file_path, renamed_to, backup_path, metadata_json, os_created, os_modified
                 FROM file_snapshots WHERE session_id = ?1",
            )
            .map_err(|e| format!("Failed preparing snapshots query: {}", e))?;

        let rows = stmt
            .query_map(params![session_id], |row| {
                Ok(FileSnapshotRecord {
                    file_path: row.get(0)?,
                    renamed_to: row.get(1)?,
                    backup_path: row.get(2)?,
                    metadata_json: row.get(3)?,
                    os_created: row.get(4)?,
                    os_modified: row.get(5)?,
                })
            })
            .map_err(|e| format!("Failed querying snapshots: {}", e))?;

        let mut list = Vec::new();
        for r in rows {
            list.push(r.map_err(|e| format!("Snapshot row error: {}", e))?);
        }
        Ok(list)
    }

    pub fn mark_rolled_back(&self, session_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Undo DB mutex poisoned")?;
        conn.execute(
            "UPDATE sessions SET rolled_back = 1 WHERE id = ?1",
            params![session_id],
        )
        .map_err(|e| format!("Failed updating session status: {}", e))?;
        Ok(())
    }

    pub fn clear_backup_paths(&self, session_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|_| "Undo DB mutex poisoned")?;
        conn.execute(
            "UPDATE file_snapshots SET backup_path = NULL WHERE session_id = ?1",
            params![session_id],
        )
        .map_err(|e| format!("Failed clearing backup paths: {}", e))?;
        Ok(())
    }
}
