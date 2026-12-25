//! Tells a device that an AI tool has written something, in the moment it
//! does: the device asks, and is answered when there is something new. Only
//! that there is, never what: the device then syncs as it always does.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::extract::{Query, State};
use axum::http::{header, HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::watch;
use yueditor_server::{Error, ErrorCode};

use crate::agents::Desk;
use crate::server::{bearer, told_to_stop};

/// Less than proxies wait, most of them a minute.
const PATIENCE: Duration = Duration::from_secs(50);
/// Devices and tabs of one user that wait at a time.
const MOST: usize = 20;

pub struct News {
    /// Numbers begin here, so that none is known from before a restart.
    first: u64,
    users: Mutex<HashMap<String, watch::Sender<u64>>>,
}

impl Default for News {
    fn default() -> Self {
        let first = SystemTime::now().duration_since(UNIX_EPOCH).map_or(1, |since| since.as_millis() as u64);
        Self { first, users: Mutex::default() }
    }
}

impl News {
    fn with<T>(&self, user: &str, run: impl FnOnce(&watch::Sender<u64>) -> T) -> T {
        let mut users = self.users.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(sender) = users.get(user) {
            return run(sender);
        }
        run(users.entry(user.into()).or_insert_with(|| watch::Sender::new(self.first)))
    }

    /// Something of this user has changed.
    pub fn tell(&self, user: &str) {
        self.with(user, |sender| sender.send_modify(|number| *number += 1));
    }

    /// `None`: too many wait already.
    fn follow(&self, user: &str) -> Option<watch::Receiver<u64>> {
        self.with(user, |sender| (sender.receiver_count() < MOST).then(|| sender.subscribe()))
    }
}

#[derive(Deserialize)]
pub struct Seen {
    /// The number of the last answer.
    seen: Option<u64>,
}

/// `{"seen":7,"agents":1}`, at once if that is another number than the one
/// that was sent, or there are no agents to wait for.
pub async fn news(State(desk): State<Desk>, Query(Seen { seen }): Query<Seen>, headers: HeaderMap) -> Response {
    let asked = desk.clone();
    let known = tokio::task::spawn_blocking(move || -> rusqlite::Result<_> {
        let user = bearer(&headers).map(|key| asked.core.host().keys.user(key)).transpose()?.flatten();
        let Some(user) = user else { return Ok(None) };
        Ok(Some((asked.agents.list(Some(&user))?.len(), user)))
    });
    let (agents, user) = match known.await {
        Ok(Ok(Some(known))) => known,
        Ok(Ok(None)) => {
            return Error::new(ErrorCode::Unauthenticated, "No key, or not one of this server").into_response()
        }
        Ok(Err(error)) => return Error::internal(error).into_response(),
        Err(error) => return Error::internal(error).into_response(),
    };
    let Some(mut news) = desk.news.follow(&user) else {
        return (StatusCode::TOO_MANY_REQUESTS, [(header::RETRY_AFTER, "60")]).into_response();
    };
    if agents > 0 {
        tokio::select! {
            _ = news.wait_for(|number| Some(*number) != seen) => {}
            () = tokio::time::sleep(PATIENCE) => {}
            // Not to be waited for.
            () = told_to_stop() => {}
        }
    }
    let number = *news.borrow();
    let headers = [(header::CONTENT_TYPE, "application/json"), (header::CACHE_CONTROL, "no-store")];
    (headers, json!({ "seen": number, "agents": agents }).to_string()).into_response()
}

pub type Shared = Arc<News>;
