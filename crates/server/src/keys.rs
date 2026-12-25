//! Who may use the server. A user is a name and nothing else, there from
//! their first key on. Of a key only the SHA-256 is kept: it is too long to
//! be guessed, so it needs no slower hash.

use std::error::Error;
use std::sync::{Mutex, MutexGuard, PoisonError};

use rusqlite::{Connection, OptionalExtension};
use sha2::{Digest, Sha256};

const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS yuwang_keys (
    hash BLOB NOT NULL PRIMARY KEY,
    prefix TEXT NOT NULL UNIQUE,
    user TEXT NOT NULL,
    made_at INTEGER NOT NULL DEFAULT (unixepoch())
) WITHOUT ROWID";

/// Tells what it is when it turns up somewhere.
const MARK: &str = "yw_";
/// Characters that are not taken for one another. 32 of them: 5 bits each.
const ALPHABET: &[u8; 32] = b"0123456789abcdefghjkmnpqrstvwxyz";
/// 200 bits, of which `key list` shows 30.
const LENGTH: usize = 40;
const SHOWN: usize = MARK.len() + 6;

pub struct Key {
    pub user: String,
    pub prefix: String,
    /// Local time.
    pub made: String,
}

/// The table of keys, over a connection of its own: a request is not kept
/// waiting for its user while a large note is written.
pub struct Keys(Mutex<Connection>);

pub fn hash(key: &str) -> [u8; 32] {
    Sha256::digest(key).into()
}

/// So many characters that nobody can foresee.
pub fn random(length: usize) -> yueditor_server::Result<String> {
    let mut bytes = vec![0; length];
    getrandom::fill(&mut bytes).map_err(yueditor_server::Error::internal)?;
    Ok(bytes.iter().map(|byte| char::from(ALPHABET[usize::from(byte % 32)])).collect())
}

impl Keys {
    pub fn open(path: &str) -> rusqlite::Result<Self> {
        let connection = Connection::open(path)?;
        connection.execute_batch(SCHEMA)?;
        Ok(Self(Mutex::new(connection)))
    }

    fn connection(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Whose key this is. Asked anew for every request, so that a key can come
    /// and go while the server runs.
    pub fn user(&self, key: &str) -> rusqlite::Result<Option<String>> {
        self.connection()
            .prepare_cached("SELECT user FROM yuwang_keys WHERE hash = ?")?
            .query_row([hash(key)], |row| row.get(0))
            .optional()
    }

    pub fn add(&self, user: &str) -> Result<String, Box<dyn Error>> {
        let plain = |byte: u8| matches!(byte, b'a'..=b'z' | b'0'..=b'9' | b'_' | b'-');
        // One that looks like a key would make `remove` ambiguous.
        if !(1..=32).contains(&user.len()) || !user.bytes().all(plain) || user.starts_with(MARK) {
            return Err(format!("a user is 1 to 32 of a-z 0-9 _ - and does not begin with {MARK}").into());
        }
        let key = format!("{MARK}{}", random(LENGTH)?);
        self.connection().execute(
            "INSERT INTO yuwang_keys (hash, prefix, user) VALUES (?, ?, ?)",
            (hash(&key), &key[..SHOWN], user),
        )?;
        Ok(key)
    }

    pub fn list(&self) -> rusqlite::Result<Vec<Key>> {
        let db = self.connection();
        let mut query = db.prepare(
            "SELECT user, prefix, strftime('%Y-%m-%d %H:%M', made_at, 'unixepoch', 'localtime')
             FROM yuwang_keys ORDER BY user, made_at",
        )?;
        let keys =
            query.query_map([], |row| Ok(Key { user: row.get(0)?, prefix: row.get(1)?, made: row.get(2)? }))?;
        keys.collect()
    }

    /// One key, whole or by its prefix, or all of a user. The notes stay.
    pub fn remove(&self, which: &str) -> rusqlite::Result<usize> {
        self.connection()
            .execute("DELETE FROM yuwang_keys WHERE ?1 IN (prefix, user) OR hash = ?2", (which, hash(which)))
    }
}
