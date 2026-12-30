//! The program as it is run: its own process, on a free port, with a new file.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Output, Stdio};
use std::time::{Duration, Instant};

const PROGRAM: &str = env!("CARGO_BIN_EXE_yuwang-server");

struct Server {
    data: PathBuf,
    address: String,
    process: Child,
}

impl Server {
    /// `name` is the test's: they run at the same time.
    fn start(name: &str) -> Self {
        let data = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join(format!("{name}.db"));
        for end in ["", "-wal", "-shm"] {
            let _ = std::fs::remove_file(format!("{}{end}", data.display()));
        }
        let _ = std::fs::remove_dir_all(data.with_extension("files"));
        Self::again(data, &[]).0
    }

    /// With what is there already, and the other lines it writes, the first ones too.
    fn again(data: PathBuf, settings: &[(&str, &str)]) -> (Self, impl BufRead) {
        let mut process = Command::new(PROGRAM)
            .env("YUWANG_LISTEN", "127.0.0.1:0")
            .env("YUWANG_DATA", &data)
            .envs(settings.iter().copied())
            .stderr(Stdio::piped())
            .spawn()
            .unwrap();
        let mut earlier = String::new();
        let mut lines = BufReader::new(process.stderr.take().unwrap());
        let address = loop {
            let mut line = String::new();
            assert!(lines.read_line(&mut line).unwrap() > 0, "it ended: {earlier}");
            // The bucket is tried at the same time, and may be told about first.
            match line.split_once("listening on ") {
                Some((_, rest)) => break rest.split(',').next().unwrap().to_string(),
                None => earlier += &line,
            }
        };
        (Self { address, data, process }, std::io::Cursor::new(earlier).chain(lines))
    }

    fn command(&self, args: &[&str]) -> Output {
        Command::new(PROGRAM).args(args).env("YUWANG_DATA", &self.data).output().unwrap()
    }

    fn key(&self, user: &str) -> String {
        let made = self.command(&["key", "add", user]);
        assert!(made.status.success());
        String::from_utf8(made.stdout).unwrap().trim().into()
    }

    /// Status, headers in lower case, body.
    fn send(&self, head: &str, key: Option<&str>, body: &str) -> (u16, String, String) {
        let mut stream = TcpStream::connect(&self.address).unwrap();
        let key = key.map(|key| format!("Authorization: Bearer {key}\r\n")).unwrap_or_default();
        write!(stream, "{head}\r\nHost: test\r\nConnection: close\r\n{key}\r\n{body}").unwrap();
        let mut answer = Vec::new();
        // Refused before all was read, the connection may end with an error: what counts is the answer.
        let ended = stream.read_to_end(&mut answer);
        let answer = String::from_utf8(answer).unwrap();
        let (head, body) = answer.split_once("\r\n\r\n").unwrap_or_else(|| panic!("{ended:?}"));
        (head[9..12].parse().unwrap(), head.to_lowercase(), body.into())
    }

    fn pull(&self, doc_id: &str, key: Option<&str>) -> (u16, String, String) {
        self.send(&format!("GET /api/sync/docs/{doc_id}/changes HTTP/1.1"), key, "")
    }

    fn blobs(&self, method: &str, route: &str, key: &str, body: &str) -> (u16, String, String) {
        let head = format!(
            "{method} /api/sync/blobs/{route} HTTP/1.1\r\nContent-Type: application/json\r\nContent-Length: {}",
            body.len()
        );
        self.send(&head, Some(key), body)
    }

    fn share(&self, method: &str, route: &str, key: Option<&str>, body: &str) -> (u16, String) {
        let head = format!("{method} /api/share{route} HTTP/1.1\r\nContent-Length: {}", body.len());
        let (status, headers, body) = self.send(&head, key, body);
        assert!(headers.contains(ANY_ORIGIN), "{headers}");
        (status, body)
    }

    /// Opened by this user's key, and the code used: the keys of the host and the guest.
    fn shared(&self, key: &str, writes: bool) -> (String, String) {
        let asked = format!(r#"{{"seconds":3600,"writes":{writes}}}"#);
        let (status, body) = self.share("POST", "", Some(key), &asked);
        assert_eq!(status, 200, "{body}");
        let host = value(&body, "key");
        (host.clone(), self.claimed(&host, &"ab".repeat(32)))
    }

    fn claimed(&self, host: &str, name: &str) -> String {
        let offer = format!(r#"{{"name":"{name}","sealed":"the password"}}"#);
        assert_eq!(self.share("POST", "/code", Some(host), &offer).0, 200);
        let (status, body) = self.share("POST", "/claim", None, &format!(r#"{{"name":"{name}"}}"#));
        assert!(status == 200 && value(&body, "sealed") == "the password", "{body}");
        value(&body, "key")
    }

    fn push(&self, doc_id: &str, key: &str, text: &str) -> (u16, String, String) {
        let body = format!(
            r#"{{"v":1,"model":"blocks/v1","pushId":"first","base":"","changes":[{{"op":"put","id":"b","baseHash":null,"after":null,"block":{{"id":"b","type":"paragraph","props":{{}},"content":[{{"text":"{text}","marks":{{}}}}]}}}}]}}"#
        );
        let head = format!(
            "POST /api/sync/docs/{doc_id}/push HTTP/1.1\r\nContent-Type: application/json\r\nContent-Length: {}",
            body.len()
        );
        self.send(&head, Some(key), &body)
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        let _ = self.process.kill();
        let _ = self.process.wait();
    }
}

/// A string in a flat JSON object.
fn value(json: &str, name: &str) -> String {
    let (_, rest) = json.split_once(&format!(r#""{name}":""#)).unwrap_or_else(|| panic!("no {name} in {json}"));
    rest.split('"').next().unwrap().into()
}

const ANY_ORIGIN: &str = "access-control-allow-origin: *";

#[test]
fn without_a_known_key_there_is_nothing() {
    let server = Server::start("unknown");
    server.key("alice");
    for key in [None, Some("yw_wrong"), Some("")] {
        let (status, headers, body) = server.pull("note", key);
        assert_eq!(status, 401);
        assert!(headers.contains(ANY_ORIGIN), "{headers}");
        assert!(body.contains(r#""code":"unauthenticated""#), "{body}");
    }
    // Before the body: it is announced, and never sent.
    let head = "POST /api/sync/docs/note/push HTTP/1.1\r\nContent-Type: application/json\r\nContent-Length: 1000";
    assert_eq!(server.send(head, None, "").0, 401);
}

#[test]
fn a_browser_may_ask_first_without_a_key() {
    let server = Server::start("preflight");
    let head = "OPTIONS /api/sync/docs/note/push HTTP/1.1\r\nOrigin: capacitor://localhost\r\nAccess-Control-Request-Method: POST\r\nAccess-Control-Request-Headers: authorization,content-type";
    let (status, headers, _) = server.send(head, None, "");
    assert_eq!(status, 204);
    for header in [
        ANY_ORIGIN,
        "access-control-allow-methods: get, post, put, delete",
        "access-control-allow-headers: authorization, content-type",
        "access-control-max-age: 86400",
    ] {
        assert!(headers.contains(header), "{header} is not in {headers}");
    }
}

#[test]
fn users_have_their_own_notes_and_all_their_keys_open_them() {
    let server = Server::start("users");
    let (phone, laptop, other) = (server.key("alice"), server.key("alice"), server.key("bob"));
    assert_eq!(server.push("note", &phone, "of-alice").0, 200);
    assert!(server.pull("note", Some(&laptop)).2.contains("of-alice"));
    assert!(server.pull("note", Some(&other)).2.contains(r#""exists":false"#));

    assert_eq!(server.push("note", &other, "of-bob").0, 200);
    assert!(server.pull("note", Some(&other)).2.contains("of-bob"));
    let (status, _, body) = server.pull("note", Some(&phone));
    assert_eq!(status, 200);
    assert!(body.contains("of-alice") && !body.contains("of-bob"), "{body}");
    // Not by naming the other one's either.
    assert!(server.pull("alice%2Fnote", Some(&other)).2.contains(r#""exists":false"#));
    assert!(server.pull("..%2Falice%2Fnote", Some(&other)).2.contains(r#""exists":false"#));
}

#[test]
fn a_removed_key_is_refused_at_once() {
    let server = Server::start("removed");
    let (lost, kept) = (server.key("alice"), server.key("alice"));
    assert_eq!(server.pull("note", Some(&lost)).0, 200);
    assert!(server.command(&["key", "remove", &lost[..9]]).status.success());
    assert_eq!(server.pull("note", Some(&lost)).0, 401);
    assert_eq!(server.pull("note", Some(&kept)).0, 200);
    let whole = server.key("alice");
    assert!(server.command(&["key", "remove", &whole]).status.success());
    assert_eq!(server.pull("note", Some(&whole)).0, 401);
    assert_eq!(server.pull("note", Some(&kept)).0, 200);
    assert!(server.command(&["key", "remove", "alice"]).status.success());
    assert_eq!(server.pull("note", Some(&kept)).0, 401);
}

#[test]
fn a_push_has_a_limit() {
    let server = Server::start("limit");
    let key = server.key("alice");
    // Sent to its end, and answered: not a connection that breaks.
    let (status, headers, body) = server.push("note", &key, &"x".repeat(64 << 20));
    assert_eq!(status, 413);
    assert!(headers.contains(ANY_ORIGIN) && body.contains(r#""code":"too-large""#), "{headers}\n{body}");
    // More than the web framework or the core would take by themselves.
    assert_eq!(server.push("note", &key, &"x".repeat(5 << 20)).0, 200);
    let (_, _, info) = server.send("GET /api/sync/docs/note/info HTTP/1.1", Some(&key), "");
    assert!(info.contains(r#""maxPushBytes":67108864"#) && info.contains(r#""maxBlockBytes":33554432"#), "{info}");
}

#[test]
fn files_belong_to_a_user() {
    let server = Server::start("files");
    let (phone, laptop, other) = (server.key("alice"), server.key("alice"), server.key("bob"));
    let name = "0a".repeat(32);
    let names = format!(r#"{{"names":["{name}"]}}"#);
    assert!(server.blobs("POST", "check", &phone, &names).2.contains(&format!(r#""url":"blobs/{name}""#)));
    let (status, headers, _) = server.blobs("PUT", &name, &phone, "a picture");
    assert!(status == 204 && headers.contains(ANY_ORIGIN), "{status} {headers}");
    assert_eq!(server.blobs("GET", &name, &laptop, "").2, "a picture");
    assert_eq!(server.blobs("GET", &name, &other, "").0, 404);
    assert!(server.blobs("POST", "links", &other, &names).2.contains(r#""links":[]"#));
    assert_eq!(server.blobs("GET", &name, "yw_wrong", "").0, 401);
    // Beside the data, and still there for the next start.
    assert!(server.data.with_extension("files").join("alice").join(&name).is_file());
    let data = server.data.clone();
    drop(server);
    let (server, _) = Server::again(data, &[]);
    assert_eq!(server.blobs("GET", &name, &phone, "").2, "a picture");
}

const S3: [(&str, &str); 6] = [
    ("YUWANG_S3_ENDPOINT", "http://127.0.0.1:1"),
    ("YUWANG_S3_BUCKET", "notes"),
    ("YUWANG_S3_REGION", "auto"),
    ("YUWANG_S3_KEY", "the-key"),
    ("YUWANG_S3_SECRET", "the-secret"),
    ("YUWANG_S3_PATH_STYLE", "true"),
];

#[test]
fn new_files_go_to_a_bucket_once_there_is_one() {
    let server = Server::start("bucket");
    let key = server.key("alice");
    let (old, new) = ("01".repeat(32), "02".repeat(32));
    assert_eq!(server.blobs("PUT", &old, &key, "old").0, 204);
    let data = server.data.clone();
    drop(server);
    let (server, mut lines) = Server::again(data, &S3);
    let names = format!(r#"{{"names":["{old}","{new}"]}}"#);
    let (_, _, answer) = server.blobs("POST", "check", &key, &names);
    let address = format!("http://127.0.0.1:1/notes/alice/{new}?X-Amz-Algorithm=AWS4-HMAC-SHA256&");
    assert!(answer.contains(&address) && !answer.contains(&old) && !answer.contains("the-secret"), "{answer}");
    assert_eq!(server.blobs("GET", &old, &key, "").2, "old");
    // Nobody is there: said, and the notes work without it.
    let mut line = String::new();
    lines.read_line(&mut line).unwrap();
    assert!(line.contains("the bucket cannot be used") && !line.contains("the-"), "{line}");
    assert_eq!(server.push("note", &key, "text").0, 200);
}

#[test]
fn half_a_bucket_is_refused_at_the_start() {
    let data = PathBuf::from(env!("CARGO_TARGET_TMPDIR")).join("half.db");
    let start = |settings: &[(&str, &str)]| {
        let mut server = Command::new(PROGRAM);
        // An address that cannot be had: should it start after all, it ends.
        server.env("YUWANG_LISTEN", "256.0.0.1:0").env("YUWANG_DATA", &data).envs(settings.iter().copied());
        let output = server.output().unwrap();
        assert!(!output.status.success());
        let said = String::from_utf8(output.stderr).unwrap();
        assert!(!said.contains("the-secret"), "{said}");
        said
    };
    for (left_out, _) in &S3[..5] {
        let rest: Vec<_> = S3.into_iter().filter(|(name, _)| name != left_out).collect();
        let said = start(&rest);
        assert!(said.contains(left_out) && said.matches("YUWANG").count() == 1, "{said}");
    }
    let with = |name, value| start(&S3.map(|(key, old)| if key == name { (key, value) } else { (key, old) }));
    assert!(with("YUWANG_S3_PATH_STYLE", "maybe").contains("true or false"));
    assert!(with("YUWANG_S3_ENDPOINT", "s3.example.com").contains("https://"));
    assert!(with("YUWANG_S3_ENDPOINT", "https://s3.example.com/notes").contains("host only"));
    assert!(start(&S3).contains("256.0.0.1"), "complete, and only the address is wrong");
}

#[test]
fn keys_are_made_listed_and_removed() {
    let server = Server::start("commands");
    let key = server.key("alice");
    assert!(key.starts_with("yw_") && key.len() == 43, "{key}");
    assert_ne!(server.key("bob-2"), key);

    let list = String::from_utf8(server.command(&["key", "list"]).stdout).unwrap();
    let lines: Vec<&str> = list.lines().collect();
    assert_eq!(lines.len(), 2);
    assert!(lines[0].starts_with("alice ") && lines[0].contains(&key[..9]), "{list}");
    assert!(lines[1].starts_with("bob-2 "), "{list}");
    assert!(!list.contains(&key));

    for user in ["", "Alice", "a/b", "yw_x", "名", &"a".repeat(33)] {
        assert!(!server.command(&["key", "add", user]).status.success(), "{user}");
    }
    for wrong in [&["key", "remove", "nobody"][..], &["key"], &["serve"]] {
        assert!(!server.command(wrong).status.success(), "{wrong:?}");
    }
    let (file, key) = (std::fs::read(&server.data).unwrap(), key.as_bytes());
    let log = std::fs::read(format!("{}-wal", server.data.display())).unwrap();
    assert!(![file, log].iter().any(|bytes| bytes.windows(key.len()).any(|part| part == key)));
}

#[test]
fn it_ends_when_told_to() {
    let mut server = Server::start("stop");
    let key = server.key("alice");
    server.push("note", &key, "written");
    // Connected and silent: it does not keep the server.
    let _idle = TcpStream::connect(&server.address).unwrap();
    assert!(Command::new("kill").arg(server.process.id().to_string()).status().unwrap().success());
    assert!(server.process.wait().unwrap().success());
    // Closed properly, SQLite has put its log into the file.
    assert!(!PathBuf::from(format!("{}-wal", server.data.display())).exists());
}

#[test]
fn a_shared_note_is_all_that_its_keys_open() {
    let server = Server::start("shared");
    let alice = server.key("alice");
    server.push("note", &alice, "of-alice");
    let (host, guest) = server.shared(&alice, true);
    assert!(host.starts_with("ys_") && guest.starts_with("ys_") && host != guest);
    for key in [&host, &guest] {
        assert!(server.pull("note", Some(key)).2.contains(r#""exists":false"#), "not the one of alice");
        assert!(server.pull("..%2Falice%2Fnote", Some(key)).2.contains(r#""exists":false"#));
    }
    assert_eq!(server.push("vault", &host, "keys").0, 200);
    assert_eq!(server.push("note", &guest, "from-the-guest").0, 200);
    assert!(server.pull("note", Some(&host)).2.contains("from-the-guest"));
    assert!(server.pull("note", Some(&alice)).2.contains("of-alice"));
    // It has the note and nothing else to write in, and cannot open more.
    assert_eq!(server.push("vault", &guest, "others").0, 403);
    assert_eq!(server.push("index", &guest, "more").0, 403);
    assert_eq!(server.share("POST", "", Some(&guest), r#"{"seconds":3600,"writes":true}"#).0, 401);
    for route in ["/code", "/extend"] {
        assert_eq!(server.share("POST", route, Some(&guest), r#"{"seconds":3600}"#).0, 403);
    }
    // Neither are their files those of alice.
    let name = "0a".repeat(32);
    assert_eq!(server.blobs("PUT", &name, &alice, "a picture").0, 204);
    assert_eq!(server.blobs("GET", &name, &guest, "").0, 404);
    assert_eq!(server.blobs("PUT", &name, &guest, "another").0, 204);
    assert_eq!(server.blobs("GET", &name, &host, "").2, "another");
    assert_eq!(server.blobs("GET", &name, &alice, "").2, "a picture");
}

#[test]
fn a_guest_may_be_there_only_to_read() {
    let server = Server::start("reader");
    let (host, guest) = server.shared(&server.key("alice"), false);
    server.push("note", &host, "to-read");
    assert!(server.pull("note", Some(&guest)).2.contains("to-read"));
    assert_eq!(server.push("note", &guest, "written").0, 403);
    assert_eq!(server.blobs("PUT", &"0a".repeat(32), &guest, "a picture").0, 403);
    let (_, _, info) = server.send("GET /api/sync/docs/note/info HTTP/1.1", Some(&guest), "");
    assert!(info.contains(r#""write":false"#), "{info}");
}

#[test]
fn a_code_is_good_once_and_brings_one_guest() {
    let server = Server::start("codes");
    let (host, first) = server.shared(&server.key("alice"), true);
    let name = "ab".repeat(32);
    let claim = format!(r#"{{"name":"{name}"}}"#);
    assert_eq!(server.share("POST", "/claim", None, &claim).0, 404, "used");
    let look = |key: &str| server.share("GET", "", Some(key), "");
    let state = look(&host).1;
    assert!(state.contains(r#""guest":"here""#) && state.contains(r#""code":false"#), "{state}");
    assert_eq!(server.push("note", &first, "text").0, 200);
    assert!(look(&host).1.contains(r#""rev":1"#));

    // Another one takes the place of the first.
    let second = server.claimed(&host, &"cd".repeat(32));
    assert_eq!((look(&first).0, look(&second).0), (401, 200));
    // Only the last code counts.
    for name in ["01", "02"] {
        let offer = format!(r#"{{"name":"{}","sealed":"x"}}"#, name.repeat(32));
        assert_eq!(server.share("POST", "/code", Some(&host), &offer).0, 200);
    }
    assert!(look(&host).1.contains(r#""code":true"#));
    let claim =
        |name: &str| server.share("POST", "/claim", None, &format!(r#"{{"name":"{}"}}"#, name.repeat(32))).0;
    assert_eq!((claim("01"), claim("02")), (404, 200));
    assert_eq!(look(&second).0, 401);
}

#[test]
fn a_shared_note_ends() {
    let server = Server::start("ends");
    let alice = server.key("alice");
    let look = |key: &str| server.share("GET", "", Some(key), "");

    // Given back by the guest, who may come again with another code.
    let (host, guest) = server.shared(&alice, true);
    assert_eq!(server.share("POST", "/end", Some(&guest), "").0, 200);
    assert_eq!(look(&guest).0, 401);
    assert!(look(&host).1.contains(r#""guest":"none""#));
    let guest = server.claimed(&host, &"cd".repeat(32));

    // Its time is over: the host still gets what was written, the guest nothing.
    server.push("note", &guest, "the-last-words");
    assert_eq!(server.share("POST", "/extend", Some(&host), r#"{"seconds":0}"#).0, 200);
    assert_eq!((server.pull("note", Some(&guest)).0, look(&guest).0), (401, 401));
    assert!(server.pull("note", Some(&host)).2.contains("the-last-words"));
    assert!(look(&host).1.contains(r#""left":0"#));

    // Ended by the host, nothing of it is left. Another one stays.
    let (other, _) = server.shared(&alice, true);
    server.push("note", &other, "of-the-other");
    assert_eq!(server.share("POST", "/end", Some(&host), "").0, 200);
    assert_eq!(look(&host).0, 401);
    assert!(server.pull("note", Some(&other)).2.contains("of-the-other"));

    // Without the key it was opened with, it is over as well.
    assert!(server.command(&["key", "remove", &alice]).status.success());
    assert_eq!(look(&other).0, 401);
}

#[test]
fn what_is_asked_of_a_shared_note_has_limits() {
    let server = Server::start("odd");
    let alice = server.key("alice");
    let open = |body: &str| server.share("POST", "", Some(&alice), body).0;
    for wrong in ["", "{}", r#"{"seconds":59,"writes":true}"#, r#"{"seconds":604801,"writes":true}"#] {
        assert_eq!(open(wrong), 400, "{wrong}");
    }
    for key in [None, Some("yw_wrong"), Some("ys_wrong")] {
        assert_eq!(server.share("POST", "", key, r#"{"seconds":3600,"writes":true}"#).0, 401);
        assert_eq!(server.share("GET", "", key, "").0, 401);
    }
    let (host, _) = server.shared(&alice, true);
    assert_eq!(server.share("POST", "/code", Some(&host), r#"{"name":"short","sealed":"x"}"#).0, 400);
    assert_eq!(server.share("POST", "/nothing", Some(&host), "").0, 404);
    let long = format!(r#"{{"name":"{}","sealed":"{}"}}"#, "ab".repeat(32), "x".repeat(5000));
    assert_eq!(server.share("POST", "/code", Some(&host), &long).0, 413);
}

/* -------------------------------- AI tools ------------------------------- */

const MCP: &[(&str, &str)] = &[("YUWANG_MCP", "1")];

fn sha(text: &str) -> String {
    use sha2::Digest;
    sha2::Sha256::digest(text).iter().map(|byte| format!("{byte:02x}")).collect()
}

/// What the app sends for a new agent; nobody can open what is wrapped here.
fn new_agent(name: &str, key: &str, may: &str) -> String {
    let wrapped = "A".repeat(122) + "A=";
    format!(
        r#"{{"name":"{name}","hash":"{}","prefix":"{}","wrapped":"{wrapped}","may":{may}}}"#,
        sha(key),
        &key[..9]
    )
}

impl Server {
    fn agents(&self, method: &str, route: &str, key: Option<&str>, body: &str) -> (u16, String) {
        let head = format!("{method} /api/agents{route} HTTP/1.1\r\nContent-Length: {}", body.len());
        let (status, headers, body) = self.send(&head, key, body);
        assert!(headers.contains(ANY_ORIGIN), "{headers}");
        (status, body)
    }

    fn mcp(&self, key: Option<&str>, more: &str, method: &str, params: &str) -> (u16, String, String) {
        let body = format!(r#"{{"jsonrpc":"2.0","id":1,"method":"{method}","params":{params}}}"#);
        let head = format!(
            "POST /mcp HTTP/1.1\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\n{more}Content-Length: {}",
            body.len()
        );
        self.send(&head, key, &body)
    }

    fn tool(&self, key: &str, name: &str) -> (u16, String) {
        let (status, _, body) =
            self.mcp(Some(key), "", "tools/call", &format!(r#"{{"name":"{name}","arguments":{{}}}}"#));
        (status, body)
    }
}

const AGENT: &str = "ym_first0000000000000000000000000000000000";

#[test]
fn no_ai_tools_unless_wanted() {
    let server = Server::start("no-agents");
    let key = server.key("ann");
    assert_eq!(server.agents("GET", "", Some(&key), "").0, 404);
    assert_eq!(server.mcp(Some(&key), "", "tools/list", "{}").0, 404);
}

#[test]
fn ai_tools_belong_to_a_user() {
    let first = Server::start("agents");
    let (server, _) = Server::again(first.data.clone(), MCP);
    let (ann, bob) = (server.key("ann"), server.key("bob"));
    let read = r#"{"preset":"read"}"#;
    assert_eq!(server.agents("GET", "", None, "").0, 401);
    assert_eq!(
        server.agents("GET", "", Some(&ann), ""),
        (200, r#"{"agents":[],"begins":true,"context":true,"signIn":false}"#.into())
    );

    // What could not be used later is not taken.
    for (body, what) in [
        (new_agent("", AGENT, read), "name"),
        (new_agent("A", AGENT, r#"{"preset":"all"}"#), "may"),
        (new_agent("A", AGENT, r#"{"preset":"read","what":1}"#), "may"),
        (new_agent("A", AGENT, read).replace(&sha(AGENT), "12"), "hash"),
        (new_agent("A", AGENT, read).replace("ym_first0", "xx_first0"), "prefix"),
        (new_agent("A", AGENT, read).replace("AAAA", ""), "wrapped"),
    ] {
        let (status, said) = server.agents("POST", "", Some(&ann), &body);
        assert!(status == 400 && said.contains(what), "{what}: {status} {said}");
    }

    let (status, made) = server.agents("POST", "", Some(&ann), &new_agent("工作助手", AGENT, read));
    assert_eq!(status, 200, "{made}");
    let id = made.split('"').nth(3).unwrap().to_string();
    let list = server.agents("GET", "", Some(&ann), "").1;
    assert!(list.contains("工作助手") && list.contains("ym_first0") && !list.contains(AGENT), "{list}");
    assert!(!list.contains(&sha(AGENT)) && !list.contains("AAAA"), "{list}");

    // Somebody else neither sees nor changes it, and is told as of one that is not there.
    assert_eq!(
        server.agents("GET", "", Some(&bob), "").1,
        r#"{"agents":[],"begins":true,"context":true,"signIn":false}"#
    );
    for route in [format!("/{id}"), format!("/{id}/remove"), "/none".into()] {
        assert_eq!(server.agents("POST", &route, Some(&bob), "{}").0, 404, "{route}");
    }
    assert_eq!(server.agents("GET", &format!("/{id}/calls"), Some(&bob), "").0, 404);

    // The key of an agent is for /mcp only, and that of a user for the rest.
    assert_eq!(server.agents("GET", "", Some(AGENT), "").0, 401);
    assert_eq!(server.pull("index", Some(AGENT)).0, 401);
    assert_eq!(server.mcp(Some(&ann), "", "tools/list", "{}").0, 401);
    assert_eq!(server.mcp(None, "", "tools/list", "{}").0, 401);

    let (status, headers, tools) = server.mcp(Some(AGENT), "", "tools/list", "{}");
    assert_eq!(status, 200, "{tools}");
    // What the assistant knows and the stickers are only for a key that says so: none from before does.
    assert!(!tools.contains("get_context") && !tools.contains("list_stickers"), "{tools}");
    let may = r#"{"may":{"preset":"ask","rules":[{"set":{"context.read":"auto","memory.write":"ask","context.write":"review","stickers.use":"auto"}}]}}"#;
    assert_eq!(server.agents("POST", &format!("/{id}"), Some(&ann), may).0, 200);
    let tools = server.mcp(Some(AGENT), "", "tools/list", "{}").2;
    assert!(tools.contains("get_context") && tools.contains("list_stickers"), "{tools}");
    let back = format!(r#"{{"may":{read}}}"#);
    assert_eq!(server.agents("POST", &format!("/{id}"), Some(&ann), &back).0, 200);
    assert!(tools.contains("search_notes") && !headers.contains("access-control"), "{headers} {tools}");
    // A web page may not.
    assert_eq!(server.mcp(Some(AGENT), "Origin: https://example.com\r\n", "tools/list", "{}").0, 403);
    let (status, said) = server.tool(AGENT, "get_status");
    assert!(status == 200 && said.contains("工作助手"), "{said}");
    // What is wrapped here opens nothing; that is told, and the server goes on.
    let (status, said) = server.tool(AGENT, "list_notes");
    assert!(status == 200 && said.contains("does not open"), "{said}");

    let calls = server.agents("GET", &format!("/{id}/calls"), Some(&ann), "").1;
    assert!(calls.contains("list_notes") && calls.contains("get_status"), "{calls}");
    // How they got on: of one's own agents only, and nothing of what was in it.
    let uses = server.agents("GET", "/uses", Some(&ann), "").1;
    assert!(uses.contains(r#""by":"工作助手""#) && uses.contains(r#""tool":"get_status""#), "{uses}");
    assert!(uses.contains(r#""failed":1"#) && uses.contains(r#""why":{""#), "{uses}");
    assert_eq!(server.agents("GET", "/uses", Some(&bob), "").1, r#"{"uses":[]}"#);
    assert_eq!(server.agents("GET", "/uses", None, "").0, 401);
    let log = String::from_utf8(server.command(&["agent", "log", "工作助手"]).stdout).unwrap();
    assert!(log.lines().next().unwrap().contains("list_notes"), "{log}");
    assert!(server.agents("GET", "", Some(&ann), "").1.contains(r#""used":1"#));

    // A change counts with the next call, and so does the end of it.
    let (status, said) = server.agents(
        "POST",
        &format!("/{id}"),
        Some(&ann),
        r#"{"may":{"preset":"read","expires":"2020-01-01"}}"#,
    );
    assert_eq!(status, 200, "{said}");
    assert_eq!(server.tool(AGENT, "get_status").0, 401);
    assert_eq!(server.agents("POST", &format!("/{id}"), Some(&ann), &format!(r#"{{"may":{read}}}"#)).0, 200);
    assert_eq!(server.tool(AGENT, "get_status").0, 200);
    assert!(server.agents("GET", "", Some(&ann), "").1.contains("工作助手"));

    // Without any key of its user it is good for nothing.
    server.command(&["key", "remove", "ann"]);
    assert_eq!(server.tool(AGENT, "get_status").0, 401);
    let ann = server.key("ann");
    assert_eq!(server.tool(AGENT, "get_status").0, 200);
    assert_eq!(server.agents("POST", &format!("/{id}/remove"), Some(&ann), "{}").0, 200);
    assert_eq!(server.tool(AGENT, "get_status").0, 401);
    assert_eq!(server.agents("POST", &format!("/{id}/remove"), Some(&ann), "{}").0, 404);

    server.agents("POST", "", Some(&ann), &new_agent("Two", AGENT, read));
    let list = String::from_utf8(server.command(&["agent", "list"]).stdout).unwrap();
    assert!(list.contains("ann") && list.contains("ym_first0") && list.contains("Two"), "{list}");
    assert!(server.command(&["agent", "remove", "Two"]).status.success());
    assert!(!server.command(&["agent", "remove", "Two"]).status.success());
    assert_eq!(server.tool(AGENT, "get_status").0, 401);
}

#[test]
fn news_is_for_a_user_with_agents() {
    let first = Server::start("news");
    let key = first.key("ann");
    let get =
        |server: &Server, more: &str, key: Option<&str>| server.agents("GET", &format!("/news{more}"), key, "");
    assert_eq!(get(&first, "", Some(&key)).0, 404);
    let (server, _) = Server::again(first.data.clone(), MCP);
    assert_eq!(get(&server, "", None).0, 401);
    assert_eq!(get(&server, "", Some(AGENT)).0, 401);

    // Nobody to wait for: at once, also with the number that is known.
    let number = |said: &str| said.split([':', ',']).nth(1).unwrap().to_string();
    let (status, said) = get(&server, "", Some(&key));
    assert!(status == 200 && said.contains(r#""agents":0"#), "{said}");
    let known = format!("?seen={}", number(&said));
    let start = Instant::now();
    assert_eq!(get(&server, &known, Some(&key)), (200, said));
    assert!(start.elapsed() < Duration::from_secs(5));

    // With one, the first question is answered at once, and so is one from before a restart.
    server.agents("POST", "", Some(&key), &new_agent("A", AGENT, r#"{"preset":"read"}"#));
    for more in ["", "?seen=1"] {
        let (status, said) = get(&server, more, Some(&key));
        assert!(status == 200 && said.contains(r#""agents":1"#), "{said}");
    }
    assert!(start.elapsed() < Duration::from_secs(5));
}

#[test]
fn signing_in_is_offered_only_where_it_can_work() {
    let first = Server::start("sign-in");
    let key = first.key("ann");
    let (server, _) = Server::again(first.data.clone(), MCP);
    let get =
        |server: &Server, path: &str, key: Option<&str>| server.send(&format!("GET {path} HTTP/1.1"), key, "");
    assert_eq!(get(&server, "/.well-known/oauth-protected-resource/mcp", None).0, 404);
    assert!(get(&server, "/api/agents", Some(&key)).2.contains(r#""signIn":false"#));
    assert!(!server.mcp(None, "", "tools/list", "{}").1.contains("resource_metadata"));

    let public = [MCP[0], ("YUWANG_PUBLIC_URL", "https://Notes.example.com:443/")];
    let (server, _) = Server::again(first.data.clone(), &public);
    let (status, headers, about) = get(&server, "/.well-known/oauth-protected-resource/mcp", None);
    assert!(status == 200 && about.contains(r#""resource":"https://notes.example.com/mcp""#), "{about}");
    // Pages of others have no business there.
    assert!(!headers.contains("access-control"), "{headers}");
    let (_, headers, _) = server.mcp(None, "", "tools/list", "{}");
    assert!(
        headers.contains("resource_metadata=\"https://notes.example.com/.well-known/oauth-protected-resource/mcp")
    );
    assert_eq!(get(&server, "/oauth/register", None).0, 404);
    let (status, headers, page) = get(&server, "/oauth/authorize?client_id=%3Cscript%3E", None);
    assert!(status == 400 && headers.contains("script-src 'none'") && !page.contains("<script"), "{page}");
    assert_eq!(get(&server, "/api/agents/connect/ABCD-EFGH", Some(&key)).0, 404);
    assert_eq!(get(&server, "/api/agents/connect/ABCD-EFGH", None).0, 401);

    let wrong = Command::new(PROGRAM)
        .env("YUWANG_DATA", &first.data)
        .envs([MCP[0], ("YUWANG_PUBLIC_URL", "notes.example.com")])
        .env("YUWANG_LISTEN", "127.0.0.1:0")
        .output()
        .unwrap();
    assert!(!wrong.status.success() && String::from_utf8_lossy(&wrong.stderr).contains("public address"));
}

/* ------------------------------ public notes ------------------------------ */

const PAGES: &[(&str, &str)] = &[("YUWANG_PAGES", "1")];
/// The SHA-256 of "hello".
const HELLO: &str = "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824";

impl Server {
    fn with_pages(name: &str) -> Self {
        let data = Self::start(name).data.clone();
        let _ = std::fs::remove_dir_all(data.with_extension("pages"));
        Self::again(data, PAGES).0
    }

    fn pages(&self, method: &str, route: &str, key: Option<&str>, body: &str) -> (u16, String) {
        let head = format!("{method} /api/pages{route} HTTP/1.1\r\nContent-Length: {}", body.len());
        let (status, headers, body) = self.send(&head, key, body);
        assert!(headers.contains(ANY_ORIGIN), "{headers}");
        (status, body)
    }

    /// A note of one paragraph.
    fn publish(&self, note: &str, key: &str, text: &str, files: &str) -> (u16, String) {
        let blocks = format!(r#"[{{"id":"a","type":"paragraph","props":{{}},"content":[{{"text":"{text}"}}]}}]"#);
        let body =
            format!(r#"{{"title":"A trip","version":"1","listed":false,"blocks":{blocks},"files":[{files}]}}"#);
        self.pages("PUT", &format!("/notes/{note}"), Some(key), &body)
    }

    fn visit(&self, path: &str) -> (u16, String, String) {
        self.send(&format!("GET /p/{path} HTTP/1.1"), None, "")
    }
}

#[test]
fn a_public_note_can_be_read_by_anybody_until_it_is_taken_back() {
    let server = Server::with_pages("public");
    let key = server.key("alice");
    let named = format!(r#"{{"name":"1.png","type":"image/png","file":"{HELLO}"}}"#);
    // Its files come first.
    assert_eq!(server.publish("trip", &key, "x", &named).0, 400);
    let asked = format!(r#"{{"files":["{HELLO}"]}}"#);
    assert!(server.pages("POST", "/missing", Some(&key), &asked).1.contains(HELLO));
    assert_eq!(server.pages("PUT", &format!("/files/{HELLO}"), Some(&key), "hello").0, 204);
    assert!(!server.pages("POST", "/missing", Some(&key), &asked).1.contains(HELLO));

    let (status, body) = server.publish("trip", &key, "first", &named);
    assert_eq!(status, 200, "{body}");
    let id = value(&body, "id");
    assert_eq!(id.len(), 16);
    let (status, headers, page) = server.visit(&format!("{id}/"));
    assert!(status == 200 && page.contains("<title>A trip</title>") && page.contains("<p>first</p>"), "{page}");
    assert!(!page.contains("<script"));
    for header in [
        "content-type: text/html; charset=utf-8",
        "default-src 'none'",
        "sandbox allow-popups",
        "x-robots-tag: noindex",
        "x-content-type-options: nosniff",
        "referrer-policy: no-referrer",
        "cache-control: no-cache",
    ] {
        assert!(headers.contains(header), "{header} is not in {headers}");
    }
    let (status, headers, _) = server.visit(&id);
    assert!(status == 308 && headers.contains(&format!("location: {}/", id.to_lowercase())), "{headers}");
    let (_, headers, _) = server.visit(&format!("{id}/"));
    // Neither scripts, nor the app's own origin.
    assert!(!headers.contains("script-src") && !headers.contains("allow-same-origin"), "{headers}");
    let (status, headers, file) = server.visit(&format!("{id}/1.png"));
    assert_eq!((status, file.as_str()), (200, "hello"));
    assert!(headers.contains("content-type: image/png"), "{headers}");
    assert_eq!(server.visit(&format!("{id}/2.png")).0, 404);

    // Another time the address stays, and what is not used any more goes.
    let (_, body) = server.publish("trip", &key, "second", "");
    assert_eq!(value(&body, "id"), id);
    assert!(server.visit(&format!("{id}/")).2.contains("<p>second</p>"));
    assert_eq!(server.visit(&format!("{id}/1.png")).0, 404);
    assert!(server.pages("POST", "/missing", Some(&key), &asked).1.contains(HELLO));
    let folder = server.data.with_extension("pages").join("alice");
    assert_eq!(std::fs::read_dir(folder).map_or(0, Iterator::count), 0);

    assert!(server.pages("GET", "", Some(&key), "").1.contains(r#""note":"trip""#));
    assert_eq!(server.pages("DELETE", "/notes/trip", Some(&key), "").0, 200);
    assert_eq!(server.visit(&format!("{id}/")).0, 404);
    assert!(!server.pages("GET", "", Some(&key), "").1.contains("trip"));
    let (_, body) = server.publish("trip", &key, "again", "");
    assert_ne!(value(&body, "id"), id);
}

#[test]
fn public_notes_belong_to_who_made_them() {
    let server = Server::with_pages("public-owner");
    let (alice, bob) = (server.key("alice"), server.key("bob"));
    let (_, body) = server.publish("note", &alice, "of-alice", "");
    let id = value(&body, "id");
    // The same note elsewhere is another one, and nobody takes back what is not theirs.
    let (_, other) = server.publish("note", &bob, "of-bob", "");
    assert_ne!(value(&other, "id"), id);
    assert_eq!(server.pages("DELETE", "/notes/note", Some(&bob), "").0, 200);
    assert!(server.visit(&format!("{id}/")).2.contains("<p>of-alice</p>"));
    assert!(!server.pages("GET", "", Some(&bob), "").1.contains(&id));
    for (method, route) in [("GET", ""), ("POST", "/missing"), ("PUT", "/notes/note"), ("DELETE", "/notes/note")] {
        assert_eq!(server.pages(method, route, None, "{}").0, 401, "{method} {route}");
        assert_eq!(server.pages(method, route, Some("yw_nobody"), "{}").0, 401, "{method} {route}");
    }
    assert_eq!(server.pages("PUT", &format!("/files/{HELLO}"), None, "hello").0, 401);
    assert!(server.command(&["key", "remove", "alice"]).status.success());
    assert_eq!(server.visit(&format!("{id}/")).0, 404);
}

#[test]
fn a_file_is_what_it_says_and_opens_only_if_it_is_a_picture() {
    let server = Server::with_pages("public-files");
    let key = server.key("alice");
    assert_eq!(server.pages("PUT", &format!("/files/{HELLO}"), Some(&key), "hullo").0, 400);
    assert_eq!(server.pages("PUT", "/files/..%2F..%2Fpasswd", Some(&key), "hello").0, 400);
    assert_eq!(server.pages("PUT", &format!("/files/{HELLO}"), Some(&key), "hello").0, 204);
    for name in ["../1.png", ".1", "a b", ""] {
        let named = format!(r#"{{"name":"{name}","type":"image/png","file":"{HELLO}"}}"#);
        assert_eq!(server.publish("note", &key, "x", &named).0, 400, "{name}");
    }
    let named = format!(r#"{{"name":"1.html","type":"text/html","file":"{HELLO}","saved":"表 1.html"}}"#);
    let id = value(&server.publish("note", &key, "x", &named).1, "id");
    let (_, headers, _) = server.visit(&format!("{id}/1.html"));
    assert!(headers.contains("content-type: application/octet-stream"), "{headers}");
    assert!(headers.contains("content-disposition: attachment; filename*=utf-8''%e8%a1%a8%201.html"), "{headers}");
}

#[test]
fn a_page_that_is_known_is_not_sent_again() {
    let server = Server::with_pages("public-known");
    let key = server.key("alice");
    let id = value(&server.publish("note", &key, "once", "").1, "id");
    let (_, headers, _) = server.visit(&format!("{id}/"));
    let tag = headers.split_once("etag: ").unwrap().1.split("\r\n").next().unwrap().to_string();
    let ask = format!("GET /p/{id}/ HTTP/1.1\r\nIf-None-Match: {tag}");
    let (status, _, body) = server.send(&ask, None, "");
    assert_eq!((status, body.as_str()), (304, ""));
}

#[test]
fn a_page_looks_as_the_note_and_as_this_server_would_make_it() {
    let server = Server::with_pages("public-look");
    let key = server.key("alice");
    let send = |look: &str, blocks: &str| {
        let body = format!(r#"{{"title":"A","version":"1","blocks":{blocks},"look":{look}}}"#);
        server.pages("PUT", "/notes/note", Some(&key), &body)
    };
    let picture = r#"[{"id":"a","type":"image","props":{"src":"1","alt":"x"}}]"#;
    let (status, body) = send(r#"{"font":"kai","textSize":20}"#, picture);
    assert_eq!(status, 200, "{body}");
    let id = value(&body, "id");
    let (_, _, page) = server.visit(&format!("{id}/"));
    assert!(page.contains("data-font=\"kai\"") && page.contains("--page-text:20px") && page.contains("src=\"1\""));
    assert_eq!(send(r#"{"font":"url(x)"}"#, "[]").0, 400);
    assert_eq!(send("{}", "{").0, 400);

    // Made by an older one.
    let db = rusqlite::Connection::open(&server.data).unwrap();
    db.execute("UPDATE yuwang_pages SET html = 'old', made_by = 'before'", []).unwrap();
    assert_eq!(server.visit(&format!("{id}/")).2, page);
    let made: String = db.query_row("SELECT html FROM yuwang_pages", [], |row| row.get(0)).unwrap();
    assert_eq!(made, page);
}

#[test]
fn without_the_setting_nothing_is_public() {
    let server = Server::start("public-off");
    let key = server.key("alice");
    assert_eq!(server.pages("GET", "", Some(&key), "").0, 404);
    assert_eq!(server.visit("0000000000000000/").0, 404);
}
