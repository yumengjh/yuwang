//! AI tools that sign in (claude.ai, ChatGPT) instead of being given a key.
//! The protocol is `yueditor_mcp::oauth`; here is what is kept of it, and the
//! page in the browser. Each is an agent like the others, with tokens in the
//! place of its key.

use std::sync::{Arc, OnceLock};

use rusqlite::OptionalExtension;
use serde_json::Value;
use yueditor_mcp::http::Sessions;
use yueditor_mcp::oauth::{escape, known, Approval, Login, Logins, OAuth, Options, Page, Tokens};
use yueditor_mcp::policy::Grant;
use yueditor_mcp::tools::TODOS;
use yueditor_mcp::view::Reader;
use yueditor_server::{Error, Result};

use crate::agents::{Agents, MAX_AGENTS};
use crate::keys::random;

/// Of a token only the SHA-256, and the keys of the notes that it opens.
/// `turn`: how often the login was renewed. Used ones stay, to be recognized.
pub const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS yuwang_logins (
    agent TEXT NOT NULL PRIMARY KEY,
    client TEXT NOT NULL,
    host TEXT NOT NULL,
    resource TEXT NOT NULL,
    turn INTEGER NOT NULL,
    turned_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS yuwang_tokens (
    hash BLOB NOT NULL PRIMARY KEY,
    agent TEXT NOT NULL,
    refresh INTEGER NOT NULL,
    turn INTEGER NOT NULL,
    wrapped BLOB NOT NULL,
    until INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS yuwang_tokens_of ON yuwang_tokens (agent, refresh, until)";

/// What belonged to an agent that is gone.
pub const ORPHANS: &str = "
DELETE FROM yuwang_tokens WHERE agent NOT IN (SELECT id FROM yuwang_agents);
DELETE FROM yuwang_logins WHERE agent NOT IN (SELECT id FROM yuwang_agents);";

pub struct Settings {
    pub public: String,
    pub proxies: usize,
    pub register: bool,
}

struct Kept {
    agents: Arc<Agents>,
    /// What the tokens opened: there only after this.
    sessions: Arc<OnceLock<Sessions<Reader>>>,
}

pub fn open(settings: Settings, agents: Arc<Agents>, sessions: Arc<OnceLock<Sessions<Reader>>>) -> Result<OAuth> {
    let Settings { public, proxies, register } = settings;
    let options =
        Options { public, path: "/mcp".into(), name: "鱼忘".into(), proxies, register, spare: known(), page };
    let oauth = OAuth::new(options, Arc::new(Kept { agents: agents.clone(), sessions }))?;
    let _ = agents.resource.set(oauth.resource().into());
    Ok(oauth)
}

fn add(db: &rusqlite::Connection, agent: &str, turn: i64, tokens: &Tokens) -> rusqlite::Result<()> {
    for (refresh, it) in [(false, &tokens.access), (true, &tokens.refresh)] {
        db.execute(
            "INSERT INTO yuwang_tokens (hash, agent, refresh, turn, wrapped, until) VALUES (?, ?, ?, ?, ?, ?)",
            (it.hash, agent, refresh, turn, &it.wrapped, it.until),
        )?;
    }
    Ok(())
}

/// Whether what a person allowed has ended by itself.
fn ended(may: &str, now: i64) -> bool {
    Grant::parse_with(may, TODOS).map_or(true, |may| may.expires().is_some_and(|until| until <= now))
}

impl Kept {
    /// One that was here before and has to sign in again: the same client, of the same user.
    fn before(db: &rusqlite::Connection, user: &str, client: &str, now: i64) -> rusqlite::Result<Option<String>> {
        let mut query = db.prepare(
            "SELECT id, may, (SELECT max(until) FROM yuwang_tokens WHERE agent = id AND refresh)
             FROM yuwang_agents JOIN yuwang_logins ON agent = id
             WHERE user = ? AND client = ? ORDER BY made_at DESC",
        )?;
        let mut rows = query.query((user, client))?;
        while let Some(row) = rows.next()? {
            let (id, may, until): (String, String, Option<i64>) = (row.get(0)?, row.get(1)?, row.get(2)?);
            if until.is_none_or(|until| until <= now) || ended(&may, now) {
                return Ok(Some(id));
            }
        }
        Ok(None)
    }

    fn enter(&self, it: &Approval, tokens: &Tokens, now: i64) -> rusqlite::Result<Option<String>> {
        let text = |name: &str| it.terms[name].as_str().unwrap_or_default().to_owned();
        let (user, name, may) = (text("user"), text("name"), it.terms["may"].to_string());
        let (Ok(new), Ok(hash)) = (random(16), random(32)) else { return Ok(None) };
        let mut db = self.agents.db();
        let db = db.transaction()?;
        let count = |query: &str| db.query_row(query, [&user], |row| row.get::<_, i64>(0));
        // Their key may have been taken away since they said yes.
        if count("SELECT count(*) FROM yuwang_keys WHERE user = ?")? == 0 {
            return Ok(None);
        }
        let id = match Self::before(&db, &user, &it.client.id, now)? {
            Some(id) => {
                db.execute("UPDATE yuwang_agents SET name = ?, may = ? WHERE id = ?", (&name, &may, &id))?;
                db.execute("DELETE FROM yuwang_tokens WHERE agent = ?", [&id])?;
                db.execute("DELETE FROM yuwang_logins WHERE agent = ?", [&id])?;
                id
            }
            None if count("SELECT count(*) FROM yuwang_agents WHERE user = ?")? >= MAX_AGENTS => return Ok(None),
            None => {
                // No key has this for its hash: only tokens let it in.
                db.execute(
                    "INSERT INTO yuwang_agents (id, user, name, hash, prefix, wrapped, may)
                     VALUES (?, ?, ?, ?, '', x'', ?)",
                    (&new, &user, &name, hash.as_bytes(), &may),
                )?;
                new
            }
        };
        db.execute(
            "INSERT INTO yuwang_logins (agent, client, host, resource, turn, turned_at) VALUES (?, ?, ?, ?, 0, ?)",
            (&id, &it.client.id, it.client.host.as_deref().unwrap_or_default(), &it.resource, now),
        )?;
        add(&db, &id, 0, tokens)?;
        db.commit()?;
        Ok(Some(id))
    }
}

impl Kept {
    fn turn(&self, login: &str, last: i64, turn: i64, tokens: &Tokens, now: i64) -> rusqlite::Result<bool> {
        let mut db = self.agents.db();
        let db = db.transaction()?;
        // Asked again with an old token, the time of that turn stays: it is not to go on for ever.
        let changed = db.execute(
            "UPDATE yuwang_logins SET turn = ?3, turned_at = iif(turn = ?3, turned_at, ?4)
             WHERE agent = ?1 AND turn = ?2",
            (login, last, turn, now),
        )?;
        if changed == 0 {
            return Ok(false);
        }
        db.execute("DELETE FROM yuwang_tokens WHERE agent = ? AND until <= ?", (login, now))?;
        add(&db, login, turn, tokens)?;
        db.commit()?;
        Ok(true)
    }
}

impl Logins for Kept {
    fn begin(&self, approval: &Approval, tokens: &Tokens, now: i64) -> Result<Option<String>> {
        self.enter(approval, tokens, now).map_err(Error::internal)
    }

    fn find(&self, refresh: &[u8; 32]) -> Result<Option<Login>> {
        let found = self
            .agents
            .db()
            .query_row(
                "SELECT l.agent, client, resource, t.wrapped, until, t.turn, l.turn, turned_at, may
                 FROM yuwang_tokens t JOIN yuwang_logins l ON l.agent = t.agent JOIN yuwang_agents ON id = l.agent
                 WHERE t.hash = ? AND refresh AND user IN (SELECT user FROM yuwang_keys)",
                [refresh],
                |row| {
                    let login = Login {
                        id: row.get(0)?,
                        client_id: row.get(1)?,
                        resource: row.get(2)?,
                        wrapped: row.get(3)?,
                        until: row.get(4)?,
                        turn: row.get(5)?,
                        last_turn: row.get(6)?,
                        turned_at: row.get(7)?,
                    };
                    Ok((login, row.get::<_, String>(8)?))
                },
            )
            .optional()
            .map_err(Error::internal)?;
        // A yes that has run out: the platform has to ask again.
        Ok(found.filter(|(_, may)| !ended(may, crate::agents::now())).map(|(login, _)| login))
    }

    fn renew(&self, login: &str, last: i64, turn: i64, tokens: &Tokens, now: i64) -> Result<bool> {
        self.turn(login, last, turn, tokens, now).map_err(Error::internal)
    }

    fn end(&self, login: &str) -> Result<()> {
        let hashes = self.agents.tokens(login).map_err(Error::internal)?;
        self.agents.db().execute("DELETE FROM yuwang_tokens WHERE agent = ?", [login]).map_err(Error::internal)?;
        if let Some(sessions) = self.sessions.get() {
            hashes.iter().for_each(|hash| sessions.forget(hash));
        }
        Ok(())
    }

    fn of_token(&self, token: &[u8; 32]) -> Result<Option<String>> {
        let query = "SELECT agent FROM yuwang_tokens WHERE hash = ?";
        self.agents.db().query_row(query, [token], |row| row.get(0)).optional().map_err(Error::internal)
    }
}

/// Only for showing: whoever asks with this code.
pub fn told(asking: &yueditor_mcp::oauth::Asking) -> Value {
    serde_json::json!({
        "name": asking.client.name, "host": asking.client.host, "back": asking.back, "local": asking.local,
    })
}

/* ---------------------------------- page --------------------------------- */

const STYLE: &str = "
:root { color-scheme: light dark; --ink: #1c1c1e; --soft: #6b6b70; --page: #fff; --card: #f2f2f7; --blue: #007aff }
@media (prefers-color-scheme: dark) {
  :root { --ink: #f2f2f7; --soft: #a0a0a6; --page: #1c1c1e; --card: #2c2c2e; --blue: #0a84ff } }
* { box-sizing: border-box; margin: 0 }
body { min-height: 100vh; padding: 12vh 24px 48px; background: var(--page); color: var(--ink);
  font: 16px/1.6 -apple-system, system-ui, 'PingFang SC', 'Noto Sans SC', sans-serif }
main { max-width: 400px; margin: 0 auto }
h1 { margin-bottom: 8px; font-size: 24px; line-height: 1.3 }
p { margin-top: 12px; overflow-wrap: anywhere }
.soft { color: var(--soft); font-size: 14px }
.code { display: block; width: 100%; margin: 24px 0 8px; padding: 22px 12px; border: 0; border-radius: 16px;
  background: var(--card); color: inherit; font: 600 32px/1.2 ui-monospace, Menlo, Consolas, monospace;
  letter-spacing: 2px; text-align: center; cursor: pointer }
.code:focus-visible { outline: 2px solid var(--blue); outline-offset: 2px }
ol { margin-top: 16px; padding-left: 22px }
li { margin-top: 6px }
";

/// Goes on by itself once somebody has said yes. `location.replace`: the way
/// back does not lead here again.
const SCRIPT: &str = "
const ticket = document.body.dataset.ticket, state = document.getElementById('state');
const code = document.querySelector('.code');
code.onclick = () => navigator.clipboard?.writeText(code.textContent).then(() => { state.textContent = '已复制连接码。' });
async function ask() {
  let said = {};
  try {
    const answer = await fetch('/oauth/wait', { method: 'POST', body: new URLSearchParams({ ticket }) });
    said = await answer.json();
  } catch { state.textContent = '连不上服务器，正在再试…' }
  if (said.go) { state.textContent = '好了，正在回去…'; return location.replace(said.go) }
  if (said.over) {
    code.hidden = true;
    return state.textContent = '这个连接码过期了。回到刚才的平台，重新连接一次。';
  }
  setTimeout(ask, 1500);
}
ask();
";

fn page(page: &Page<'_>) -> String {
    let (title, attributes, nonce, body) = match page {
        Page::Code { code, ticket, nonce, client, host } => {
            let name = if client.name.is_empty() { "一个 AI 工具" } else { &client.name };
            let body = format!(
                "<h1>把“{}”连到鱼忘</h1>
<p class=\"soft\">同意以后会回到 {}。</p>
<button class=\"code\" title=\"点一下复制\">{code}</button>
<p class=\"soft\" id=\"state\" role=\"status\">正在等你在鱼忘里输入，5 分钟内有效。</p>
<ol><li>在手机或电脑上打开鱼忘</li><li>设置 → 同步 → AI 工具 → 输入连接码</li><li>选能看哪些本子、能做什么，点“允许”</li></ol>
<p class=\"soft\">不要把连接码发给别人，也不要输入别人给你的。这个网页不会问你的密码。</p>
<script nonce=\"{nonce}\">{SCRIPT}</script>",
                escape(name),
                escape(host),
            );
            ("连接鱼忘", format!(" data-ticket=\"{ticket}\""), format!(" nonce=\"{nonce}\""), body)
        }
        Page::Problem(why) => (
            "不能连接",
            String::new(),
            String::new(),
            format!(
                "<h1>不能连接</h1><p>对方发来的请求不对，或者这台服务器不认识它。回到刚才的平台再试一次；还是不行，把下面这句告诉管服务器的人。</p><p class=\"soft\">{}</p>",
                escape(why)
            ),
        ),
        Page::Busy => (
            "等一下",
            String::new(),
            String::new(),
            "<h1>等一下再试</h1><p>短时间里连接了太多次，过一分钟再试。</p>".into(),
        ),
    };
    format!(
        "<!doctype html><html lang=\"zh-CN\"><head><meta charset=\"utf-8\"><title>{title}</title>
<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><meta name=\"robots\" content=\"noindex\">
<style{nonce}>{STYLE}</style></head><body{attributes}><main>{body}</main></body></html>"
    )
}
