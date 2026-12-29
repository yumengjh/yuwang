//! The server of 鱼忘. The app does without it: it is for those who want the
//! same notes on several devices, and does nothing but keep them the same.

mod agents;
mod keys;
mod logins;
mod news;
mod pages;
mod server;
mod shares;

use std::error::Error;
use std::path::Path;
use std::process::ExitCode;

use agents::Agents;
use keys::Keys;
use server::Settings;
use yueditor_server::blobs::S3Options;

const USAGE: &str = "\
yuwang-server                              serve
yuwang-server key add <user>               make a key, and show it this once
yuwang-server key list                     whose keys there are
yuwang-server key remove <key, prefix or user>  remove one key, or all of a user
yuwang-server agent list                   the AI tools that may read notes
yuwang-server agent remove <name, prefix or id>
yuwang-server agent log <name, prefix or id>    its last calls

Environment: YUWANG_LISTEN (127.0.0.1:8787), YUWANG_DATA (yuwang.db),
YUWANG_FILES (a directory; yuwang.files beside the data).
Files in S3 instead: YUWANG_S3_ENDPOINT, _BUCKET, _REGION, _KEY, _SECRET,
and if needed _PREFIX and _PATH_STYLE (true or false).
YUWANG_MCP=1 lets AI tools connect at /mcp, with keys that the app makes;
YUWANG_PROXIES (0): how many proxies stand in front of the server.
YUWANG_PUBLIC_URL=https://notes.example.com lets those sign in that cannot be
given a key (claude.ai, ChatGPT); YUWANG_OAUTH_REGISTER=1 also programs that
have no address of their own.
YUWANG_PAGES=1 lets the app make notes public, at /p; kept beside the data,
in yuwang.pages.";

fn setting(name: &str, default: &str) -> String {
    std::env::var(name).ok().filter(|value| !value.is_empty()).unwrap_or_else(|| default.into())
}

/// `None` if none of the settings is there. A half of them is a mistake: files
/// would quietly go somewhere else.
fn s3() -> Result<Option<S3Options>, String> {
    const NAMES: [&str; 7] = ["ENDPOINT", "BUCKET", "REGION", "KEY", "SECRET", "PREFIX", "PATH_STYLE"];
    let values = NAMES.map(|name| setting(&format!("YUWANG_S3_{name}"), "").trim().to_string());
    if values.iter().all(String::is_empty) {
        return Ok(None);
    }
    let missing: Vec<_> =
        (0..5).filter(|i| values[*i].is_empty()).map(|i| format!("YUWANG_S3_{}", NAMES[i])).collect();
    if !missing.is_empty() {
        return Err(format!("For files in S3 there is missing: {}", missing.join(", ")));
    }
    let [endpoint, bucket, region, key, secret, prefix, path_style] = values;
    let path_style = match path_style.as_str() {
        "" | "false" | "0" => false,
        "true" | "1" => true,
        other => return Err(format!("YUWANG_S3_PATH_STYLE must be true or false, not {other}")),
    };
    Ok(Some(S3Options { endpoint, region, bucket, key, secret, prefix, path_style }))
}

/// `None` unless it is wanted; otherwise how many proxies there are.
fn mcp() -> Result<Option<usize>, String> {
    if !yes("YUWANG_MCP")? {
        return Ok(None);
    }
    let proxies = setting("YUWANG_PROXIES", "0");
    proxies.parse().map(Some).map_err(|_| "YUWANG_PROXIES is a number".into())
}

fn yes(name: &str) -> Result<bool, String> {
    match setting(name, "0").as_str() {
        "0" | "false" => Ok(false),
        "1" | "true" => Ok(true),
        _ => Err(format!("{name} is 1 or 0")),
    }
}

/// The agent that is meant: there must be exactly one.
fn agent(agents: &Agents, which: &str) -> Result<agents::Entry, Box<dyn Error>> {
    let fits = |it: &agents::Entry| [&it.id, &it.prefix, &it.name].into_iter().any(|name| name == which);
    let mut found: Vec<_> = agents.list(None)?.into_iter().filter(fits).collect();
    match (found.pop(), found.len()) {
        (Some(one), 0) => Ok(one),
        (None, _) => Err(format!("no agent {which}").into()),
        _ => Err(format!("there are several {which}: say which by its id, see `agent list`").into()),
    }
}

fn run() -> Result<(), Box<dyn Error>> {
    let data = setting("YUWANG_DATA", "yuwang.db");
    let args: Vec<String> = std::env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>().as_slice() {
        [] => {
            let beside = Path::new(&data).with_extension("files");
            let files =
                std::env::var_os("YUWANG_FILES").filter(|value| !value.is_empty()).map_or(beside, Into::into);
            let listen = setting("YUWANG_LISTEN", "127.0.0.1:8787");
            let public = Some(setting("YUWANG_PUBLIC_URL", "")).filter(|url| !url.is_empty());
            let register = yes("YUWANG_OAUTH_REGISTER")?;
            let pages = yes("YUWANG_PAGES")?.then(|| Path::new(&data).with_extension("pages"));
            server::run(Settings { listen, data, files, s3: s3()?, mcp: mcp()?, public, register, pages })?;
        }
        ["key", "add", user] => {
            let key = Keys::open(&data)?.add(user)?;
            // Where it went: with another YUWANG_DATA the server won't know it.
            eprintln!("A key for {user}, in {data}. It is not shown again:");
            println!("{key}");
        }
        ["key", "list"] => {
            for key in Keys::open(&data)?.list()? {
                println!("{:<32}  {}…  {}", key.user, key.prefix, key.made);
            }
        }
        ["key", "remove", which] => match Keys::open(&data)?.remove(which)? {
            0 => return Err(format!("no key or user {which} in {data}").into()),
            removed => println!("Removed: {removed}"),
        },
        ["agent", "list"] => {
            Keys::open(&data)?;
            for it in Agents::open(&data)?.list(None)? {
                // One that signed in has no key.
                let how =
                    it.login.as_ref().map_or(format!("{}…", it.prefix), |login| match login.host.as_str() {
                        "" => "signed in".into(),
                        host => host.into(),
                    });
                println!("{}  {:<16}  {how}  {}", it.id, it.user, it.name);
            }
        }
        ["agent", "remove", which] => {
            Keys::open(&data)?;
            let agents = Agents::open(&data)?;
            let one = agent(&agents, which)?;
            agents.remove(&one.id)?;
            println!("Removed: {}", one.name);
        }
        ["agent", "log", which] => {
            Keys::open(&data)?;
            let agents = Agents::open(&data)?;
            for it in agents.calls(&agent(&agents, which)?.id)? {
                println!("{}  {:<18}  {:<8}  {}", it.when, it.tool, it.outcome, it.notes);
            }
        }
        ["help" | "--help" | "-h"] => println!("{USAGE}"),
        _ => return Err(USAGE.into()),
    }
    Ok(())
}

fn main() -> ExitCode {
    run().map_or_else(
        |error| {
            eprintln!("{error}");
            ExitCode::FAILURE
        },
        |()| ExitCode::SUCCESS,
    )
}
