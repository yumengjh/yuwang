//! AI tools that may read the notes, and change them, over MCP, at `/mcp`. Each has a key that
//! the app makes, and a grant that says what it may do. The app looks after
//! them at `/api/agents`. Platforms that cannot be given a key sign in
//! instead: `logins.rs`. See docs/mcp.md.

use std::collections::HashMap;
use std::error::Error as StdError;
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, PoisonError};

use axum::body::Bytes;
use axum::extract::{DefaultBodyLimit, Path, State};
use axum::http::{header, HeaderMap, Method};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::Router;
use base64::prelude::{Engine, BASE64_STANDARD};
use rusqlite::{Connection, OptionalExtension, Row};
use serde::Deserialize;
use serde_json::{json, Map, Value};
use yueditor_mcp::host::{Agent, Call, Host, Info, Kind};
use yueditor_mcp::http::{Options, Sessions};
use yueditor_mcp::library::Item;
use yueditor_mcp::oauth::OAuth;
use yueditor_mcp::policy::{Grant, OwnAction};
use yueditor_mcp::script::{self, Script};
use yueditor_mcp::tools::{self, Names, INSTRUCTIONS, WRITING};
use yueditor_mcp::view::{Reader, Source};
use yueditor_mcp::write::Keep;
use yueditor_server::storage::SqliteStore;
use yueditor_server::{Error, ErrorCode, Result};

use crate::keys::random;
use crate::logins;
use crate::news;
use crate::server::{bearer, Core, Who};

/// `wrapped`: the keys of the notes, which only the key of the agent opens.
/// `calls` has never what was asked or answered. `wrong`: what kind of error it was,
/// in words of the tools; `ms`: how long it took. Calls from before have neither.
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
    notes TEXT NOT NULL,
    ms INTEGER,
    wrong TEXT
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
pub const MAX_AGENTS: i64 = 50;
/// Days that calls are remembered.
const CALLS_LAST: i64 = 90;
/// Calls that are shown at once.
const MOST_CALLS: i64 = 200;
/// Days that are summed up, as in the assistant.
const USES_OF: i64 = 30;
/// Seconds after which a call is no other try of the one before.
const TRIES_WITHIN: i64 = 600;
/// Kinds of errors that are told of one tool.
const MOST_WRONG: usize = 8;
const MAX_BODY: usize = 64 << 10;
/// Of a note that is opened for an agent. Two may be in memory at a time.
const MAX_FILE: u64 = 32 << 20;

pub struct Agents {
    db: Mutex<Connection>,
    /// Where tokens are good, once there may be any: see `logins.rs`.
    pub resource: OnceLock<String>,
}

/// For the app and the command line, without anything secret.
pub struct Entry {
    pub id: String,
    pub user: String,
    pub name: String,
    pub prefix: String,
    may: String,
    made: i64,
    used: Option<i64>,
    /// Signed in instead of having a key.
    pub login: Option<Signed>,
}

pub struct Signed {
    /// What vouches for it; empty: nothing does.
    pub host: String,
    /// Without a token that could be renewed, it has to sign in again.
    over: bool,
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

/// How one agent got on with one tool.
#[derive(Default)]
struct Use {
    calls: i64,
    failed: i64,
    /// It worked, but not at the first try.
    again: i64,
    /// The most tries that it took.
    most: i64,
    ms: i64,
    slowest: i64,
    why: HashMap<String, i64>,
    /// Since it last worked, and when that was.
    misses: i64,
    last: i64,
}

impl Use {
    fn add(&mut self, at: i64, ms: i64, wrong: Option<String>) {
        if at - self.last > TRIES_WITHIN {
            self.misses = 0;
        }
        self.last = at;
        self.calls += 1;
        self.ms += ms;
        self.slowest = self.slowest.max(ms);
        if let Some(wrong) = wrong {
            self.failed += 1;
            self.misses += 1;
            *self.why.entry(wrong).or_default() += 1;
        } else {
            self.again += i64::from(self.misses > 0);
            self.most = self.most.max(self.misses + 1);
            self.misses = 0;
        }
    }

    /// As `ToolUse` of the assistant (packages/agent/src/run/tried.ts of the editor).
    fn told(self, tool: &str, by: &str) -> Value {
        let mut why: Vec<_> = self.why.into_iter().collect();
        why.sort_by(|a, b| b.1.cmp(&a.1).then_with(|| a.0.cmp(&b.0)));
        why.truncate(MOST_WRONG);
        json!({
            "tool": tool, "by": by, "calls": self.calls, "failed": self.failed, "again": self.again,
            "most": self.most, "ms": self.ms, "slowest": self.slowest,
            "why": why.into_iter().map(|(wrong, count)| (wrong, count.into())).collect::<Map<_, _>>(),
        })
    }
}

const ENTRY: &str = "SELECT id, user, name, prefix, may, made_at, used_at, host,
    (SELECT max(until) FROM yuwang_tokens WHERE agent = id AND refresh)
    FROM yuwang_agents LEFT JOIN yuwang_logins ON agent = id";

fn entry(row: &Row<'_>) -> rusqlite::Result<Entry> {
    Ok(Entry {
        id: row.get(0)?,
        user: row.get(1)?,
        name: row.get(2)?,
        prefix: row.get(3)?,
        may: row.get(4)?,
        made: row.get(5)?,
        used: row.get(6)?,
        login: row.get::<_, Option<String>>(7)?.map(|host| {
            let until: Option<i64> = row.get(8).unwrap_or_default();
            Signed { host, over: until.is_none_or(|until| until <= now()) }
        }),
    })
}

/// Milliseconds since 1970.
pub fn now() -> i64 {
    let since = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH);
    since.map_or(i64::MAX, |since| since.as_millis() as i64)
}

impl Agents {
    /// After [`Keys`](crate::keys::Keys): their table has to be there.
    pub fn open(path: &str) -> rusqlite::Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch("PRAGMA busy_timeout = 5000;")?;
        db.execute_batch(SCHEMA)?;
        // A table from before.
        if db.prepare("SELECT ms, wrong FROM yuwang_calls").is_err() {
            db.execute_batch(
                "ALTER TABLE yuwang_calls ADD COLUMN ms INTEGER; ALTER TABLE yuwang_calls ADD COLUMN wrong TEXT",
            )?;
        }
        db.execute_batch(logins::SCHEMA)?;
        Ok(Self { db: Mutex::new(db), resource: OnceLock::new() })
    }

    pub fn db(&self) -> MutexGuard<'_, Connection> {
        self.db.lock().unwrap_or_else(PoisonError::into_inner)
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
        let db = self.db();
        let removed = db.execute("DELETE FROM yuwang_agents WHERE id = ?", [id])?;
        db.execute_batch(logins::ORPHANS)?;
        Ok(removed)
    }

    /// All that a login has, by their hashes.
    pub fn tokens(&self, id: &str) -> rusqlite::Result<Vec<[u8; 32]>> {
        let db = self.db();
        let mut query = db.prepare("SELECT hash FROM yuwang_tokens WHERE agent = ?")?;
        let hashes = query.query_map([id], |row| row.get(0))?;
        hashes.collect()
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

    /// How all agents of a user got on with the tools, for whoever makes them.
    fn uses(&self, user: &str) -> rusqlite::Result<Vec<Value>> {
        let db = self.db();
        let mut query = db.prepare(
            "SELECT agent, name, tool, at, ms, outcome, wrong FROM yuwang_calls JOIN yuwang_agents ON id = agent
             WHERE user = ? AND at >= unixepoch() - ? * 86400 AND ms IS NOT NULL ORDER BY at, yuwang_calls.rowid",
        )?;
        let mut rows = query.query((user, USES_OF))?;
        let mut uses: HashMap<(String, String), (String, Use)> = HashMap::new();
        while let Some(row) = rows.next()? {
            let outcome: String = row.get(5)?;
            let wrong: Option<String> = row.get(6)?;
            // What nobody described is told by its kind.
            let wrong = (outcome != "ok").then(|| wrong.filter(|it| !it.is_empty()).unwrap_or(outcome));
            let of = (row.get::<_, String>(0)?, row.get::<_, String>(2)?);
            let name: String = row.get(1)?;
            let (_, each) = uses.entry(of).or_insert_with(|| (name, Use::default()));
            each.add(row.get(3)?, row.get(4)?, wrong);
        }
        Ok(uses.into_iter().map(|((_, tool), (name, each))| each.told(&tool, &name)).collect())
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
        db.execute_batch(logins::ORPHANS)?;
        db.execute("DELETE FROM yuwang_tokens WHERE until <= ?", [now()])?;
        Ok(())
    }
}

/* ----------------------------------- mcp --------------------------------- */

/// What the notes are, for the tools.
struct Notes(Arc<Agents>);

impl Host for Notes {
    /// An agent is good as long as its user has any key.
    fn agent(&self, key_hash: &[u8; 32]) -> Result<Option<Agent>> {
        const KEY: &str = "SELECT id, name, user, wrapped, may FROM yuwang_agents
             WHERE hash = ?1 AND user IN (SELECT user FROM yuwang_keys)";
        const TOKEN: &str = "SELECT id, name, user, t.wrapped, may FROM yuwang_tokens t
             JOIN yuwang_logins l ON l.agent = t.agent JOIN yuwang_agents ON id = t.agent
             WHERE t.hash = ?1 AND NOT refresh AND until > ?2 AND resource = ?3
             AND user IN (SELECT user FROM yuwang_keys)";
        let read = |row: &Row<'_>| {
            let (user, may): (String, String) = (row.get(2)?, row.get(4)?);
            Ok(Agent {
                id: row.get(0)?,
                name: row.get(1)?,
                place: format!("{user}/"),
                wrapped: row.get(3)?,
                // One that cannot be read allows nothing.
                grant: Grant::parse_with(&may, OWN).unwrap_or_default(),
            })
        };
        let db = self.0.db();
        let by_key = || db.prepare_cached(KEY)?.query_row([key_hash], read).optional();
        let by_token = || {
            let Some(resource) = self.0.resource.get() else { return Ok(None) };
            db.prepare_cached(TOKEN)?.query_row((key_hash, now(), resource), read).optional()
        };
        by_key().and_then(|found| found.map_or_else(by_token, |agent| Ok(Some(agent)))).map_err(Error::internal)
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
                inbox: is("inbox"),
                no_todos: is("noTodos"),
            }),
            "notebook" => {
                let created = time("createdAt");
                Kind::Folder(Info {
                    title: text("name"),
                    created,
                    updated: created,
                    no_todos: is("noTodos"),
                    ..Info::default()
                })
            }
            _ => Kind::Other,
        }
    }

    /// The fields are those of `SyncedNote` and `Notebook` in the app, which
    /// leaves out what is not set.
    fn item(&self, kind: &Kind, was: Option<&Item>) -> Option<(String, Map<String, Value>)> {
        let mut props = was.map(|item| item.props.clone()).unwrap_or_default();
        let mut set = |name: &str, value: Option<Value>| match value {
            Some(value) => drop(props.insert(name.into(), value)),
            None => drop(props.remove(name)),
        };
        let name = match kind {
            Kind::Document(info) => {
                set("notebookId", Some(info.folder.clone().unwrap_or_default().into()));
                set("createdAt", Some(info.created.into()));
                set("updatedAt", Some(info.updated.into()));
                set("pinned", Some(info.pinned.into()));
                set("readOnly", info.read_only.then_some(Value::Bool(true)));
                set("inbox", info.inbox.then_some(Value::Bool(true)));
                let deleted = was.and_then(|item| item.props.get("deletedAt")).cloned();
                set("deletedAt", info.trashed.then(|| deleted.unwrap_or_else(|| info.updated.into())));
                "note"
            }
            Kind::Folder(info) => {
                set("name", Some(info.title.as_str().into()));
                set("createdAt", Some(info.created.into()));
                "notebook"
            }
            Kind::Other => return None,
        };
        Some((name.into(), props))
    }

    fn called(&self, call: Call<'_>) {
        let db = self.0.db();
        let noted = db
            .execute(
                "INSERT INTO yuwang_calls (agent, tool, outcome, notes, ms, wrong) VALUES (?, ?, ?, ?, ?, ?)",
                (
                    &call.agent.id,
                    call.tool,
                    call.outcome,
                    call.items.join(" "),
                    i64::try_from(call.ms).unwrap_or(i64::MAX),
                    Some(call.wrong).filter(|it| !it.is_empty()),
                ),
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

/// What agents write goes the way of what devices send.
struct Synced(Arc<Core>, news::Shared);

impl Keep for Synced {
    fn push(&self, place: &str, doc: &str, body: &str) -> Result<String> {
        let user = place.trim_end_matches('/');
        let answer = self.0.push(&Who::User(user.into()), &format!("{place}{doc}"), body)?;
        self.1.tell(user);
        Ok(answer)
    }

    fn put(&self, place: &str, name: &str, bytes: &[u8]) -> Result<()> {
        self.0.write_blob(place.trim_end_matches('/'), name, bytes)
    }
}

const NAMES: Names = Names {
    document: "note",
    documents: "notes",
    folder: Some(("notebook", "notebooks")),
    // As the app calls the one that it begins.
    todos: Some("待办"),
    stickers: true,
};

/// What a key can be allowed beside the actions of the editor's own tools.
pub const OWN: &[OwnAction] = &[tools::TODOS[0], tools::STICKERS[0]];

/// To be mounted at `/mcp`, and what the keys opened.
pub fn endpoint(
    core: &Arc<Core>,
    agents: Arc<Agents>,
    data: &str,
    proxies: usize,
    oauth: Option<&OAuth>,
    news: news::Shared,
) -> std::result::Result<(Router, Sessions<Reader>), Box<dyn StdError>> {
    let keep = Arc::new(Synced(core.clone(), news));
    let core = core.clone();
    let source = Source {
        // A connection of its own: a long search does not keep the sync waiting.
        store: Arc::new(SqliteStore::open(data)?),
        fetch: Arc::new(move |place, name| core.read_blob(place.trim_end_matches('/'), name, MAX_FILE)),
        script: Arc::new(Script::with_threads(1, Some(&[script::TODOS, script::TIMETABLE, script::BOARD, script::MATH, script::MERMAID].join("\n")))?),
        keep: Some(keep),
        ledger: Arc::default(),
    };
    let (endpoint, _) = tools::endpoint(Arc::new(Notes(agents)), source, NAMES)?;
    let options = Options {
        name: "yuwang".into(),
        version: env!("CARGO_PKG_VERSION").into(),
        instructions: Some(format!("The notes of one person, in the app 鱼忘. {INSTRUCTIONS} {WRITING}")),
        proxies,
        // A small server, that the sync needs as well.
        max_running: 2,
        max_open: 8,
        resource_metadata: oauth.map(OAuth::metadata),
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

/// An answer to one that wants to sign in: a yes says all of this.
#[derive(Deserialize)]
#[serde(untagged)]
enum Answered {
    Yes { name: String, secret: String, wrapped: String, may: Value },
    No { refused: bool },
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
    Grant::parse_with(&may, OWN).map_err(|error| Error::bad_request(format!("may: {error}")))?;
    Ok(may)
}

fn wrapped_of(base64: &str) -> Result<Vec<u8>> {
    let bytes = BASE64_STANDARD.decode(base64).ok().filter(|it| it.len() == WRAPPED);
    bytes.ok_or_else(|| Error::bad_request(format!("wrapped must be {WRAPPED} bytes")))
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
    pub oauth: Option<OAuth>,
    pub news: news::Shared,
}

impl Desk {
    fn forget(&self, user: &str, id: &str) -> Result<()> {
        let query = "SELECT hash FROM yuwang_agents WHERE id = ? AND user = ?";
        let hash = self.agents.db().query_row(query, (id, user), |row| row.get::<_, [u8; 32]>(0)).optional();
        if let Some(hash) = hash.map_err(Error::internal)? {
            self.sessions.forget(&hash);
            let tokens = self.agents.tokens(id).map_err(Error::internal)?;
            tokens.iter().for_each(|hash| self.sessions.forget(hash));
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
                        "login": it.login.map(|login| json!({ "host": login.host, "over": login.over })),
                    })
                });
                // `context`: keys can be allowed what the assistant knows, and the stickers. A server from
                // before refuses such rules, so the app looks for this first. `begins`: it tells the
                // instructions when a key connects, and knows the rule that turns that off.
                Ok(json!({
                    "agents": said.collect::<Vec<_>>(), "signIn": self.oauth.is_some(), "context": true, "begins": true,
                }))
            }
            // An id has 16 letters: this is none.
            (false, "", "uses") => Ok(json!({ "uses": self.agents.uses(&user).map_err(Error::internal)? })),
            (true, "", "") => {
                let New { name, hash, prefix, wrapped, may } = read(body)?;
                let (name, may) = (name_of(&name)?, may_of(&may)?);
                let hash = hash_of(&hash).ok_or_else(|| Error::bad_request("hash must be 64 hex digits"))?;
                let plain = |byte: u8| byte.is_ascii_alphanumeric() || byte == b'_';
                if prefix.len() != SHOWN || !prefix.starts_with(MARK) || !prefix.bytes().all(plain) {
                    return Err(Error::bad_request(format!("prefix must be {MARK} and 6 characters")));
                }
                let wrapped = wrapped_of(&wrapped)?;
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
            // Neither is this one.
            (posts, "connect", code) if !code.is_empty() => {
                let gone = || Error::new(ErrorCode::NotFound, "Nobody waits with this code");
                let oauth = self.oauth.as_ref().ok_or_else(gone)?;
                if !posts {
                    return oauth.find(&user, code).map(|asking| logins::told(&asking)).ok_or_else(gone);
                }
                let done = match read(body)? {
                    Answered::Yes { name, secret, wrapped, may } => {
                        may_of(&may)?;
                        let terms = json!({ "user": user, "name": name_of(&name)?, "may": may });
                        oauth.approve(&user, code, secret, wrapped_of(&wrapped)?, terms)?
                    }
                    Answered::No { refused } => refused && oauth.refuse(&user, code),
                };
                if done {
                    Ok(json!({}))
                } else {
                    Err(gone())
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
                self.agents.db().execute_batch(logins::ORPHANS).map_err(Error::internal)?;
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
    let uses =
        |State(desk), method, headers, body| handle(desk, method, String::new(), "uses".into(), headers, body);
    let one =
        |State(desk), Path(id), method, headers, body| handle(desk, method, id, String::new(), headers, body);
    let more = |State(desk), Path((id, what)): Path<(String, String)>, method, headers, body| {
        handle(desk, method, id, what, headers, body)
    };
    Router::new()
        .route("/", get(top).post(top))
        .route("/news", get(news::news))
        .route("/uses", get(uses))
        .route("/{id}", post(one))
        .route("/{id}/{what}", get(more).post(more))
        .layer(DefaultBodyLimit::max(MAX_BODY))
        .with_state(desk)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The table as it was before, with a call in it.
    const BEFORE: &str = "
CREATE TABLE yuwang_keys (user TEXT);
CREATE TABLE yuwang_calls (
    agent TEXT NOT NULL, at INTEGER NOT NULL DEFAULT (unixepoch()),
    tool TEXT NOT NULL, outcome TEXT NOT NULL, notes TEXT NOT NULL
);
INSERT INTO yuwang_calls (agent, tool, outcome, notes) VALUES ('a', 'read_note', 'ok', '')";

    #[test]
    fn how_the_tools_went() {
        let path = std::env::temp_dir().join(format!("yuwang-uses-{}.db", std::process::id()));
        let path = path.to_str().unwrap();
        let _ = std::fs::remove_file(path);
        Connection::open(path).unwrap().execute_batch(BEFORE).unwrap();
        drop(Agents::open(path).unwrap());
        // Once more: the columns are there already.
        let agents = Agents::open(path).unwrap();
        let add = |ago: i64, outcome: &str, ms: i64, wrong: Option<&str>| {
            let call = "INSERT INTO yuwang_calls (agent, at, tool, outcome, notes, ms, wrong)
                VALUES ('a', unixepoch() - ?, 'edit_note', ?, '', ?, ?)";
            agents.db().execute(call, (ago, outcome, ms, wrong)).unwrap();
        };
        let named = "INSERT INTO yuwang_agents (id, user, name, hash, prefix, wrapped, may)
            VALUES ('a', 'ann', 'A', x'00', '', x'00', '{}')";
        agents.db().execute_batch(named).unwrap();
        assert_eq!(agents.uses("ann").unwrap(), [] as [Value; 0], "from before nobody knows");
        add(40 * 86_400, "ok", 9, None);
        // An hour later it is another piece of work.
        add(7200, "arguments", 10, Some("Missing"));
        add(3600, "ok", 10, None);
        add(50, "missing", 10, Some("There is no …"));
        add(40, "missing", 10, Some("There is no …"));
        add(30, "failed", 500, None);
        add(20, "ok", 60, None);
        let said = json!({
            "tool": "edit_note", "by": "A", "calls": 6, "failed": 4, "again": 1, "most": 4,
            "ms": 600, "slowest": 500, "why": { "There is no …": 2, "Missing": 1, "failed": 1 },
        });
        assert_eq!(agents.uses("ann").unwrap(), [said]);
        assert_eq!(agents.uses("bob").unwrap(), [] as [Value; 0]);
        std::fs::remove_file(path).unwrap();
    }
}
