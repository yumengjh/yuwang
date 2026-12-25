//! AI tools that may read the notes over MCP, at `/mcp`. Each has a key that
//! the app makes, and a grant that says what it may do. The app looks after
//! them at `/api/agents`. See docs/mcp.md.

use std::error::Error as StdError;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::{header, HeaderMap, Method};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use base64::prelude::{Engine, BASE64_STANDARD};
use rusqlite::{Connection, OptionalExtension, Row};
use serde::Deserialize;
use serde_json::{json, Value};
use yueditor_mcp::host::{Agent, Call, Host, Info, Kind};
use yueditor_mcp::http::{Options, Sessions};
use yueditor_mcp::library::Item;
use yueditor_mcp::policy::Grant;
use yueditor_mcp::script::Script;
use yueditor_mcp::tools::{reading, Names, INSTRUCTIONS};
use yueditor_mcp::view::{Reader, Source};
use yueditor_server::storage::SqliteStore;
use yueditor_server::{Error, ErrorCode, Result};

use crate::keys::random;
use crate::server::{bearer, Core};

/// `wrapped`: the keys of the notes, which only the key of the agent opens.
/// `calls` has never what was asked or answered.
const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS yuwang_agents (
    id TEXT NOT NULL PRIMARY KEY,
    user TEXT NOT NULL,
    name TEXT NOT NULL,
    hash BLOB NOT NULL UNIQUE,
    prefix TEXT NOT NULL,
    wrapped BLOB NOT NULL,
    may TEXT NOT NULL,
    made_at INTEGER NOT NULL DEFAULT (unixepoch()),
    used_at INTEGER
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS yuwang_calls (
    agent TEXT NOT NULL,
    at INTEGER NOT NULL DEFAULT (unixepoch()),
    tool TEXT NOT NULL,
    outcome TEXT NOT NULL,
    notes TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS yuwang_calls_of ON yuwang_calls (agent, at)";

/// What a key begins with. 200 bits follow, made by the app.
const MARK: &str = "ym_";
/// Of a key, that much is shown.
const SHOWN: usize = MARK.len() + 6;
/// A nonce, two keys of 32 bytes, and the tag.
const WRAPPED: usize = 12 + 64 + 16;
/// Characters of a name.
const MAX_NAME: usize = 40;
/// Of one user.
const MAX_AGENTS: i64 = 50;
/// Days that calls are remembered.
const CALLS_LAST: i64 = 90;
/// Calls that are shown at once.
const MOST_CALLS: i64 = 200;
const MAX_BODY: usize = 64 << 10;
/// Of a note that is opened for an agent. Two may be in memory at a time.
const MAX_FILE: u64 = 32 << 20;

pub struct Agents(Mutex<Connection>);

/// For the app and the command line, without anything secret.
pub struct Entry {
    pub id: String,
    pub user: String,
    pub name: String,
    pub prefix: String,
    may: String,
    made: i64,
    used: Option<i64>,
}

/// One call, for people to look at.
pub struct Called {
    at: i64,
    /// Local time.
    pub when: String,
    pub tool: String,
    pub outcome: String,
    pub notes: String,
}

const ENTRY: &str = "SELECT id, user, name, prefix, may, made_at, used_at FROM yuwang_agents";

fn entry(row: &Row<'_>) -> rusqlite::Result<Entry> {
    Ok(Entry {
        id: row.get(0)?,
        user: row.get(1)?,
        name: row.get(2)?,
        prefix: row.get(3)?,
        may: row.get(4)?,
        made: row.get(5)?,
        used: row.get(6)?,
    })
}

impl Agents {
    /// After [`Keys`](crate::keys::Keys): their table has to be there.
    pub fn open(path: &str) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch("PRAGMA busy_timeout = 5000;")?;
        db.execute_batch(SCHEMA)?;
        Ok(Self(Mutex::new(db)))
    }

    fn db(&self) -> MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Of one user, or all.
    pub fn list(&self, user: Option<&str>) -> rusqlite::Result<Vec<Entry>> {
        let db = self.db();
        let mut query = db.prepare(&format!("{ENTRY} WHERE ?1 IS NULL OR user = ?1 ORDER BY made_at, id"))?;
        let entries = query.query_map([user], entry)?;
        entries.collect()
    }

    /// What it had wrapped goes with it.
    pub fn remove(&self, id: &str) -> rusqlite::Result<usize> {
        self.db().execute("DELETE FROM yuwang_agents WHERE id = ?", [id])
    }

    /// The last calls, the newest first.
    pub fn calls(&self, id: &str) -> rusqlite::Result<Vec<Called>> {
        let db = self.db();
        let mut query = db.prepare(
            "SELECT at, strftime('%Y-%m-%d %H:%M', at, 'unixepoch', 'localtime'), tool, outcome, notes
             FROM yuwang_calls WHERE agent = ? ORDER BY at DESC, rowid DESC LIMIT ?",
        )?;
        let calls = query.query_map((id, MOST_CALLS), |row| {
            Ok(Called {
                at: row.get(0)?,
                when: row.get(1)?,
                tool: row.get(2)?,
                outcome: row.get(3)?,
                notes: row.get(4)?,
            })
        })?;
        calls.collect()
    }

    /// Calls that are too old, and those of agents that are gone.
    pub fn tidy(&self) -> rusqlite::Result<()> {
        let db = self.db();
        db.execute("DELETE FROM yuwang_agents WHERE user NOT IN (SELECT user FROM yuwang_keys)", [])?;
        db.execute(
            "DELETE FROM yuwang_calls
             WHERE at < unixepoch() - ? * 86400 OR agent NOT IN (SELECT id FROM yuwang_agents)",
            [CALLS_LAST],
        )?;
        Ok(())
    }
}

/* ----------------------------------- mcp --------------------------------- */

/// What the notes are, for the tools.
struct Notes(Arc<Agents>);

impl Host for Notes {
    /// An agent is good as long as its user has any key.
    fn agent(&self, key_hash: &[u8; 32]) -> Result<Option<Agent>> {
        self.0
            .db()
            .prepare_cached(
                "SELECT id, name, user, wrapped, may FROM yuwang_agents
                 WHERE hash = ? AND user IN (SELECT user FROM yuwang_keys)",
            )
            .and_then(|mut query| {
                query
                    .query_row([key_hash], |row| {
                        let (user, may): (String, String) = (row.get(2)?, row.get(4)?);
                        Ok(Agent {
                            id: row.get(0)?,
                            name: row.get(1)?,
                            place: format!("{user}/"),
                            wrapped: row.get(3)?,
                            // One that cannot be read allows nothing.
                            grant: Grant::parse(&may).unwrap_or_default(),
                        })
                    })
                    .optional()
            })
            .map_err(Error::internal)
    }

    fn kind(&self, item: &Item) -> Kind {
        let text = |name: &str| item.props.get(name).and_then(Value::as_str).unwrap_or_default().to_owned();
        let time = |name: &str| item.props.get(name).and_then(Value::as_f64).unwrap_or_default() as i64;
        let is = |name: &str| item.props.get(name) == Some(&Value::Bool(true));
        match item.kind.as_str() {
            // The app does not sync titles: they are the first line.
            "note" => Kind::Document(Info {
                title: String::new(),
                folder: Some(text("notebookId")).filter(|id| !id.is_empty()),
                created: time("createdAt"),
                updated: time("updatedAt"),
                pinned: is("pinned"),
                read_only: is("readOnly"),
                trashed: time("deletedAt") > 0,
            }),
            "notebook" => {
                let created = time("createdAt");
                Kind::Folder(Info { title: text("name"), created, updated: created, ..Info::default() })
            }
            _ => Kind::Other,
        }
    }

    fn called(&self, call: Call<'_>) {
        let db = self.0.db();
        let noted = db
            .execute(
                "INSERT INTO yuwang_calls (agent, tool, outcome, notes) VALUES (?, ?, ?, ?)",
                (&call.agent.id, call.tool, call.outcome, call.items.join(" ")),
            )
            .and_then(|_| {
                db.execute("UPDATE yuwang_agents SET used_at = unixepoch() WHERE id = ?", [&call.agent.id])
            });
        // The answer is not kept back for that.
        if let Err(error) = noted {
            eprintln!("yuwang-server: a call of an agent was not noted: {error}");
        }
    }
}

const NAMES: Names = Names { document: "note", documents: "notes", folder: "notebook", folders: "notebooks" };

/// To be mounted at `/mcp`, and what the keys opened.
pub fn endpoint(
    core: &Arc<Core>,
    agents: Arc<Agents>,
    data: &str,
    proxies: usize,
) -> std::result::Result<(Router, Sessions<Reader>), Box<dyn StdError>> {
    let core = core.clone();
    let source = Source {
        // A connection of its own: a long search does not keep the sync waiting.
        store: Arc::new(SqliteStore::open(data)?),
        fetch: Arc::new(move |place, name| core.read_blob(place.trim_end_matches('/'), name, MAX_FILE)),
        script: Arc::new(Script::with_threads(1, None)?),
    };
    let (endpoint, _) = reading(Arc::new(Notes(agents)), source, NAMES)?;
    let options = Options {
        name: "yuwang".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        instructions: Some(format!("The notes of one person, in the app 鱼忘. {INSTRUCTIONS}")),
        proxies,
        // A small server, that the sync needs as well.
        max_running: 2,
        max_open: 8,
        ..Options::default()
    };
    Ok(endpoint.options(options).build())
}

/* ---------------------------------- http --------------------------------- */

#[derive(Deserialize)]
struct New {
    name: String,
    hash: String,
    prefix: String,
    wrapped: String,
    may: Value,
}

#[derive(Deserialize)]
struct Change {
    name: Option<String>,
    may: Option<Value>,
}

fn read<'a, T: Deserialize<'a>>(body: &'a [u8]) -> Result<T> {
    serde_json::from_slice(body).map_err(|error| Error::bad_request(error.to_string()))
}

fn name_of(name: &str) -> Result<&str> {
    let name = name.trim();
    let good = (1..=MAX_NAME).contains(&name.chars().count()) && !name.chars().any(char::is_control);
    good.then_some(name).ok_or_else(|| Error::bad_request(format!("name must be 1 to {MAX_NAME} characters")))
}

/// Only what can be read again is stored.
fn may_of(may: &Value) -> Result<String> {
    let may = may.to_string();
    Grant::parse(&may).map_err(|error| Error::bad_request(format!("may: {error}")))?;
    Ok(may)
}

fn hash_of(hex: &str) -> Option<Vec<u8>> {
    let good = hex.len() == 64 && hex.bytes().all(|byte| byte.is_ascii_hexdigit());
    good.then(|| (0..64).step_by(2).filter_map(|at| u8::from_str_radix(&hex[at..at + 2], 16).ok()).collect())
}

/// What the app needs to look after agents.
#[derive(Clone)]
pub struct Desk {
    pub core: Arc<Core>,
    pub agents: Arc<Agents>,
    pub sessions: Sessions<Reader>,
}

impl Desk {
    fn forget(&self, user: &str, id: &str) -> Result<()> {
        let query = "SELECT hash FROM yuwang_agents WHERE id = ? AND user = ?";
        let hash = self.agents.db().query_row(query, (id, user), |row| row.get::<_, [u8; 32]>(0)).optional();
        if let Some(hash) = hash.map_err(Error::internal)? {
            self.sessions.forget(&hash);
        }
        Ok(())
    }

    fn answer(&self, method: &Method, id: &str, what: &str, headers: &HeaderMap, body: &[u8]) -> Result<Value> {
        let refused = || Error::new(ErrorCode::Unauthenticated, "No key, or not one of this server");
        let user = bearer(headers).map(|key| self.core.host().keys.user(key)).transpose();
        let user = user.map_err(Error::internal)?.flatten().ok_or_else(refused)?;
        let missing = || Error::new(ErrorCode::NotFound, "No such agent");
        let there = |changed: usize| if changed == 1 { Ok(json!({})) } else { Err(missing()) };
        match (method == Method::POST, id, what) {
            (false, "", "") => {
                let agents = self.agents.list(Some(&user)).map_err(Error::internal)?;
                let said = agents.into_iter().map(|it| {
                    json!({
                        "id": it.id, "name": it.name, "prefix": it.prefix, "made": it.made, "used": it.used,
                        "may": serde_json::from_str::<Value>(&it.may).unwrap_or_default(),
                    })
                });
                Ok(json!({ "agents": said.collect::<Vec<_>>() }))
            }
            (true, "", "") => {
                let New { name, hash, prefix, wrapped, may } = read(body)?;
                let (name, may) = (name_of(&name)?, may_of(&may)?);
                let hash = hash_of(&hash).ok_or_else(|| Error::bad_request("hash must be 64 hex digits"))?;
                let plain = |byte: u8| byte.is_ascii_alphanumeric() || byte == b'_';
                if prefix.len() != SHOWN || !prefix.starts_with(MARK) || !prefix.bytes().all(plain) {
                    return Err(Error::bad_request(format!("prefix must be {MARK} and 6 characters")));
                }
                let wrapped = BASE64_STANDARD.decode(wrapped).ok().filter(|it| it.len() == WRAPPED);
                let wrapped =
                    wrapped.ok_or_else(|| Error::bad_request(format!("wrapped must be {WRAPPED} bytes")))?;
                let id = random(16)?;
                let added = self.agents.db().execute(
                    "INSERT INTO yuwang_agents (id, user, name, hash, prefix, wrapped, may)
                     SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7
                     WHERE (SELECT count(*) FROM yuwang_agents WHERE user = ?2) < ?8",
                    (&id, &user, name, hash, prefix, wrapped, may, MAX_AGENTS),
                );
                match added.map_err(Error::internal)? {
                    0 => Err(Error::bad_request(format!("No more than {MAX_AGENTS}"))),
                    _ => Ok(json!({ "id": id })),
                }
            }
            (true, id, "") => {
                let Change { name, may } = read(body)?;
                let name = name.as_deref().map(name_of).transpose()?;
                let may = may.as_ref().map(may_of).transpose()?;
                let changed = self.agents.db().execute(
                    "UPDATE yuwang_agents SET name = coalesce(?3, name), may = coalesce(?4, may)
                     WHERE id = ?1 AND user = ?2",
                    (id, &user, name, may),
                );
                there(changed.map_err(Error::internal)?)
            }
            (true, id, "remove") => {
                self.forget(&user, id)?;
                let removed = self
                    .agents
                    .db()
                    .execute("DELETE FROM yuwang_agents WHERE id = ? AND user = ?", (id, &user))
                    .map_err(Error::internal)?;
                there(removed)
            }
            (false, id, "calls") => {
                let agents = self.agents.list(Some(&user)).map_err(Error::internal)?;
                agents.iter().find(|it| it.id == id).ok_or_else(missing)?;
                let calls = self.agents.calls(id).map_err(Error::internal)?.into_iter().map(|it| {
                    let notes: Vec<&str> = it.notes.split_whitespace().collect();
                    json!({ "at": it.at, "tool": it.tool, "outcome": it.outcome, "notes": notes })
                });
                Ok(json!({ "calls": calls.collect::<Vec<_>>() }))
            }
            _ => Err(Error::new(ErrorCode::NotFound, "No such route")),
        }
    }
}

async fn handle(
    desk: Desk,
    method: Method,
    id: String,
    what: String,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let work = tokio::task::spawn_blocking(move || desk.answer(&method, &id, &what, &headers, &body));
    match work.await.unwrap_or_else(|error| Err(Error::internal(error))) {
        Ok(value) => {
            let json = (header::CONTENT_TYPE, "application/json; charset=utf-8");
            ([json, (header::CACHE_CONTROL, "no-store")], value.to_string()).into_response()
        }
        Err(error) => error.into_response(),
    }
}

/// To be mounted at `/api/agents`.
pub fn router(desk: Desk) -> Router {
    let top =
        |State(desk), method, headers, body| handle(desk, method, String::new(), String::new(), headers, body);
    let one =
        |State(desk), Path(id), method, headers, body| handle(desk, method, id, String::new(), headers, body);
    let more = |State(desk), Path((id, what)): Path<(String, String)>, method, headers, body| {
        handle(desk, method, id, what, headers, body)
    };
    Router::new()
        .route("/", get(top).post(top))
        .route("/{id}", post(one))
        .route("/{id}/{what}", get(more).post(more))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .with_state(desk)
}
