//! `sculta view`: a local web page that shows the exported files of one folder.
//!
//! The server only lists and sends files. The browser parses them in a worker thread and draws
//! them with WebGL2 on the GPU. It listens on 127.0.0.1 only and the page loads nothing from the
//! internet.

use sculta_core::fs_roots::{output_path, OUTPUT_DIR};
use crate::web::{self, Response};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

const DEFAULT_PORT: u16 = 7878;
const EXTENSIONS: &[&str] = &["glb", "fbx", "obj", "stl", "3mf", "png", "svg", "step", "stp", "blend"];

const PAGE: &str = include_str!("viewer/index.html");
const VIEWER_JS: &str = include_str!("viewer/viewer.js");
const LOADER_JS: &str = include_str!("viewer/loader.js");
/// An exported file opened on its own must not run as part of this site.
const FILE_POLICY: &str = "default-src 'none'; style-src 'unsafe-inline'; sandbox";

/// What to serve: the folder, the file to open first, the port and whether to start a browser.
pub struct Options {
    folder: PathBuf,
    file: Option<String>,
    port: Option<u16>,
    open: bool,
}

impl Options {
    /// Read the arguments after `view`.
    pub fn parse(args: &[String]) -> Result<Self, String> {
        let mut target: Option<&str> = None;
        let mut port = None;
        let mut open = true;
        let mut args = args.iter();
        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--no-open" => open = false,
                "--port" | "-p" => {
                    port = Some(web::parse_port(args.next())?);
                }
                flag if flag.starts_with('-') => {
                    return Err(format!("unknown flag '{flag}' for `sculta view`. Run `sculta view --help`."));
                }
                path if target.is_none() => target = Some(path),
                extra => return Err(format!("unexpected extra argument '{extra}' for `sculta view`")),
            }
        }
        let mut path = PathBuf::from(target.unwrap_or(OUTPUT_DIR));
        // `sculta view part.glb` also finds the file where `--out part.glb` put it.
        let exported = PathBuf::from(output_path(&path.to_string_lossy()));
        if !path.exists() && exported.is_file() {
            path = exported;
        }
        if path.is_file() {
            let file = path.file_name().and_then(|n| n.to_str()).ok_or("the file name is not valid UTF-8")?.to_owned();
            let folder = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."));
            return Ok(Self { folder: folder.to_path_buf(), file: Some(file), port, open });
        }
        // The default folder may not exist before the first export.
        if target.is_some() && !path.is_dir() {
            return Err(format!("'{}' is not a file or folder", path.display()));
        }
        Ok(Self { folder: path, file: None, port, open })
    }
}

/// Serve until the process is stopped.
pub fn run(options: &Options) -> Result<(), String> {
    let (listener, port) = web::listen(options.port, DEFAULT_PORT)?;
    let mut url = format!("http://127.0.0.1:{port}/");
    if let Some(file) = &options.file {
        url.push('#');
        url.push_str(&percent_encode(file));
    }
    let folder = options.folder.display();
    if !crate::write_stdout_line(&format!("OK viewing '{folder}' at {url} (Ctrl+C to stop)")) {
        return Ok(());
    }
    if options.open {
        web::open_browser(&url);
    }
    std::thread::scope(|s| {
        for stream in listener.incoming().flatten() {
            // A connection that drops half way only concerns that connection.
            let _ = std::thread::Builder::new().spawn_scoped(s, move || {
                web::answer(stream, port, 0, |request| route(&request.path, &options.folder))
            });
        }
    });
    Ok(())
}

fn route(path: &str, folder: &Path) -> Response {
    match path {
        "/" => Response::page(web::HTML, PAGE),
        "/viewer.js" => Response::page(web::SCRIPT, VIEWER_JS),
        "/loader.js" => Response::page(web::SCRIPT, LOADER_JS),
        "/files.json" => {
            let shown = std::path::absolute(folder).unwrap_or_else(|_| folder.to_path_buf());
            let files: Vec<_> = list(folder)
                .into_iter()
                .map(|f| serde_json::json!({ "name": f.name, "size": f.size, "modified": f.modified }))
                .collect();
            let body = serde_json::json!({ "folder": shown.display().to_string(), "files": files });
            Response::page(web::JSON, body.to_string())
        }
        _ => {
            // Only a name from the listing is ever opened, so a request cannot leave the folder.
            let name = path
                .strip_prefix("/files/")
                .and_then(percent_decode)
                .filter(|name| list(folder).iter().any(|f| f.name == *name));
            let Some(name) = name else {
                return Response::error("404 Not Found");
            };
            match std::fs::read(folder.join(&name)) {
                Ok(body) => Response { policy: FILE_POLICY, ..Response::page(content_type(&name), body) },
                Err(_) => Response::error("500 Internal Server Error"),
            }
        }
    }
}

struct Listed {
    name: String,
    size: u64,
    /// Milliseconds since 1970, to notice a file that was exported again.
    modified: u64,
}

/// Files of `folder` that Sculta writes, newest first. A missing folder has none yet.
fn list(folder: &Path) -> Vec<Listed> {
    let mut files: Vec<Listed> = std::fs::read_dir(folder)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok()?;
            let ext = Path::new(&name).extension()?.to_str()?.to_ascii_lowercase();
            let meta = std::fs::metadata(entry.path()).ok()?;
            if !meta.is_file() || !EXTENSIONS.contains(&ext.as_str()) {
                return None;
            }
            let modified = meta.modified().ok().and_then(|t| t.duration_since(UNIX_EPOCH).ok());
            Some(Listed {
                name,
                size: meta.len(),
                modified: modified.map_or(0, |d| d.as_millis() as u64),
            })
        })
        .collect();
    files.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.name.cmp(&b.name)));
    files
}

fn content_type(name: &str) -> &'static str {
    let ext = Path::new(name).extension().and_then(|e| e.to_str()).map(str::to_ascii_lowercase);
    match ext.as_deref() {
        Some("glb") => "model/gltf-binary",
        Some("png") => "image/png",
        Some("svg") => "image/svg+xml",
        _ => "application/octet-stream",
    }
}

fn percent_encode(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    for b in text.bytes() {
        if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) {
            out.push(char::from(b));
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn percent_decode(text: &str) -> Option<String> {
    let mut out = Vec::with_capacity(text.len());
    let mut bytes = text.bytes();
    while let Some(b) = bytes.next() {
        if b == b'%' {
            let hex = [bytes.next()?, bytes.next()?];
            out.push(u8::from_str_radix(std::str::from_utf8(&hex).ok()?, 16).ok()?);
        } else {
            out.push(b);
        }
    }
    String::from_utf8(out).ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::{Ipv4Addr, TcpListener, TcpStream};

    fn request(folder: &Path, head: &str) -> String {
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).expect("bind");
        let port = listener.local_addr().expect("address").port();
        let mut client = TcpStream::connect((Ipv4Addr::LOCALHOST, port)).expect("connect");
        client.write_all(head.replace("PORT", &port.to_string()).as_bytes()).expect("send");
        web::answer(listener.accept().expect("accept").0, port, 0, |r| route(&r.path, folder)).expect("answer");
        let mut reply = String::new();
        client.read_to_string(&mut reply).expect("reply");
        reply
    }

    #[test]
    fn serves_only_listed_files_to_local_pages() {
        let base = std::env::temp_dir().join(format!("sculta_view_{}", std::process::id()));
        let folder = base.join("output");
        std::fs::create_dir_all(&folder).expect("create folder");
        for (path, text) in [("output/gövde 1.obj", "v 0 0 0"), ("output/notes.txt", "private"), ("secret.obj", "secret")] {
            std::fs::write(base.join(path), text).expect("write fixture");
        }
        let get = |path: &str| request(&folder, &format!("GET {path} HTTP/1.1\r\nHost: 127.0.0.1:PORT\r\n\r\n"));

        assert!(get("/").contains("viewer.js"));
        let listing = get("/files.json");
        assert!(listing.contains("gövde 1.obj") && !listing.contains("notes.txt"), "{listing}");
        let file = get(&format!("/files/{}?v=1", percent_encode("gövde 1.obj")));
        assert!(file.starts_with("HTTP/1.1 200") && file.ends_with("v 0 0 0"), "{file}");
        for refused in ["/files/notes.txt", "/files/../secret.obj", "/files/..%2Fsecret.obj", "/files/..%5Csecret.obj", "/files/%zz", "/x"] {
            assert!(get(refused).starts_with("HTTP/1.1 404"), "{refused}");
        }
        let foreign = request(&folder, "GET /files.json HTTP/1.1\r\nHost: evil.example:PORT\r\n\r\n");
        assert!(foreign.starts_with("HTTP/1.1 403"), "{foreign}");
        let post = request(&folder, "POST / HTTP/1.1\r\nHost: localhost:PORT\r\n\r\n");
        assert!(post.starts_with("HTTP/1.1 405"), "{post}");
        std::fs::remove_dir_all(&base).expect("clean up");
    }
}
