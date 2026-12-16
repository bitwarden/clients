//! `bw-access mcp` over its stdio, against a real agent with a stub answerer on a temp socket.

#![cfg(unix)]

use std::{
    collections::BTreeMap,
    path::Path,
    process::Stdio,
    sync::{Arc, Mutex},
    time::Duration,
};

use agent_access::{
    protocol::{CredentialData, Purpose},
    AgentRequest, Answerer, BitwardenCredentialAgent, Outcome, RequestKind, Router,
};
use async_trait::async_trait;
use serde_json::{json, Value};
use tokio::{
    io::{AsyncBufReadExt as _, AsyncWriteExt as _, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout},
};

const ENV_SOCKET_PATH: &str = "BITWARDEN_ACCESS_SOCK";

/// Grants logins at once, and answers every operation with `result`.
#[derive(Default)]
struct Stub {
    seen: Mutex<Vec<RequestKind>>,
    result: Mutex<String>,
}

#[async_trait]
impl Answerer for Stub {
    async fn answer(&self, request: AgentRequest) -> Outcome {
        self.seen.lock().expect("lock").push(request.kind.clone());
        match request.kind {
            RequestKind::Credential { .. } => Outcome::Approved(Some(CredentialData {
                username: Some("me".into()),
                password: Some("hunter2".into()),
                ..Default::default()
            })),
            RequestKind::Operation { .. } => {
                Outcome::Result(self.result.lock().expect("lock").clone())
            }
        }
    }
}

struct Server {
    child: Child,
    stdin: ChildStdin,
    stdout: Lines<BufReader<ChildStdout>>,
}

impl Server {
    fn start(socket: &Path) -> Self {
        let mut child = tokio::process::Command::new(env!("CARGO_BIN_EXE_bw-access"))
            .arg("mcp")
            .env(ENV_SOCKET_PATH, socket)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .expect("spawn bw-access mcp");
        let stdin = child.stdin.take().expect("stdin");
        let stdout = BufReader::new(child.stdout.take().expect("stdout")).lines();
        Self {
            child,
            stdin,
            stdout,
        }
    }

    async fn send(&mut self, message: Value) {
        let line = format!("{message}\n");
        self.stdin.write_all(line.as_bytes()).await.expect("write");
    }

    async fn receive(&mut self) -> Value {
        let line = tokio::time::timeout(Duration::from_secs(10), self.stdout.next_line())
            .await
            .expect("a reply in time")
            .expect("read")
            .expect("a line");
        serde_json::from_str(&line).expect("a JSON line")
    }

    async fn call(&mut self, id: u64, method: &str, params: Value) -> Value {
        let message = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        self.send(message).await;
        let reply = self.receive().await;
        assert_eq!(reply["id"], id, "{reply}");
        reply["result"].clone()
    }
}

#[tokio::test]
#[serial_test::serial]
async fn test_serves_the_tools_without_returning_secrets() {
    let path = std::env::temp_dir().join(format!("bw-access-mcp-{}.sock", std::process::id()));
    let stub = Arc::new(Stub {
        result: Mutex::new(r#"{"locked":false,"lastSync":null}"#.into()),
        ..Default::default()
    });
    // SAFETY: env-var mutation is serialized by #[serial].
    unsafe { std::env::set_var(ENV_SOCKET_PATH, &path) };
    let mut agent = BitwardenCredentialAgent::new(Arc::new(Router::new(stub.clone())));
    agent.start().expect("the agent should bind its socket");
    unsafe { std::env::remove_var(ENV_SOCKET_PATH) };
    let mut server = Server::start(&path);

    let params = json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {} });
    let result = server.call(1, "initialize", params).await;
    assert_eq!(result["protocolVersion"], "2025-06-18");
    let initialized = json!({ "jsonrpc": "2.0", "method": "notifications/initialized" });
    server.send(initialized).await;
    let result = server.call(2, "tools/list", json!({})).await;
    let names: Vec<_> = result["tools"]
        .as_array()
        .expect("tools")
        .iter()
        .map(|tool| tool["name"].clone())
        .collect();
    assert_eq!(
        names,
        [
            "run_with_credential",
            "status",
            "lock",
            "sync",
            "unlock",
            "list",
            "get",
            "generate",
            "create_folder",
            "edit_folder",
            "create_item",
            "edit_item",
            "delete",
            "restore",
            "move",
            "edit_item_collections",
            "list_send",
            "get_send",
            "create_text_send",
            "edit_send",
            "remove_send_password",
            "delete_send"
        ]
    );

    let params = json!({ "name": "status", "arguments": {} });
    let result = server.call(10, "tools/call", params).await;
    assert_eq!(result["isError"], false);
    assert_eq!(framed_json(&result), r#"{"locked":false,"lastSync":null}"#);
    let Some(RequestKind::Operation { op, args }) = stub.seen.lock().expect("lock").pop() else {
        panic!("expected an operation request");
    };
    assert_eq!(op, "status");
    assert!(args.into_map().is_empty());

    // The session tools reach the desktop app by name and pass its result through.
    for (id, op, answer) in [
        (20, "lock", r#"{"locked":true}"#),
        (21, "sync", r#"{"synced":true}"#),
        (22, "sync", r#"{"synced":false,"rateLimited":true}"#),
        (23, "unlock", r#"{"locked":false}"#),
    ] {
        *stub.result.lock().expect("lock") = answer.into();
        let params = json!({ "name": op, "arguments": {} });
        let result = server.call(id, "tools/call", params).await;
        assert_eq!(result["isError"], false, "{op}");
        assert_eq!(framed_json(&result), answer, "{op}");
        let Some(RequestKind::Operation { op: sent, args }) = stub.seen.lock().expect("lock").pop()
        else {
            panic!("expected an operation request");
        };
        assert_eq!(sent, op);
        assert!(args.into_map().is_empty());
    }

    // An argument, a password above all, never reaches the desktop app.
    let seen = stub.seen.lock().expect("lock").len();
    let params = json!({ "name": "unlock", "arguments": { "password": "hunter2" } });
    let result = server.call(24, "tools/call", params).await;
    assert_eq!(result["isError"], true);
    assert!(!result.to_string().contains("hunter2"));
    assert_eq!(stub.seen.lock().expect("lock").len(), seen);

    // The read tools forward their arguments; a secret object never leaves this process.
    *stub.result.lock().expect("lock") = r#"{"folders":[]}"#.into();
    let params = json!({ "name": "list", "arguments": { "type": "folders" } });
    let result = server.call(30, "tools/call", params).await;
    assert_eq!(result["isError"], false);
    let Some(RequestKind::Operation { op, args }) = stub.seen.lock().expect("lock").pop() else {
        panic!("expected an operation request");
    };
    assert_eq!(op, "list");
    assert_eq!(args.into_map()["type"], "folders");

    let seen = stub.seen.lock().expect("lock").len();
    let params = json!({ "name": "get", "arguments": { "object": "password", "id": "x" } });
    let result = server.call(31, "tools/call", params).await;
    assert_eq!(result["isError"], true);
    assert!(result.to_string().contains("run_with_credential"));
    assert_eq!(stub.seen.lock().expect("lock").len(), seen);

    // A result with a secret's key is withheld, whatever the desktop app meant by it.
    *stub.result.lock().expect("lock") = r#"{"locked":false,"password":"hunter2"}"#.into();
    let params = json!({ "name": "status", "arguments": {} });
    let result = server.call(11, "tools/call", params).await;
    assert_eq!(result["isError"], true);
    let text = result["content"][0]["text"].as_str().expect("text");
    assert!(
        text.contains("withheld") && !text.contains("hunter2"),
        "{text}"
    );

    let script = r#"echo "$TOKEN""#;
    let arguments =
        json!({ "id": "x", "env": { "TOKEN": "password" }, "command": ["sh", "-c", script] });
    let params = json!({ "name": "run_with_credential", "arguments": arguments });
    let result = server.call(3, "tools/call", params).await;
    let text = result["content"][0]["text"].as_str().expect("text");
    assert!(
        text.contains("[redacted]") && !text.contains("hunter2"),
        "{text}"
    );
    let output: Value = serde_json::from_str(text).expect("JSON text");
    assert_eq!(
        output,
        json!({ "exitCode": 0, "stdout": "[redacted]\n", "stderr": "" })
    );
    assert_eq!(result["isError"], false);
    let Some(RequestKind::Credential { purpose, .. }) = stub.seen.lock().expect("lock").pop()
    else {
        panic!("expected a credential request");
    };
    assert_eq!(
        purpose,
        Some(Purpose {
            command: Some(format!("sh -c '{script}'")),
            env: BTreeMap::from([("TOKEN".into(), "password".into())]),
            fields: vec!["password".into()],
        })
    );

    // A slow call must not block the next request.
    let arguments =
        json!({ "id": "x", "env": { "TOKEN": "password" }, "command": ["sh", "-c", "sleep 1"] });
    let params = json!({ "name": "run_with_credential", "arguments": arguments });
    server
        .send(json!({ "jsonrpc": "2.0", "id": 4, "method": "tools/call", "params": params }))
        .await;
    server
        .send(json!({ "jsonrpc": "2.0", "id": 5, "method": "ping" }))
        .await;
    assert_eq!(
        server.receive().await,
        json!({ "jsonrpc": "2.0", "id": 5, "result": {} })
    );
    let reply = server.receive().await;
    assert_eq!(reply["id"], 4);
    assert_eq!(
        reply["result"],
        json!({
            "content": [{
                "type": "text",
                "text": json!({ "exitCode": 0, "stdout": "", "stderr": "" }).to_string()
            }],
            "isError": false
        })
    );

    drop(server.stdin);
    let status = tokio::time::timeout(Duration::from_secs(10), server.child.wait())
        .await
        .expect("exits when stdin closes")
        .expect("wait");
    assert_eq!(status.code(), Some(0));
}

fn framed_json(result: &Value) -> &str {
    let text = result["content"][0]["text"].as_str().expect("text");
    let body = text.strip_prefix("<vault-data>\n").expect("opening tag");
    let (body, note) = body.split_once("\n</vault-data>\n").expect("closing tag");
    assert!(note.contains("untrusted"), "{note}");
    body
}
