//! One note on a computer that is not the user's own, for a while. It gets a
//! place apart from the user's notes, `~<id>/…`, with keys of its own: one for
//! the device that opened it, the host, and one for that computer, the guest.
//! See docs/write-elsewhere.md.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::{header, HeaderMap, Method};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use rusqlite::{Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::{json, Value};
use yueditor_server::storage::DocStore;
use yueditor_server::{Error, ErrorCode, Result};

use crate::keys::{hash, random};
use crate::server::{bearer, Core};

/// `guest` is empty until a code was used, and again once it was given back.
/// `made_with` is the key of the user that opened it: without it, it is over.
const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS yuwang_shares (
    id TEXT NOT NULL PRIMARY KEY,
    made_with BLOB NOT NULL,
    writes INTEGER NOT NULL,
    until INTEGER NOT NULL,
    host BLOB NOT NULL UNIQUE,
    guest BLOB UNIQUE
) WITHOUT ROWID";

/// In front of the keys of both, to tell them from those of users.
pub const MARK: &str = "ys_";
/// In front of the id, where the name of a user would be. No user has it.
const PLACE: char = '~';
/// The only document there besides its vault.
const NOTE: &str = "note";

/// Seconds. The longest a guest may stay.
const LONGEST: i64 = 7 * 24 * 60 * 60;
/// Seconds after that in which the host can fetch what was written last.
const AFTER: i64 = 7 * 24 * 60 * 60;
const CODE_LASTS: Duration = Duration::from_secs(5 * 60);
/// A guest asks every few seconds; a page in the background once a minute.
const AWAY: Duration = Duration::from_secs(90);
/// A sealed password is much shorter.
const MAX_BODY: usize = 4 << 10;

#[derive(Debug, Clone, PartialEq)]
pub enum Role {
    Host,
    Guest { writes: bool },
}

/// Who has one of the keys.
#[derive(Debug, Clone)]
pub struct Member {
    id: String,
    pub role: Role,
}

impl Member {
    /// Where its documents and files are.
    pub fn place(&self) -> String {
        format!("{PLACE}{}", self.id)
    }

    /// May change this document, whose name is without the place.
    pub fn writes(&self, name: &str) -> bool {
        match self.role {
            Role::Host => true,
            Role::Guest { writes } => writes && name == NOTE,
        }
    }
}

/// A code that waits to be used. What the code is, the server never learns.
struct Code {
    id: String,
    sealed: String,
    until: Instant,
}

pub struct Shares {
    db: Mutex<Connection>,
    /// By the name that is made from the code. Not on the disk.
    codes: Mutex<HashMap<String, Code>>,
    /// When a guest last asked for something.
    seen: Mutex<HashMap<String, Instant>>,
}

fn lock<T>(what: &Mutex<T>) -> MutexGuard<'_, T> {
    what.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Shares {
    /// After [`Keys`](crate::keys::Keys): their table has to be there.
    pub fn open(path: &str) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch(SCHEMA)?;
        Ok(Self { db: Mutex::new(db), codes: Mutex::default(), seen: Mutex::default() })
    }

    /// Whose key this is, as long as it is good for anything.
    pub fn member(&self, key: &str) -> rusqlite::Result<Option<Member>> {
        let key = hash(key);
        let found = lock(&self.db)
            .prepare_cached(
                "SELECT id, writes, host = ?1 FROM yuwang_shares
                 WHERE (host = ?1 AND until + ?2 > unixepoch() OR guest = ?1 AND until > unixepoch())
                 AND made_with IN (SELECT hash FROM yuwang_keys)",
            )?
            .query_row((key, AFTER), |row| {
                let role = if row.get(2)? { Role::Host } else { Role::Guest { writes: row.get(1)? } };
                Ok(Member { id: row.get(0)?, role })
            })
            .optional()?;
        if let Some(Member { id, role: Role::Guest { .. } }) = &found {
            lock(&self.seen).insert(id.clone(), Instant::now());
        }
        Ok(found)
    }

    fn add(&self, made_with: &str, seconds: i64, writes: bool) -> Result<String> {
        let id = random(16)?;
        let key = format!("{MARK}{}", random(40)?);
        lock(&self.db)
            .execute(
                "INSERT INTO yuwang_shares (id, made_with, writes, until, host)
                 VALUES (?, ?, ?, unixepoch() + ?, ?)",
                (id, hash(made_with), writes, seconds, hash(&key)),
            )
            .map_err(Error::internal)?;
        Ok(key)
    }

    fn offer(&self, id: &str, name: String, sealed: String) {
        let mut codes = lock(&self.codes);
        let now = Instant::now();
        codes.retain(|_, code| code.until > now && code.id != id);
        codes.insert(name, Code { id: id.into(), sealed, until: now + CODE_LASTS });
    }

    /// The code is used up, whatever comes of it. A guest from before is out.
    fn claim(&self, name: &str) -> Result<Option<(String, String)>> {
        let Some(code) = lock(&self.codes).remove(name).filter(|code| code.until > Instant::now()) else {
            return Ok(None);
        };
        let key = format!("{MARK}{}", random(40)?);
        let given = lock(&self.db)
            .execute(
                "UPDATE yuwang_shares SET guest = ? WHERE id = ? AND until > unixepoch()",
                (hash(&key), &code.id),
            )
            .map_err(Error::internal)?;
        lock(&self.seen).insert(code.id, Instant::now());
        Ok((given == 1).then_some((key, code.sealed)))
    }

    fn extend(&self, id: &str, seconds: i64) -> rusqlite::Result<()> {
        if seconds == 0 {
            self.forget_code(id);
        }
        let db = lock(&self.db);
        db.execute("UPDATE yuwang_shares SET until = unixepoch() + ? WHERE id = ?", (seconds, id)).map(|_| ())
    }

    fn forget_code(&self, id: &str) {
        lock(&self.codes).retain(|_, code| code.id != id);
    }

    fn leave(&self, id: &str) -> rusqlite::Result<()> {
        lock(&self.db).execute("UPDATE yuwang_shares SET guest = NULL WHERE id = ?", [id]).map(|_| ())
    }

    fn remove(&self, id: &str) -> rusqlite::Result<()> {
        self.forget_code(id);
        lock(&self.seen).remove(id);
        lock(&self.db).execute("DELETE FROM yuwang_shares WHERE id = ?", [id]).map(|_| ())
    }

    fn look(&self, id: &str) -> rusqlite::Result<Value> {
        let (left, writes, claimed): (i64, bool, bool) = lock(&self.db).query_row(
            "SELECT max(until - unixepoch(), 0), writes, guest IS NOT NULL FROM yuwang_shares WHERE id = ?",
            [id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
        )?;
        let code = lock(&self.codes).values().any(|code| code.id == id && code.until > Instant::now());
        let here = lock(&self.seen).get(id).is_some_and(|seen| seen.elapsed() < AWAY);
        let guest = match (claimed && left > 0, here) {
            (false, _) => "none",
            (true, true) => "here",
            (true, false) => "away",
        };
        Ok(json!({ "left": left, "writes": writes, "code": code, "guest": guest }))
    }

    /// Those that are over for good are gone afterwards; the places of the others.
    fn tidy(&self) -> rusqlite::Result<Vec<String>> {
        let db = lock(&self.db);
        db.execute(
            "DELETE FROM yuwang_shares
             WHERE until + ? <= unixepoch() OR made_with NOT IN (SELECT hash FROM yuwang_keys)",
            [AFTER],
        )?;
        let mut query = db.prepare("SELECT id FROM yuwang_shares")?;
        let ids = query.query_map([], |row| row.get::<_, String>(0))?;
        ids.map(|id| id.map(|id| format!("{PLACE}{id}"))).collect()
    }
}

/// Delete the documents of all that are over. Their files go with the others
/// that nothing names any more.
pub fn sweep(core: &Core) -> Result<()> {
    // First what there is: one that is opened meanwhile is not among them.
    let documents = core.storage().documents()?;
    let places = core.host().shares.tidy().map_err(Error::internal)?;
    for doc_id in documents.iter().filter(|doc_id| doc_id.starts_with(PLACE)) {
        let there = doc_id.split_once('/').is_some_and(|(place, _)| places.iter().any(|each| each == place));
        if !there {
            core.delete_document(doc_id)?;
        }
    }
    Ok(())
}

/* ---------------------------------- http --------------------------------- */

fn read<'a, T: Deserialize<'a>>(body: &'a [u8]) -> Result<T> {
    serde_json::from_slice(body).map_err(|error| Error::bad_request(error.to_string()))
}

fn refused() -> Error {
    Error::new(ErrorCode::Unauthenticated, "No key, or not one that is good for this")
}

fn seconds_of(asked: i64, least: i64) -> Result<i64> {
    let fits = (least..=LONGEST).contains(&asked);
    fits.then_some(asked).ok_or_else(|| Error::bad_request(format!("seconds must be {least} to {LONGEST}")))
}

#[derive(Deserialize)]
struct Open {
    seconds: i64,
    writes: bool,
}
#[derive(Deserialize)]
struct Offer {
    name: String,
    sealed: String,
}
#[derive(Deserialize)]
struct Claim {
    name: String,
}
#[derive(Deserialize)]
struct Extend {
    seconds: i64,
}

fn answer(core: &Core, method: &Method, what: &str, headers: &HeaderMap, body: &[u8]) -> Result<Value> {
    let users = core.host();
    let shares = &users.shares;
    // The only one who has no key yet.
    if what == "claim" {
        let Claim { name } = read(body)?;
        let missing = || Error::new(ErrorCode::NotFound, "No such code, or not any more");
        let (key, sealed) = shares.claim(&name)?.ok_or_else(missing)?;
        return Ok(json!({ "key": key, "sealed": sealed }));
    }
    let key = bearer(headers).ok_or_else(refused)?;
    if what.is_empty() && method == Method::POST {
        users.keys.user(key).map_err(Error::internal)?.ok_or_else(refused)?;
        let Open { seconds, writes } = read(body)?;
        return Ok(json!({ "key": shares.add(key, seconds_of(seconds, 60)?, writes)? }));
    }
    let Member { id, role } = shares.member(key).map_err(Error::internal)?.ok_or_else(refused)?;
    let done = |result: rusqlite::Result<()>| result.map(|()| json!({})).map_err(Error::internal);
    match (what, role) {
        ("", _) => {
            let mut state = shares.look(&id).map_err(Error::internal)?;
            let head = core.storage().head(&format!("{PLACE}{id}/{NOTE}"))?;
            state["rev"] = head.map_or(0, |head| head.rev).into();
            Ok(state)
        }
        ("end", Role::Guest { .. }) => done(shares.leave(&id)),
        ("end", Role::Host) => {
            done(shares.remove(&id))?;
            sweep(core)?;
            Ok(json!({}))
        }
        ("code", Role::Host) => {
            let Offer { name, sealed } = read(body)?;
            if name.len() != 64 || !name.bytes().all(|byte| byte.is_ascii_hexdigit()) {
                return Err(Error::bad_request("name must be 64 hex digits"));
            }
            shares.offer(&id, name, sealed);
            Ok(json!({ "left": CODE_LASTS.as_secs() }))
        }
        ("extend", Role::Host) => done(shares.extend(&id, seconds_of(read::<Extend>(body)?.seconds, 0)?)),
        (_, Role::Guest { .. }) => Err(Error::new(ErrorCode::Forbidden, "Only for who opened it")),
        _ => Err(Error::new(ErrorCode::NotFound, "No such route")),
    }
}

async fn handle(core: Arc<Core>, method: Method, what: String, headers: HeaderMap, body: Bytes) -> Response {
    // The disk may keep it waiting, which other requests should not notice.
    let work = tokio::task::spawn_blocking(move || answer(&core, &method, &what, &headers, &body));
    match work.await.unwrap_or_else(|error| Err(Error::internal(error))) {
        Ok(value) => {
            let json = (header::CONTENT_TYPE, "application/json; charset=utf-8");
            ([json, (header::CACHE_CONTROL, "no-store")], value.to_string()).into_response()
        }
        Err(error) => error.into_response(),
    }
}

/// To be mounted at `/api/share`.
pub fn router(core: Arc<Core>) -> Router {
    let top = |State(core), method, headers, body| handle(core, method, String::new(), headers, body);
    let named = |State(core), Path(what), method, headers, body| handle(core, method, what, headers, body);
    Router::new()
        .route("/", get(top).post(top))
        .route("/{what}", post(named))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .with_state(core)
}
