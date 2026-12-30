//! Notes that anybody may read who has the address: `/p/<id>`. The app sends
//! what the note has in it, and here the editor's own renderer makes the page
//! of it. That is kept apart from the notes, which this server cannot open. See
//! docs/public-notes.md.

use std::collections::HashSet;
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};

use axum::body::{Body, Bytes};
use axum::extract::{DefaultBodyLimit, Path, Request, State};
use axum::http::{header, HeaderMap, HeaderName, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::Router;
use rusqlite::{Connection, OptionalExtension, Row};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tokio::task::spawn_blocking;
use yueditor_render::{version as renderer, Document, Failure, Look, Renderer};
use yueditor_server::blobs::{BlobStore, DiskStore};
use yueditor_server::http::{file_body, next_part};
use yueditor_server::{Error, ErrorCode, Result};

use crate::keys::random;
use crate::server::{bearer, Core};

/// `blocks` is the note as the editor has it, `html` the page that was made of
/// it by the renderer of the version `made_by`. `files` is what it names, as
/// JSON, see [`Named`].
const SCHEMA: &str = "
CREATE TABLE IF NOT EXISTS yuwang_pages (
    id TEXT NOT NULL PRIMARY KEY,
    user TEXT NOT NULL,
    note TEXT NOT NULL,
    title TEXT NOT NULL,
    version TEXT NOT NULL,
    listed INTEGER NOT NULL,
    blocks TEXT NOT NULL,
    look TEXT NOT NULL,
    html TEXT NOT NULL,
    made_by TEXT NOT NULL,
    files TEXT NOT NULL,
    made_at INTEGER NOT NULL DEFAULT (unixepoch()),
    changed_at INTEGER NOT NULL DEFAULT (unixepoch()),
    UNIQUE (user, note)
);
CREATE TABLE IF NOT EXISTS yuwang_page_files (
    user TEXT NOT NULL,
    file TEXT NOT NULL,
    bytes INTEGER NOT NULL,
    added_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (user, file)
) WITHOUT ROWID";

const MOST_BLOCKS: usize = 8 << 20;
const MOST_HTML: usize = 16 << 20;
/// With what is around the blocks.
const MOST_BODY: usize = MOST_BLOCKS + (1 << 20);
const MOST_FILE: u64 = 100 << 20;
const MOST_FILES: usize = 1000;
const MOST_PAGES: i64 = 500;
/// Seconds in which a page has to come that names a file.
const WAITS: i64 = 24 * 60 * 60;

/// The page is shown as if it were from elsewhere (`sandbox`), and runs
/// nothing: the app is on the same domain, with what it keeps there.
const RULES: &str = "default-src 'none'; img-src 'self' https: data:; media-src 'self' https:; \
    style-src 'unsafe-inline'; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; \
    sandbox allow-popups allow-popups-to-escape-sandbox allow-downloads";

/// Shown in the page. Everything else is only to be saved.
const SHOWN: [&str; 14] = [
    "image/png",
    "image/jpeg",
    "image/gif",
    "image/webp",
    "image/avif",
    "image/svg+xml",
    "audio/mpeg",
    "audio/mp4",
    "audio/ogg",
    "audio/wav",
    "audio/webm",
    "video/mp4",
    "video/webm",
    "video/quicktime",
];

/// A file under the name that the page has for it.
#[derive(Serialize, Deserialize, Clone)]
struct Named {
    name: String,
    #[serde(rename = "type", default)]
    kind: String,
    /// The SHA-256 of what is in it.
    file: String,
    /// What it is called when somebody saves it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    saved: Option<String>,
}

#[derive(Deserialize)]
struct Sent {
    title: String,
    /// Told back as it is: the app sees by it whether the note is different now.
    version: String,
    #[serde(default)]
    listed: bool,
    /// As the editor has them; pictures and attachments by their name in `files`.
    blocks: Box<RawValue>,
    #[serde(default)]
    look: Look,
    #[serde(default)]
    files: Vec<Named>,
}

pub struct Pages {
    db: Mutex<Connection>,
    renderer: Renderer,
    files: DiskStore,
}

struct Page {
    html: String,
    version: String,
    changed: i64,
    listed: bool,
}

fn is_file(name: &str) -> bool {
    name.len() == 64 && name.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
}

/// One part of a path, that needs no escaping anywhere.
fn is_name(name: &str) -> bool {
    let plain = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_');
    (1..=80).contains(&name.len()) && !name.starts_with('.') && name.bytes().all(plain)
}

fn files_of(named: &str) -> HashSet<String> {
    let named: Vec<Named> = serde_json::from_str(named).unwrap_or_default();
    named.into_iter().map(|each| each.file).collect()
}

/// As a header may have it, whatever the language.
fn disposition(how: &str, saved: Option<&str>) -> String {
    let Some(saved) = saved else { return how.into() };
    let plain = |byte: u8| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_');
    let write = |byte: u8| if plain(byte) { char::from(byte).to_string() } else { format!("%{byte:02X}") };
    format!("{how}; filename*=UTF-8''{}", saved.bytes().map(write).collect::<String>())
}

fn not_made(failure: Failure) -> Error {
    match failure {
        Failure::TooLarge => Error::new(ErrorCode::TooLarge, "The note is too large for a page"),
        // Said by what the note has in it.
        Failure::Failed => Error::bad_request("No page can be made of this"),
        failure => Error::internal(failure),
    }
}

fn missing() -> Error {
    Error::new(ErrorCode::NotFound, "There is no such page, or not any more")
}

impl Pages {
    /// After [`Keys`](crate::keys::Keys): their table has to be there.
    pub fn open(path: &str, folder: PathBuf) -> Result<Self> {
        let db = Connection::open(path).map_err(Error::internal)?;
        db.execute_batch(SCHEMA).map_err(Error::internal)?;
        let renderer = Renderer::new(&[]).map_err(Error::internal)?;
        Ok(Self { db: Mutex::new(db), renderer, files: DiskStore::open(folder)? })
    }

    /// One after the other: a long note takes a second, and memory for a while.
    fn make(&self, title: &str, blocks: &str, look: Look) -> Result<String> {
        let html = self.renderer.page(&Document { blocks, title, language: "zh", look }).map_err(not_made)?;
        if html.len() > MOST_HTML {
            return Err(not_made(Failure::TooLarge));
        }
        Ok(html)
    }

    fn db(&self) -> MutexGuard<'_, Connection> {
        self.db.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn list(&self, user: &str) -> rusqlite::Result<Vec<Value>> {
        let db = self.db();
        let mut query = db.prepare(
            "SELECT id, note, title, version, listed, made_at, changed_at FROM yuwang_pages
             WHERE user = ? ORDER BY changed_at DESC",
        )?;
        let pages = query.query_map([user], |row| {
            Ok(json!({
                "id": row.get::<_, String>(0)?,
                "note": row.get::<_, String>(1)?,
                "title": row.get::<_, String>(2)?,
                "version": row.get::<_, String>(3)?,
                "listed": row.get::<_, bool>(4)?,
                "made": row.get::<_, i64>(5)?,
                "changed": row.get::<_, i64>(6)?,
            }))
        })?;
        pages.collect()
    }

    /// Which of these are not here.
    fn lacks<'a>(&self, user: &str, files: impl Iterator<Item = &'a str>) -> rusqlite::Result<Vec<&'a str>> {
        let db = self.db();
        let mut query = db.prepare("SELECT 1 FROM yuwang_page_files WHERE user = ? AND file = ?")?;
        let mut lacking = Vec::new();
        for file in files {
            if !query.exists((user, file))? {
                lacking.push(file);
            }
        }
        Ok(lacking)
    }

    fn keep_file(&self, user: &str, file: &str, bytes: i64) -> rusqlite::Result<()> {
        // Again since now, so that it is not tidied away before its page comes.
        self.db()
            .execute(
                "INSERT INTO yuwang_page_files (user, file, bytes) VALUES (?, ?, ?)
                 ON CONFLICT DO UPDATE SET added_at = unixepoch()",
                (user, file, bytes),
            )
            .map(|_| ())
    }

    /// The address of the page: the same as before, if it was there.
    fn publish(&self, user: &str, note: &str, sent: &Sent) -> Result<String> {
        if note.is_empty() || note.len() > 128 || sent.title.len() > 2000 || sent.version.len() > 200 {
            return Err(Error::bad_request("The note, its title or its version is too long"));
        }
        if sent.blocks.get().len() > MOST_BLOCKS || sent.files.len() > MOST_FILES {
            return Err(Error::new(ErrorCode::TooLarge, "The page is too large"));
        }
        if !sent.files.iter().all(|each| {
            is_name(&each.name) && is_file(&each.file) && each.saved.as_ref().is_none_or(|name| name.len() <= 1000)
        }) {
            return Err(Error::bad_request("A file has a name that cannot be used"));
        }
        let lacking = self.lacks(user, sent.files.iter().map(|each| each.file.as_str()));
        if let Some(file) = lacking.map_err(Error::internal)?.first() {
            return Err(Error::bad_request(format!("The file {file} is not here")));
        }
        let blocks = sent.blocks.get();
        let html = self.make(&sent.title, blocks, sent.look.clone())?;
        let look = serde_json::to_string(&sent.look).map_err(Error::internal)?;
        let files = serde_json::to_string(&sent.files).map_err(Error::internal)?;
        let before = self.named(user, note)?;
        let id = {
            let db = self.db();
            let (others, old): (i64, Option<String>) = db
                .query_row(
                    "SELECT count(*), max(CASE WHEN note = ?2 THEN id END) FROM yuwang_pages WHERE user = ?1",
                    (user, note),
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .map_err(Error::internal)?;
            if old.is_none() && others >= MOST_PAGES {
                return Err(Error::new(ErrorCode::TooLarge, format!("There are {MOST_PAGES} pages already")));
            }
            let id = old.map_or_else(|| random(16), Ok)?;
            db.execute(
                "INSERT INTO yuwang_pages (id, user, note, title, version, listed, blocks, look, html, made_by, files)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT (user, note) DO UPDATE SET title = excluded.title, version = excluded.version,
                 listed = excluded.listed, blocks = excluded.blocks, look = excluded.look, html = excluded.html,
                 made_by = excluded.made_by, files = excluded.files, changed_at = unixepoch()",
                (
                    &id,
                    user,
                    note,
                    &sent.title,
                    &sent.version,
                    sent.listed,
                    blocks,
                    look,
                    html,
                    renderer(),
                    files,
                ),
            )
            .map_err(Error::internal)?;
            id
        };
        self.drop_unused(user, &before)?;
        Ok(id)
    }

    /// The files of a note's page as it is now.
    fn named(&self, user: &str, note: &str) -> Result<HashSet<String>> {
        let files: Option<String> = self
            .db()
            .query_row("SELECT files FROM yuwang_pages WHERE user = ? AND note = ?", (user, note), |row| {
                row.get(0)
            })
            .optional()
            .map_err(Error::internal)?;
        Ok(files.map(|files| files_of(&files)).unwrap_or_default())
    }

    /// Taken back: the page and its files are gone, and the address with them.
    fn end(&self, user: &str, note: &str) -> Result<()> {
        let before = self.named(user, note)?;
        self.db()
            .execute("DELETE FROM yuwang_pages WHERE user = ? AND note = ?", (user, note))
            .map_err(Error::internal)?;
        self.drop_unused(user, &before)
    }

    /// Files that no page names. One that has just come waits for its page,
    /// unless it was in one `before`: what is taken back does not stay.
    fn drop_unused(&self, user: &str, before: &HashSet<String>) -> Result<()> {
        let db = self.db();
        let unused = |db: &Connection| -> rusqlite::Result<Vec<String>> {
            let mut pages = db.prepare("SELECT files FROM yuwang_pages WHERE user = ?")?;
            let mut used = HashSet::new();
            for files in pages.query_map([user], |row| row.get::<_, String>(0))? {
                used.extend(files_of(&files?));
            }
            let mut query =
                db.prepare("SELECT file, added_at + ? > unixepoch() FROM yuwang_page_files WHERE user = ?")?;
            let mut unused = Vec::new();
            for each in query.query_map((WAITS, user), |row| Ok((row.get(0)?, row.get(1)?)))? {
                let (file, is_new): (String, bool) = each?;
                if !used.contains(&file) && (!is_new || before.contains(&file)) {
                    unused.push(file);
                }
            }
            Ok(unused)
        };
        for file in unused(&db).map_err(Error::internal)? {
            db.execute("DELETE FROM yuwang_page_files WHERE user = ? AND file = ?", (user, &file))
                .map_err(Error::internal)?;
            self.files.delete(user, &file)?;
        }
        Ok(())
    }

    /// Now and then: pages of those who have no key any more, and files whose page never came.
    pub fn tidy(&self) -> Result<()> {
        let users = {
            let db = self.db();
            db.execute("DELETE FROM yuwang_pages WHERE user NOT IN (SELECT user FROM yuwang_keys)", [])
                .map_err(Error::internal)?;
            let all = |db: &Connection| -> rusqlite::Result<Vec<String>> {
                let mut query = db.prepare("SELECT DISTINCT user FROM yuwang_page_files")?;
                let users = query.query_map([], |row| row.get(0))?;
                users.collect()
            };
            all(&db).map_err(Error::internal)?
        };
        users.iter().try_for_each(|user| self.drop_unused(user, &HashSet::new()))
    }

    /// Only of somebody who still has a key here.
    fn page(&self, id: &str) -> Result<Option<Page>> {
        let found = self
            .db()
            .prepare_cached(
                "SELECT html, version, changed_at, listed, made_by FROM yuwang_pages
                 WHERE id = ? AND user IN (SELECT user FROM yuwang_keys)",
            )
            .and_then(|mut query| {
                let page = |row: &Row| {
                    let page = Page {
                        html: row.get(0)?,
                        version: row.get(1)?,
                        changed: row.get(2)?,
                        listed: row.get(3)?,
                    };
                    Ok((page, row.get::<_, String>(4)? != renderer()))
                };
                query.query_row([id], page).optional()
            })
            .map_err(Error::internal)?;
        let Some((mut page, is_old)) = found else { return Ok(None) };
        if is_old {
            match self.make_again(id, &page) {
                Ok(html) => page.html = html,
                // The one from before is better than none.
                Err(error) => eprintln!("a page could not be made again: {error}"),
            }
        }
        Ok(Some(page))
    }

    /// This server is newer than the page, and would make another one of the same note.
    fn make_again(&self, id: &str, page: &Page) -> Result<String> {
        let (title, blocks, look): (String, String, String) = self
            .db()
            .query_row("SELECT title, blocks, look FROM yuwang_pages WHERE id = ?", [id], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?))
            })
            .map_err(Error::internal)?;
        let html = self.make(&title, &blocks, serde_json::from_str(&look).unwrap_or_default())?;
        // Unless another one has come in the meantime.
        self.db()
            .execute(
                "UPDATE yuwang_pages SET html = ?, made_by = ? WHERE id = ? AND version = ? AND changed_at = ?",
                (&html, renderer(), id, &page.version, page.changed),
            )
            .map_err(Error::internal)?;
        Ok(html)
    }

    fn file(&self, id: &str, name: &str) -> Result<Option<(String, Named)>> {
        let found: Option<(String, String)> = self
            .db()
            .prepare_cached(
                "SELECT user, files FROM yuwang_pages WHERE id = ? AND user IN (SELECT user FROM yuwang_keys)",
            )
            .and_then(|mut query| query.query_row([id], |row| Ok((row.get(0)?, row.get(1)?))).optional())
            .map_err(Error::internal)?;
        let Some((user, files)) = found else { return Ok(None) };
        let named: Vec<Named> = serde_json::from_str(&files).map_err(Error::internal)?;
        Ok(named.into_iter().find(|each| each.name == name).map(|each| (user, each)))
    }
}

/* ---------------------------------- http --------------------------------- */

#[derive(Clone)]
pub struct Desk {
    pub core: Arc<Core>,
    pub pages: Arc<Pages>,
}

/// The disk may keep it waiting, which other requests should not notice.
async fn blocking<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    spawn_blocking(work).await.map_err(Error::internal)?
}

impl Desk {
    async fn user(&self, headers: &HeaderMap) -> Result<String> {
        let refused = || Error::new(ErrorCode::Unauthenticated, "No key, or not one of this server");
        let key = bearer(headers).ok_or_else(refused)?.to_string();
        let core = self.core.clone();
        blocking(move || core.host().keys.user(&key).map_err(Error::internal)).await?.ok_or_else(refused)
    }
}

fn told(value: Value) -> Response {
    let about = [(header::CONTENT_TYPE, "application/json"), (header::CACHE_CONTROL, "no-store")];
    (about, value.to_string()).into_response()
}

async fn list(State(desk): State<Desk>, headers: HeaderMap) -> Result<Response> {
    let user = desk.user(&headers).await?;
    let work = move || desk.pages.list(&user).map_err(Error::internal);
    blocking(work).await.map(|pages| told(json!({ "pages": pages })))
}

async fn lacking(State(desk): State<Desk>, headers: HeaderMap, body: Bytes) -> Result<Response> {
    #[derive(Deserialize)]
    struct Asked {
        files: Vec<String>,
    }
    let user = desk.user(&headers).await?;
    let asked: Asked = serde_json::from_slice(&body).map_err(|error| Error::bad_request(error.to_string()))?;
    blocking(move || {
        let lacking = desk.pages.lacks(&user, asked.files.iter().map(String::as_str));
        lacking.map(|files| told(json!({ "missing": files }))).map_err(Error::internal)
    })
    .await
}

async fn take_file(desk: Desk, file: String, request: Request) -> Result<Response> {
    let user = desk.user(request.headers()).await?;
    if !is_file(&file) {
        return Err(Error::bad_request("A file is named by its SHA-256"));
    }
    let (pages, owner, name) = (desk.pages.clone(), user.clone(), file.clone());
    let mut upload = Some(blocking(move || pages.files.create(&owner, &name)).await?);
    let mut hash = Sha256::new();
    let mut size = 0;
    let mut body: Body = request.into_body();
    // All of it is read, even when it is too much: else the app would see no answer.
    while let Some(part) = next_part(&mut body).await? {
        size += part.len() as u64;
        if size > MOST_FILE {
            upload = None;
        }
        if let Some(mut open) = upload.take() {
            hash.update(&part);
            upload = Some(blocking(move || open.write_all(&part).map(|()| open).map_err(Error::internal)).await?);
        }
    }
    let upload = upload.ok_or_else(|| Error::new(ErrorCode::TooLarge, "The file is too large"))?;
    let found: String = hash.finalize().iter().map(|byte| format!("{byte:02x}")).collect();
    if found != file {
        return Err(Error::bad_request("This is not the file of that name"));
    }
    blocking(move || {
        upload.finish().map_err(Error::internal)?;
        desk.pages.keep_file(&user, &file, size as i64).map_err(Error::internal)
    })
    .await?;
    Ok(StatusCode::NO_CONTENT.into_response())
}

async fn publish(
    State(desk): State<Desk>,
    Path(note): Path<String>,
    headers: HeaderMap,
    body: Bytes,
) -> Result<Response> {
    let user = desk.user(&headers).await?;
    blocking(move || {
        let sent: Sent = serde_json::from_slice(&body).map_err(|error| Error::bad_request(error.to_string()))?;
        desk.pages.publish(&user, &note, &sent).map(|id| told(json!({ "id": id })))
    })
    .await
}

async fn end(State(desk): State<Desk>, Path(note): Path<String>, headers: HeaderMap) -> Result<Response> {
    let user = desk.user(&headers).await?;
    blocking(move || desk.pages.end(&user, &note).map(|()| told(json!({})))).await
}

const GUARD: [(HeaderName, HeaderValue); 5] = [
    (header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(RULES)),
    (header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff")),
    (header::REFERRER_POLICY, HeaderValue::from_static("no-referrer")),
    // Asked for every time: once it is taken back, it is gone.
    (header::CACHE_CONTROL, HeaderValue::from_static("no-cache")),
    (HeaderName::from_static("cross-origin-opener-policy"), HeaderValue::from_static("same-origin")),
];

fn guarded(mut response: Response, tag: &str, listed: bool) -> Response {
    let headers = response.headers_mut();
    headers.extend(GUARD);
    if let Ok(tag) = HeaderValue::from_str(&format!("\"{tag}\"")) {
        headers.insert(header::ETAG, tag);
    }
    if !listed {
        headers.insert("x-robots-tag", HeaderValue::from_static("noindex, nofollow"));
    }
    response
}

fn is_known(headers: &HeaderMap, tag: &str) -> bool {
    let known = headers.get(header::IF_NONE_MATCH).and_then(|value| value.to_str().ok());
    known.is_some_and(|known| known.trim_start_matches("W/").trim_matches('"') == tag)
}

/// For people, who may have an old address.
fn gone() -> Response {
    const PAGE: &str = "<!DOCTYPE html><html lang=\"zh\"><meta charset=\"utf-8\">\
        <meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>没有这一页</title>\
        <style>:root{color-scheme:light dark}body{font:17px/1.6 system-ui,sans-serif;display:grid;\
        place-items:center;min-height:90vh;margin:0;text-align:center}</style><p>没有这一页，或者已经撤回了。</p></html>";
    let html = (header::CONTENT_TYPE, "text/html; charset=utf-8");
    guarded((StatusCode::NOT_FOUND, [html], PAGE).into_response(), "none", false)
}

async fn show(State(pages): State<Arc<Pages>>, Path(id): Path<String>, headers: HeaderMap) -> Response {
    match blocking(move || pages.page(&id)).await {
        Ok(Some(page)) => {
            let tag: String =
                Sha256::digest(format!("{} {} {} {}", page.changed, page.listed, page.version, renderer()))
                    .iter()
                    .take(12)
                    .map(|byte| format!("{byte:02x}"))
                    .collect();
            let response = if is_known(&headers, &tag) {
                StatusCode::NOT_MODIFIED.into_response()
            } else {
                ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], page.html).into_response()
            };
            guarded(response, &tag, page.listed)
        }
        Ok(None) => gone(),
        Err(error) => error.into_response(),
    }
}

/// The page names its files as beside it, so its address ends like a folder's.
async fn as_folder(Path(id): Path<String>) -> Response {
    if !is_name(&id) {
        return gone();
    }
    (StatusCode::PERMANENT_REDIRECT, [(header::LOCATION, format!("{id}/"))]).into_response()
}

async fn show_file(
    State(pages): State<Arc<Pages>>,
    Path((id, name)): Path<(String, String)>,
    headers: HeaderMap,
) -> Result<Response> {
    let (store, id_of) = (pages.clone(), id);
    let (user, named) = blocking(move || store.file(&id_of, &name)?.ok_or_else(missing)).await?;
    if is_known(&headers, &named.file) {
        return Ok(guarded(StatusCode::NOT_MODIFIED.into_response(), &named.file, false));
    }
    let file = named.file.clone();
    let (body, size) = blocking(move || {
        let size = pages.files.size(&user, &file)?.ok_or_else(missing)?;
        Ok((pages.files.open(&user, &file)?.ok_or_else(missing)?, size))
    })
    .await?;
    let is_shown = SHOWN.contains(&named.kind.as_str());
    let kind = if is_shown { named.kind.as_str() } else { "application/octet-stream" };
    let how = if is_shown { "inline" } else { "attachment" };
    let about = [
        (header::CONTENT_TYPE, kind.to_string()),
        (header::CONTENT_LENGTH, size.to_string()),
        (header::CONTENT_DISPOSITION, disposition(how, named.saved.as_deref())),
    ];
    Ok(guarded((about, file_body(body)).into_response(), &named.file, false))
}

/// To be mounted at `/api/pages`, for the app.
pub fn router(desk: Desk) -> Router {
    let file =
        |State(desk): State<Desk>, Path(file): Path<String>, request: Request| take_file(desk, file, request);
    Router::new()
        .route("/", get(list))
        .route("/missing", post(lacking))
        .route("/notes/{note}", put(publish).delete(end))
        .layer(DefaultBodyLimit::max(MOST_BODY))
        // It counts for itself, and tells the app when it is too much.
        .route("/files/{file}", put(file))
        .with_state(desk)
}

/// To be mounted at `/p`, for everybody.
pub fn public(pages: Arc<Pages>) -> Router {
    Router::new()
        .route("/{id}", get(as_folder))
        .route("/{id}/", get(show))
        .route("/{id}/{name}", get(show_file))
        .with_state(pages)
}
