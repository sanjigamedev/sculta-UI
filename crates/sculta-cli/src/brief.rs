//! `sculta brief`: ask what to model on a local web page and print the answers.
//!
//! The command waits until the form is sent, saves `briefs/<name>/brief.md` with the reference
//! pictures, prints the brief and exits. `briefs/latest.md` holds the same text. An agent that runs it in the background is woken by that
//! exit and can start modeling without another message from the user.

use crate::web::{self, Request, Response};
use std::path::{Path, PathBuf};
use std::sync::mpsc;

const DEFAULT_PORT: u16 = 7879;
const MAX_BODY_BYTES: usize = 64 * 1024 * 1024;
const MAX_IMAGES: usize = 8;
const BRIEF_DIR: &str = "briefs";
/// A copy of the last sent brief, at a path that does not depend on the name chosen in the form.
const LATEST: &str = "latest.md";
const TYPES: &[&str] = &["character", "weapon", "item"];

const PAGE: &str = include_str!("brief/index.html");
const FORM_JS: &str = include_str!("brief/form.js");
const STYLE: &str = include_str!("brief/style.css");
const QUESTIONS: &str = include_str!("brief/questions.js");

#[derive(Default)]
pub struct Options {
    name: String,
    about: String,
    kind: String,
    port: Option<u16>,
    no_open: bool,
}

impl Options {
    /// Read the arguments after `brief`.
    pub fn parse(args: &[String]) -> Result<Self, String> {
        let mut options = Self::default();
        let mut args = args.iter();
        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--no-open" => options.no_open = true,
                "--port" | "-p" => options.port = Some(web::parse_port(args.next())?),
                "--about" => options.about.clone_from(args.next().ok_or("--about requires a text")?),
                "--type" => {
                    let kind = args.next().filter(|k| TYPES.contains(&k.as_str()));
                    options.kind.clone_from(kind.ok_or("--type requires character, weapon or item")?);
                }
                flag if flag.starts_with('-') => {
                    return Err(format!("unknown flag '{flag}' for `sculta brief`. Run `sculta brief --help`."));
                }
                name if options.name.is_empty() => {
                    if !valid_name(name) {
                        return Err(format!("'{name}' is not a model name (use a-z, 0-9 and _, starting with a letter)"));
                    }
                    name.clone_into(&mut options.name);
                }
                extra => return Err(format!("unexpected extra argument '{extra}' for `sculta brief`")),
            }
        }
        Ok(options)
    }
}

/// Show the form, wait for the answers and print them.
pub fn run(options: &Options) -> Result<(), String> {
    let (listener, port) = web::listen(options.port, DEFAULT_PORT)?;
    // An older brief must not pass for the one this command waits for.
    let _ = std::fs::remove_file(Path::new(BRIEF_DIR).join(LATEST));
    let url = format!("http://127.0.0.1:{port}/");
    if !crate::write_stdout_line(&format!("WAITING for the answers at {url}")) {
        return Ok(());
    }
    if !options.no_open {
        web::open_browser(&url);
    }
    let start = serde_json::json!({ "name": options.name, "about": options.about, "type": options.kind }).to_string();
    let (done, saved) = mpsc::channel();
    // These threads end with the process, which exits as soon as one brief is saved.
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (done, start) = (done.clone(), start.clone());
            let _ = std::thread::Builder::new().spawn(move || {
                let mut result = None;
                let sent = web::answer(stream, port, MAX_BODY_BYTES, |request| {
                    route(request, Path::new(BRIEF_DIR), &start, &mut result)
                });
                if let Some(text) = result {
                    // The brief is on disk, so it counts even if the browser went away.
                    let _ = (sent, done.send(text));
                }
            });
        }
    });
    let text = saved.recv().map_err(|_| "the form server stopped".to_owned())?;
    crate::write_stdout_line(&text);
    Ok(())
}

fn route(request: &Request, root: &Path, start: &str, saved: &mut Option<String>) -> Response {
    match (request.post, request.path.as_str()) {
        (false, "/") => Response::page(web::HTML, PAGE),
        (false, "/form.js") => Response::page(web::SCRIPT, FORM_JS),
        (false, "/style.css") => Response::page(web::CSS, STYLE),
        (false, "/questions.js") => Response::page(web::SCRIPT, QUESTIONS),
        (false, "/start.json") => Response::page(web::JSON, start),
        (true, "/brief") => match save(&request.body, root) {
            Ok(text) => {
                *saved = Some(text);
                Response::page(web::JSON, "{}")
            }
            Err((status, message)) => {
                let body = serde_json::json!({ "error": message }).to_string();
                Response { status, ..Response::page(web::JSON, body) }
            }
        },
        _ => Response::error("404 Not Found"),
    }
}

fn valid_name(name: &str) -> bool {
    // Windows opens a device, not a file, for these names.
    let device = matches!(name, "con" | "prn" | "aux" | "nul")
        || (name.len() == 4 && (name.starts_with("com") || name.starts_with("lpt")) && name.ends_with(|c: char| c.is_ascii_digit()));
    !device
        && name.len() <= 60
        && name.starts_with(|c: char| c.is_ascii_lowercase())
        && name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

type Refused = (&'static str, String);

/// Save one sent form: a JSON line `{name, brief, images: [byte length]}`, then the pictures.
/// Returns the text for the terminal.
fn save(body: &[u8], root: &Path) -> Result<String, Refused> {
    const BAD: &str = "400 Bad Request";
    let broken = || (BAD, "The form could not be read. Reload the page and send it again.".to_owned());
    let split = body.iter().position(|b| *b == b'\n').ok_or_else(broken)?;
    let (head, mut pictures) = (&body[..split], &body[split + 1..]);
    let head: serde_json::Value = serde_json::from_slice(head).map_err(|_| broken())?;
    let name = head["name"].as_str().ok_or_else(broken)?;
    let brief = head["brief"].as_str().ok_or_else(broken)?;
    if !valid_name(name) {
        return Err((BAD, "The file name must start with a lowercase letter and use only a-z, 0-9 and _.".to_owned()));
    }
    let lengths = head["images"].as_array().ok_or_else(broken)?;
    if lengths.len() > MAX_IMAGES {
        return Err((BAD, format!("You can add up to {MAX_IMAGES} images.")));
    }
    let mut files: Vec<(PathBuf, &[u8])> = Vec::new();
    for (i, length) in lengths.iter().enumerate() {
        let length = length.as_u64().and_then(|n| usize::try_from(n).ok()).filter(|n| *n <= pictures.len()).ok_or_else(broken)?;
        let (picture, rest) = pictures.split_at(length);
        pictures = rest;
        let ext = picture_type(picture).ok_or_else(|| (BAD, "Images must be PNG, JPG or WebP.".to_owned()))?;
        files.push((Path::new("references").join(format!("reference_{}.{ext}", i + 1)), picture));
    }

    let failed = |e: std::io::Error| ("500 Internal Server Error", format!("The answers could not be saved: {e}"));
    let folder = root.join(name);
    std::fs::create_dir_all(root).map_err(failed)?;
    std::fs::create_dir(&folder).map_err(|e| {
        if e.kind() == std::io::ErrorKind::AlreadyExists {
            ("409 Conflict", format!("A brief named “{name}” already exists. Use another file name."))
        } else {
            failed(e)
        }
    })?;
    let shown = |path: &Path| folder.join(path).to_string_lossy().replace('\\', "/");
    let mut text = brief.trim_end().to_owned();
    if !files.is_empty() {
        std::fs::create_dir(folder.join("references")).map_err(failed)?;
        text.push_str("\n\n## Reference images\n");
        for (path, bytes) in &files {
            std::fs::write(folder.join(path), bytes).map_err(failed)?;
            text.push_str(&format!("- {}\n", shown(path)));
        }
    }
    let text = format!("{}\n", text.trim_end());
    std::fs::write(folder.join("brief.md"), &text).map_err(failed)?;
    let report = format!("OK brief saved to '{}'\n\n{text}", shown(Path::new("brief.md")));
    std::fs::write(root.join(LATEST), &report).map_err(failed)?;
    Ok(report)
}

fn picture_type(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(b"\xff\xd8\xff") {
        Some("jpg")
    } else if bytes.starts_with(b"RIFF") && bytes.get(8..12) == Some(b"WEBP") {
        Some("webp")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn saves_one_brief_with_pictures_and_refuses_bad_forms() {
        let root = std::env::temp_dir().join(format!("sculta_brief_{}", std::process::id()));
        let png = b"\x89PNG\r\n\x1a\nrest";
        let form = |name: &str, images: &[&[u8]]| {
            let lengths: Vec<usize> = images.iter().map(|i| i.len()).collect();
            let mut body = serde_json::json!({ "name": name, "brief": "# radio\n", "images": lengths }).to_string().into_bytes();
            body.push(b'\n');
            body.extend(images.concat());
            body
        };
        for (body, reason) in [
            (form("../escape", &[]), "file name"),
            (form("nul", &[]), "file name"),
            (form("radio", &[b"<svg>"]), "PNG"),
            (b"{}".to_vec(), "could not be read"),
            (b"{\"name\":\"radio\",\"brief\":\"x\",\"images\":[99]}\nshort".to_vec(), "could not be read"),
        ] {
            let error = save(&body, &root).expect_err("a bad form");
            assert!(error.1.contains(reason), "{error:?}");
            assert!(!root.join("radio").exists(), "{error:?}");
        }

        let text = save(&form("radio", &[png]), &root).expect("a good form");
        assert!(text.contains("# radio") && text.contains("radio/references/reference_1.png"), "{text}");
        let saved = std::fs::read_to_string(root.join("radio/brief.md")).expect("read the brief");
        assert!(text.ends_with(&saved), "the terminal shows what was saved: {text}");
        assert_eq!(std::fs::read_to_string(root.join(LATEST)).expect("read the copy"), text);
        assert_eq!(std::fs::read(root.join("radio/references/reference_1.png")).expect("read the picture"), png);
        assert_eq!(save(&form("radio", &[]), &root).expect_err("the name is taken").0, "409 Conflict");
        std::fs::remove_dir_all(&root).expect("clean up");
    }

    #[test]
    fn the_form_has_25_numbered_questions() {
        let (_, list) = QUESTIONS.split_once("export default ").expect("the exported list");
        let questions: serde_json::Value = serde_json::from_str(list).expect("valid questions");
        let numbers: Vec<u64> = questions.as_array().expect("a list").iter().filter_map(|q| q["n"].as_u64()).collect();
        assert_eq!(numbers, (1..=25).collect::<Vec<_>>());
    }
}
