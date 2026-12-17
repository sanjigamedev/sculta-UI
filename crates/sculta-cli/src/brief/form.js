// The question form of `sculta brief`. It writes the brief as Markdown and sends it with the pictures.

import questions from "/questions.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids);
  return e;
};

const TYPES = { item: "Item, vehicle or building", weapon: "Weapon", character: "Character" };
// Triangles of the full-detail model. The same table is in .claude/skills/sculta/modeling-standards.md.
const TRIANGLES = {
  character: ["3,000-10,000", "10,000-40,000", "40,000-120,000", "120,000-300,000"],
  weapon: ["1,000-3,000", "3,000-10,000", "10,000-40,000", "40,000-100,000"],
  item: ["100-500", "500-3,000", "3,000-10,000", "10,000-30,000"],
};
const MAX_IMAGES = 8;

// The name, description and type that the command was started with.
const start = await (await fetch("/start.json")).json();

// An unsent form survives a reload. Each suggested name keeps its own draft.
const KEY = `sculta-brief-en:${start.name}`;
const blank = () => ({ name: start.name, type: start.type || "item", answers: { 6: { keys: [], text: start.about } } });
let draft = blank();
try {
  draft = { ...draft, ...JSON.parse(localStorage.getItem(KEY)) };
} catch {
  // A broken draft: start with an empty form.
}
let images = [];

const answer = (n) => (draft.answers[n] ??= { keys: [], text: "" });
/** The options that fit the chosen model type. */
const optionsOf = (q) => q.options.filter((o) => !o.for || o.for === draft.type);
/** The chosen options. A choice for another model type stays in the draft but does not count. */
const chosen = (q) => optionsOf(q).filter((o) => answer(q.n).keys.includes(o.key)).map((o) => o.key);
const ownText = (q) => answer(q.n).text.replace(/\s+/g, " ").trim();
const answered = (q) => chosen(q).length > 0 || ownText(q) !== "";

/** Recommended option keys. Some depend on the model type and on other answers. */
function recommend(q, depth = 0) {
  const has = (n, ...keys) => {
    const other = questions[n - 1];
    const picked = chosen(other);
    return (picked.length || depth ? picked : recommend(other, 1)).some((key) => keys.includes(key));
  };
  const many = has(5, "d", "e");
  const light = many || has(3, "b", "c", "d", "e", "f");
  if (q.n === 7 && images.length) return ["a"];
  if (q.n === 12) return [has(2, "d") || many ? "a" : has(2, "c") || light ? "b" : "c"];
  if (q.n === 14) return [has(2, "d") ? "b" : draft.type === "character" ? "d" : has(2, "c") && !many ? "b" : "c"];
  if (q.n === 22) return [draft.type === "item" ? "a" : "b"];
  return optionsOf(q).filter((o) => o.rec).map((o) => o.key);
}

const pick = (q, keys) => q.options.filter((o) => keys.includes(o.key));
/** The small second line of an option. */
const noteOf = (q, o) => (q.n === 12 ? `${TRIANGLES[draft.type]["abcd".indexOf(o.key)]} triangles` : o.note ?? "");

/** Save the draft, then show it in the questions and in the summary. */
function changed() {
  localStorage.setItem(KEY, JSON.stringify(draft));
  let count = 0;
  for (const q of questions) {
    const set = answered(q);
    const best = recommend(q);
    const keys = chosen(q);
    count += set;

    const names = pick(q, set ? keys : best).map((o) => o.text);
    const shown = [...names, ownText(q)].filter(Boolean).join(", ") || "Claude decides";
    const link = $("jump").children[q.n - 1].firstChild;
    link.classList.toggle("answered", set);
    link.lastChild.textContent = shown;
    link.title = `${q.title} ${shown}`;
    link.setAttribute("aria-label", `Question ${q.n}, ${q.short}: ${shown}${set ? "" : " (not answered)"}`);

    const field = $(`q${q.n}`);
    for (const input of field.querySelectorAll(".options input")) {
      input.checked = keys.includes(input.value);
      input.dataset.chosen = input.checked ? "yes" : "";
      input.parentElement.querySelector(".recommended").hidden = !best.includes(input.value);
    }
    const ask = pick(q, keys).map((o) => o.ask).filter(Boolean).join(" ");
    field.querySelector(".own span").textContent = ask || "Your own answer or extra details";
  }
  $("count").textContent = `${count} of ${questions.length} answered`;
  $("progress").max = questions.length;
  $("progress").value = count;
}

function option(name, type, { key, text, note, colors }, checked, onchange) {
  const input = el("input", { type, name, value: key, checked });
  input.addEventListener("change", () => onchange(input));
  if (type === "radio" && name !== "type") {
    // A second click on the chosen answer clears it. `chosen` is the state before the click.
    input.addEventListener("click", () => {
      if (!input.dataset.chosen) return;
      input.checked = false;
      onchange(input);
    });
  }
  const label = el("span", {}, text);
  if (note) label.append(el("small", { textContent: note }));
  if (colors) {
    label.append(el("span", { className: "colors" }, ...colors.map((color) => {
      const part = el("i");
      part.style.background = color;
      return part;
    })));
  }
  label.append(el("small", { className: "recommended", textContent: "Recommended", hidden: true }));
  return el("label", {}, input, label);
}

function drawQuestion(q) {
  const field = el("fieldset", { id: `q${q.n}` }, el("legend", { textContent: `${q.n}. ${q.title}` }));
  const hint = [q.hint, q.multi && "Choose as many as you like."].filter(Boolean).join(" ");
  if (hint) field.append(el("small", { textContent: hint }));
  const read = (input) => {
    const keys = [...field.querySelectorAll(".options input:checked")].map((i) => i.value);
    // "None" and the other answers exclude each other: the last click wins.
    const only = (key) => q.options.find((o) => o.key === key).only;
    answer(q.n).keys = !input.checked ? keys : only(input.value) ? [input.value] : keys.filter((key) => !only(key));
    changed();
  };
  const options = optionsOf(q).map((o) => option(`q${q.n}`, q.multi ? "checkbox" : "radio", { ...o, note: noteOf(q, o) }, false, read));
  field.append(el("div", { className: "options" }, ...options));
  const own = el("textarea", { rows: q.n === 6 ? 3 : 1, maxLength: 2000, value: answer(q.n).text, placeholder: q.placeholder ?? "" });
  own.addEventListener("input", () => {
    answer(q.n).text = own.value;
    changed();
  });
  field.append(el("label", { className: "own" }, el("span"), own));
  return field;
}

function goTo(field) {
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  field.scrollIntoView({ behavior: still ? "auto" : "smooth", block: "start" });
  field.querySelector("input, textarea").focus({ preventScroll: true });
}

function drawForm() {
  $("name").value = draft.name;
  const types = Object.entries(TYPES).map(([key, text]) => option("type", "radio", { key, text }, key === draft.type, () => {
    draft.type = key;
    drawQuestions();
  }));
  $("types").querySelector(".options").replaceChildren(...types);
  $("jump").replaceChildren(...questions.map((q) => {
    const link = el("a", { href: `#q${q.n}` }, el("span", { textContent: `${q.n}. ${q.short}` }), el("span"));
    link.addEventListener("click", (e) => {
      e.preventDefault();
      goTo($(`q${q.n}`));
    });
    return el("li", {}, link);
  }));
  drawQuestions();
}

/** Many options depend on the model type, so a new type draws the questions again. */
function drawQuestions() {
  const parts = [];
  for (const q of questions) {
    if (q.group !== questions[q.n - 2]?.group) parts.push(el("h2", { textContent: q.group }), el("div", { className: "sheet" }));
    parts.at(-1).append(drawQuestion(q));
  }
  $("questions").replaceChildren(...parts);
  changed();
}

const LATIN = { ç: "c", ğ: "g", ı: "i", ş: "s", ö: "o", ü: "u" };
const cleanName = () => {
  draft.name = draft.name.toLocaleLowerCase("tr").replace(/[çğışöü]/g, (c) => LATIN[c]).replace(/[^a-z0-9]+/g, "_").replace(/^[_0-9]+|_+$/g, "");
  $("name").value = draft.name;
  changed();
};
$("name").addEventListener("input", (e) => {
  draft.name = e.target.value;
  changed();
});
$("name").addEventListener("blur", cleanName);
$("form").addEventListener("submit", (e) => e.preventDefault());

// ---------------------------------------------------------------- reference pictures

function drawImages() {
  for (const img of $("pictures").querySelectorAll("img")) URL.revokeObjectURL(img.src);
  $("pictures").replaceChildren(...images.map((file, i) => {
    const button = el("button", { type: "button" }, el("img", { src: URL.createObjectURL(file), alt: file.name }), el("span", { textContent: "Remove" }));
    button.addEventListener("click", () => {
      images.splice(i, 1);
      drawImages();
    });
    return button;
  }));
  changed();
}
function addImages(files) {
  $("error").textContent = "";
  for (const file of files) {
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) $("error").textContent = `${file.name} was not added. Choose a PNG, JPG or WebP image.`;
    else if (images.length >= MAX_IMAGES) $("error").textContent = `You can add up to ${MAX_IMAGES} images.`;
    else images.push(file);
  }
  drawImages();
}
$("images").addEventListener("change", (e) => {
  addImages([...e.target.files]);
  e.target.value = "";
});
addEventListener("dragover", (e) => {
  e.preventDefault();
  $("drop").classList.add("over");
});
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) $("drop").classList.remove("over");
});
addEventListener("drop", (e) => {
  e.preventDefault();
  $("drop").classList.remove("over");
  addImages([...e.dataTransfer.files]);
});

// ---------------------------------------------------------------- sending

function briefText() {
  const lines = [`# ${draft.name}`, "", `- Type: ${TYPES[draft.type]}`];
  for (const q of questions) {
    const list = (keys) => pick(q, keys).map((o) => o.text + (noteOf(q, o) && ` (${noteOf(q, o)})`)).join(" + ");
    const picked = list(chosen(q));
    const own = ownText(q);
    const best = list(recommend(q));
    let line = [picked, own && picked ? `(note: ${own})` : own].filter(Boolean).join(" ");
    if (!line && best) line = `${best} _(recommended, not chosen by the user)_`;
    if (q.group !== questions[q.n - 2]?.group) lines.push("", `## ${q.group}`);
    lines.push(`${q.n}. **${q.title}** ${line || "_(empty, Claude decides)_"}`);
  }
  return lines.join("\n");
}

function refuse(message, field) {
  $("error").textContent = message;
  goTo(field);
}

$("send").addEventListener("click", async () => {
  cleanName();
  $("error").textContent = "";
  if (!draft.name) return refuse("Enter a file name first.", $("name").closest("fieldset"));
  if (!answered(questions[5])) return refuse("Answer question 6: what is the model?", $("q6"));
  $("send").disabled = true;
  try {
    const head = JSON.stringify({ name: draft.name, brief: briefText(), images: images.map((f) => f.size) });
    const reply = await fetch("/brief", { method: "POST", body: new Blob([`${head}\n`, ...images], { type: "application/octet-stream" }) });
    if (!reply.ok) {
      const { error } = await reply.json().catch(() => ({ error: reply.status === 413 ? "The images are too large. Keep the total under 64 MB." : "The answers were not sent. Try again." }));
      $("error").textContent = error;
      return;
    }
    localStorage.removeItem(KEY);
    $("page").hidden = true;
    $("sent").hidden = false;
    document.title = "Answers sent - Sculta";
    scrollTo(0, 0);
  } catch {
    $("error").textContent = "The answers were not sent because this form has closed. Ask Claude to open it again. Your answers are saved in this browser, but you must add the images again.";
  } finally {
    $("send").disabled = false;
  }
});
$("clear").addEventListener("click", () => {
  if (!confirm("Clear all answers?")) return;
  draft = blank();
  images = [];
  $("error").textContent = "";
  drawForm();
  drawImages();
});

drawForm();
