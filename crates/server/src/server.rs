//! The editor's sync, mounted at `/api/sync`, for whoever has a key. At
//! `/api/share`: a note for another computer, see `shares.rs`. And if it is
//! wanted, the notes for AI tools at `/mcp`, see `agents.rs`.

use std::error::Error;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use axum::extract::Request;
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{from_fn, Next};
use axum::response::{IntoResponse, Response};
use axum::Router;
use tokio::signal::unix::{signal, SignalKind};
use yueditor_server::blobs::{Blobs, DiskStore, S3Options, S3Store};
use yueditor_server::http::{router, HttpHost};
use yueditor_server::storage::SqliteStore;
use yueditor_server::{Action, ErrorCode, Host, Policy, Result, ServerCore};

use crate::agents::{self, Agents, Desk};
use crate::keys::Keys;
use crate::logins;
use crate::news;
use crate::pages::{self, Pages};
use crate::shares::{self, Member, Role, Shares};

const DAY: Duration = Duration::from_secs(24 * 60 * 60);
/// For requests under way when the server is told to stop.
const GRACE: Duration = Duration::from_secs(10);

pub struct Settings {
    pub listen: String,
    pub data: String,
    /// Where files are, or were before there was `s3`.
    pub files: PathBuf,
    pub s3: Option<S3Options>,
    /// For AI tools, behind so many proxies. `None`: there is no such thing.
    pub mcp: Option<usize>,
    /// How the server is reached from outside, for AI tools that sign in.
    pub public: Option<String>,
    /// Where notes are that anybody may read. `None`: there is no such thing.
    pub pages: Option<PathBuf>,
    /// Whether any of them may register, see `yueditor_mcp::oauth`.
    pub register: bool,
}

/// Who may do what. Each user has documents of their own, `<user>/<docId>`,
/// and so has each note that is open elsewhere. Files belong to the user,
/// whichever note they are in.
pub struct Users {
    pub keys: Keys,
    pub shares: Shares,
}

pub type Core = ServerCore<SqliteStore, Users>;

pub enum Who {
    User(String),
    Member(Member),
}

impl Who {
    /// What stands before the names of all that is theirs.
    fn place(&self) -> String {
        match self {
            Self::User(user) => user.clone(),
            Self::Member(member) => member.place(),
        }
    }
}

impl Host for Users {
    type Ctx = Who;

    fn authorize(&self, who: &Who, doc_id: &str, action: Action) -> bool {
        let place = who.place();
        let Some(name) = doc_id.strip_prefix(place.as_str()).and_then(|rest| rest.strip_prefix('/')) else {
            return false;
        };
        match who {
            Who::User(_) => true,
            Who::Member(member) => action == Action::Read || member.writes(name),
        }
    }

    fn policy(&self, _doc_id: &str) -> Policy {
        let mut policy = Policy::default();
        // The app sends large contents as files; other clients may leave them in the notes.
        policy.limits.max_block_bytes = 32 << 20;
        policy.limits.max_push_bytes = 64 << 20;
        policy
    }

    fn blob_owner(&self, who: &Who, action: Action) -> Option<String> {
        let reads_only = matches!(who, Who::Member(Member { role: Role::Guest { writes: false }, .. }));
        (action == Action::Read || !reads_only).then(|| who.place())
    }

    fn document_owner(&self, doc_id: &str) -> Option<String> {
        doc_id.split_once('/').map(|(place, _)| place.into())
    }
}

pub fn bearer(headers: &HeaderMap) -> Option<&str> {
    let (scheme, key) = headers.get(header::AUTHORIZATION)?.to_str().ok()?.split_once(' ')?;
    scheme.eq_ignore_ascii_case("bearer").then(|| key.trim())
}

impl HttpHost for Users {
    fn context(&self, headers: &HeaderMap) -> Result<Who> {
        let who = |key: &str| {
            if key.starts_with(shares::MARK) {
                return Ok(self.shares.member(key)?.map(Who::Member));
            }
            Ok(self.keys.user(key)?.map(Who::User))
        };
        let found = bearer(headers).map(who).transpose();
        found.map_err(|error: rusqlite::Error| yueditor_server::Error::internal(error))?.flatten().ok_or_else(
            || yueditor_server::Error::new(ErrorCode::Unauthenticated, "No key, or not one of this server"),
        )
    }

    fn document(&self, who: &Who, doc_id: String) -> String {
        format!("{}/{doc_id}", who.place())
    }
}

/// The app comes from another origin on every platform. Any may ask: what
/// counts is the key, and there are no cookies.
async fn cors(request: Request, next: Next) -> Response {
    let mut response = if request.method() == Method::OPTIONS {
        let allowed = [
            (header::ACCESS_CONTROL_ALLOW_METHODS, "GET, POST, PUT, DELETE"),
            (header::ACCESS_CONTROL_ALLOW_HEADERS, "authorization, content-type"),
            (header::ACCESS_CONTROL_MAX_AGE, "86400"),
        ];
        (StatusCode::NO_CONTENT, allowed).into_response()
    } else {
        next.run(request).await
    };
    // On errors as well, or the app could not read them.
    response.headers_mut().insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    response
}

/// Forget what is past its time, now and then once a day.
async fn tidy(core: Arc<Core>, agents: Option<Arc<Agents>>, pages: Option<Arc<Pages>>) {
    let mut days = tokio::time::interval(DAY);
    loop {
        days.tick().await;
        let (core, agents, pages) = (core.clone(), agents.clone(), pages.clone());
        // A thread of its own: many files in S3 take a while, and neither the
        // requests nor the end of the server should wait for that.
        std::thread::spawn(move || {
            let notes = || core.storage().documents()?.iter().try_for_each(|doc_id| core.maintenance(doc_id));
            let calls = || agents.map_or(Ok(()), |agents| agents.tidy()).map_err(yueditor_server::Error::internal);
            let public = || pages.map_or(Ok(()), |pages| pages.tidy());
            for done in [shares::sweep(&core), notes(), core.clean_blobs().map(|_| ()), calls(), public()] {
                done.unwrap_or_else(|error| eprintln!("yuwang-server: maintenance: {error}"));
            }
        });
    }
}

/// Where files go, and where they are, in words.
fn stores(files: PathBuf, s3: Option<S3Options>) -> Result<(Blobs, String)> {
    let Some(options) = s3 else {
        let place = format!("files in {}", files.display());
        return Ok((Blobs::new(DiskStore::open(files)?), place));
    };
    let place = format!("files in the bucket {} at {}", options.bucket, options.endpoint);
    let store = S3Store::new(options)?;
    let probe = store.clone();
    // Said, but no reason not to start: the notes do without it.
    std::thread::spawn(move || {
        if let Err(error) = probe.probe() {
            eprintln!("yuwang-server: the bucket cannot be used: {error}");
        }
    });
    let blobs = Blobs::new(store);
    Ok((if files.is_dir() { blobs.and_from(DiskStore::open(files)?) } else { blobs }, place))
}

pub async fn told_to_stop() {
    let Ok(mut terminate) = signal(SignalKind::terminate()) else { return std::future::pending().await };
    tokio::select! {
        _ = terminate.recv() => {}
        _ = tokio::signal::ctrl_c() => {}
    }
}

async fn serve(settings: Settings) -> std::result::Result<(), Box<dyn Error>> {
    let Settings { listen, data, files, s3, mcp, public, register, pages } = settings;
    let (blobs, place) = stores(files, s3)?;
    // The keys first: the other table is used together with theirs.
    let users = Users { keys: Keys::open(&data)?, shares: Shares::open(&data)? };
    let core = ServerCore::new(SqliteStore::open(&data)?, users).with_blobs(blobs)?;
    let core = Arc::new(core);
    let listener = tokio::net::TcpListener::bind(&listen).await.map_err(|error| format!("{listen}: {error}"))?;
    let tools = if mcp.is_some() { ", AI tools at /mcp" } else { "" };
    eprintln!("yuwang-server: listening on {}, data in {data}, {place}{tools}", listener.local_addr()?);
    for store in core.unknown_stores()? {
        eprintln!("yuwang-server: there are files in {store}, which is not set up: they count as missing");
    }
    let mut app =
        Router::new().nest("/api/sync", router(core.clone())).nest("/api/share", shares::router(core.clone()));
    let mut agents = None;
    let mut tools = Router::new();
    if let Some(proxies) = mcp {
        let all = Arc::new(Agents::open(&data)?);
        let opened = Arc::<OnceLock<_>>::default();
        let sign_in = public.map(|public| {
            logins::open(logins::Settings { public, proxies, register }, all.clone(), opened.clone())
        });
        let oauth = sign_in.transpose()?;
        let news = news::Shared::default();
        let (endpoint, sessions) =
            agents::endpoint(&core, all.clone(), &data, proxies, oauth.as_ref(), news.clone())?;
        let _ = opened.set(sessions.clone());
        tools = tools.nest("/mcp", endpoint);
        if let Some(oauth) = &oauth {
            tools = tools.merge(oauth.router());
        }
        let desk = Desk { core: core.clone(), agents: all.clone(), sessions, oauth, news };
        app = app.nest("/api/agents", agents::router(desk));
        agents = Some(all);
    }
    let mut public = None;
    if let Some(folder) = pages {
        let all = Arc::new(Pages::open(&data, folder)?);
        app = app.nest("/api/pages", pages::router(pages::Desk { core: core.clone(), pages: all.clone() }));
        tools = tools.nest("/p", pages::public(all.clone()));
        public = Some(all);
    }
    tokio::spawn(tidy(core, agents, public));
    // Not for /mcp: it looks itself where a request comes from.
    let app = tools.fallback_service(app.layer(from_fn(cors))).into_make_service_with_connect_info::<SocketAddr>();
    tokio::select! {
        done = axum::serve(listener, app).with_graceful_shutdown(told_to_stop()) => done?,
        // A connection that hangs is not waited for.
        () = async { told_to_stop().await; tokio::time::sleep(GRACE).await } => {}
    }
    Ok(())
}

pub fn run(settings: Settings) -> std::result::Result<(), Box<dyn Error>> {
    // One thread for the network, and two that read and write: a note with
    // many pictures takes a few times its size in memory, for each of them.
    // Two more where AI tools search, so that the sync has its own.
    let threads = if settings.mcp.is_some() { 4 } else { 2 };
    tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .max_blocking_threads(threads)
        .build()?
        .block_on(serve(settings))
}
