//! The program as it is run: its own process, on a free port, with a new file.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::path::PathBuf;
use std::process::{Child, Command, Output, Stdio};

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
        let mut answer = String::new();
        stream.read_to_string(&mut answer).unwrap();
        let (head, body) = answer.split_once("\r\n\r\n").unwrap();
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
        "access-control-allow-methods: get, post, put",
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
