//! The small local web server behind `sculta view` and `sculta brief`.
//!
//! It listens on 127.0.0.1 only, and its pages load nothing from the internet.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{Ipv4Addr, TcpListener, TcpStream};
use std::time::Duration;

const MAX_HEAD_BYTES: u64 = 16 * 1024;
const PAGE_POLICY: &str = "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'";
pub const SCRIPT: &str = "text/javascript; charset=utf-8";
pub const CSS: &str = "text/css; charset=utf-8";
pub const HTML: &str = "text/html; charset=utf-8";
pub const JSON: &str = "application/json";

/// Listen on `port`, or on `default` (any free port if that is taken) when none is given.
pub fn listen(port: Option<u16>, default: u16) -> Result<(TcpListener, u16), String> {
    let bind = |port| TcpListener::bind((Ipv4Addr::LOCALHOST, port));
    let listener = match port {
        Some(port) => bind(port).map_err(|e| format!("cannot listen on port {port}: {e}"))?,
        None => bind(default)
            .or_else(|_| bind(0))
            .map_err(|e| format!("cannot open a local port: {e}"))?,
    };
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    Ok((listener, port))
}

pub fn parse_port(value: Option<&String>) -> Result<u16, String> {
    value.and_then(|v| v.parse().ok()).ok_or_else(|| "--port requires a number from 0 to 65535".to_owned())
}

pub fn open_browser(url: &str) {
    let (program, args): (&str, &[&str]) = if cfg!(windows) {
        ("rundll32", &["url.dll,FileProtocolHandler"])
    } else if cfg!(target_os = "macos") {
        ("open", &[])
    } else {
        ("xdg-open", &[])
    };
    if let Err(e) = std::process::Command::new(program).args(args).arg(url).spawn() {
        eprintln!("NOTE: could not start a browser ({e}). Open {url} yourself.");
    }
}

pub struct Request {
    pub post: bool,
    /// The path without its query.
    pub path: String,
    pub body: Vec<u8>,
}

pub struct Response {
    pub status: &'static str,
    pub kind: &'static str,
    pub policy: &'static str,
    pub body: Vec<u8>,
}

impl Response {
    pub fn page(kind: &'static str, body: impl Into<Vec<u8>>) -> Self {
        Self { status: "200 OK", kind, policy: PAGE_POLICY, body: body.into() }
    }

    pub fn error(status: &'static str) -> Self {
        Self { status, ..Self::page("text/plain; charset=utf-8", status) }
    }
}

/// Read one request, answer it and close the connection. `max_body` is 0 for a read-only site.
pub fn answer(mut stream: TcpStream, port: u16, max_body: usize, route: impl FnOnce(&Request) -> Response) -> std::io::Result<()> {
    stream.set_read_timeout(Some(Duration::from_secs(10)))?;
    stream.set_write_timeout(Some(Duration::from_secs(60)))?;
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut head = reader.by_ref().take(MAX_HEAD_BYTES);
    let mut request = String::new();
    head.read_line(&mut request)?;
    let (mut host, mut origin, mut length) = (String::new(), String::new(), 0usize);
    loop {
        let mut line = String::new();
        if head.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            match name.to_ascii_lowercase().as_str() {
                "host" => value.trim().clone_into(&mut host),
                "origin" => value.trim().clone_into(&mut origin),
                "content-length" => length = value.trim().parse().unwrap_or(usize::MAX),
                _ => {}
            }
        }
    }
    let mut words = request.split_whitespace();
    let (method, target) = (words.next().unwrap_or(""), words.next().unwrap_or(""));
    // Another site whose name resolves to 127.0.0.1 must not reach this one through the browser.
    let local = host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}");
    let post = method == "POST" && max_body > 0;
    let response = if !local || (post && origin != format!("http://{host}")) {
        Response::error("403 Forbidden")
    } else if method != "GET" && !post {
        Response::error("405 Method Not Allowed")
    } else if post && length > max_body {
        Response::error("413 Content Too Large")
    } else {
        let mut body = vec![0; if post { length } else { 0 }];
        reader.read_exact(&mut body)?;
        route(&Request { post, path: target.split('?').next().unwrap_or("").to_owned(), body })
    };
    write!(
        stream,
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nContent-Security-Policy: {}\r\n\
         X-Content-Type-Options: nosniff\r\nCross-Origin-Resource-Policy: same-origin\r\n\
         Cache-Control: no-store\r\nConnection: close\r\n\r\n",
        response.status,
        response.kind,
        response.body.len(),
        response.policy
    )?;
    stream.write_all(&response.body)?;
    stream.flush()
}
