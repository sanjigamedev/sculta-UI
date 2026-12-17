// Draws models with WebGL2. Frames are drawn only when something changes, so an idle page uses no GPU time.
"use strict";

const $ = (id) => document.getElementById(id);
const t = {
  files: "Files", parts: "Parts", grid: "Grid", wire: "Wireframe", fit: "Fit view", download: "Download",
  empty: "No files here yet. Export a model and it will appear on its own, or drop a file on this page.",
  pick: "Pick a file to view it.", loading: "Loading…",
  noPreview: "This format cannot be previewed. Export the same model as .glb or .fbx to view it.",
  failed: "Could not open the file: ", noGl: "This browser has no WebGL2, so 3D models cannot be shown.",
  gone: "The viewer has stopped. Start it again with: sculta view", triangles: "triangles", partCount: "parts", units: "units",
};
const locale = "en-US";
for (const el of document.querySelectorAll("[data-t]")) el.textContent = t[el.dataset.t];

const MODELS = new Set(["glb", "fbx", "obj", "stl", "3mf"]);
const PICTURES = new Set(["png", "svg"]);
const extension = (name) => name.split(".").pop().toLowerCase();
const say = (text) => {
  $("message").firstElementChild.textContent = text;
  $("message").hidden = !text;
};

// ---------------------------------------------------------------- GPU

const canvas = $("view");
const gl = canvas.getContext("webgl2", { antialias: true, powerPreference: "high-performance" });

const VERTEX = `#version 300 es
layout(location=0) in vec3 position; layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv; layout(location=3) in vec4 color;
uniform mat4 world, camera;
out vec3 vPosition, vNormal; out vec2 vUv; out vec4 vColor;
void main() {
  vec4 p = world * vec4(position, 1.0);
  vPosition = p.xyz; vUv = uv; vColor = color;
  // The cofactor matrix keeps normals right under non-uniform scale.
  mat3 m = mat3(world);
  vNormal = mat3(cross(m[1], m[2]), cross(m[2], m[0]), cross(m[0], m[1])) * normal;
  gl_Position = camera * p;
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in vec3 vPosition, vNormal; in vec2 vUv; in vec4 vColor;
uniform vec4 base; uniform vec3 emissive, eye, keyLight; uniform float metallic, roughness;
uniform bool textured, unlit; uniform sampler2D image;
out vec4 outColor;
// A plain studio: dark floor, bright ceiling and one soft lamp. \`blur\` follows the roughness.
vec3 room(vec3 d, float blur) {
  vec3 ground = vec3(0.20, 0.19, 0.18), sky = vec3(0.86, 0.90, 0.95);
  float edge = mix(0.12, 0.9, blur);
  vec3 c = mix(ground, sky, smoothstep(-edge, edge, d.y));
  return c + vec3(1.2, 1.15, 1.05) * smoothstep(mix(0.93, 0.2, blur), 1.0, dot(d, keyLight)) * (1.0 - 0.7 * blur);
}
vec3 encode(vec3 c) {
  return mix(12.92 * c, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  if (unlit) { outColor = vec4(base.rgb * base.a, base.a); return; }
  vec4 albedo = base * vColor;
  if (textured) { vec4 s = texture(image, vUv); albedo *= vec4(pow(s.rgb, vec3(2.2)), s.a); }
  vec3 v = normalize(eye - vPosition), n = normalize(vNormal);
  if (dot(n, v) < 0.0) n = -n;
  float r = clamp(roughness, 0.06, 1.0), nv = max(dot(n, v), 0.001), nl = max(dot(n, keyLight), 0.0);
  vec3 f0 = mix(vec3(0.04), albedo.rgb, metallic), h = normalize(v + keyLight);
  float a = r * r, nh = max(dot(n, h), 0.0), k = nh * nh * (a * a - 1.0) + 1.0;
  vec3 fresnel = f0 + (max(vec3(1.0 - r), f0) - f0) * pow(1.0 - nv, 5.0);
  vec3 diffuse = albedo.rgb * (1.0 - metallic) * (0.62 * room(n, 1.0) + 0.75 * nl);
  vec3 shine = fresnel * room(reflect(-v, n), r) + f0 * nl * min(a * a / (3.1416 * k * k) * 0.25, 4.0);
  vec3 lit = diffuse + shine + emissive;
  lit /= 1.0 + max(max(lit.r, max(lit.g, lit.b)) - 0.8, 0.0);
  outColor = vec4(encode(lit) * albedo.a, albedo.a);
}`;

let uniforms;
let white;
if (gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  const names = ["world", "camera", "base", "emissive", "eye", "keyLight", "metallic", "roughness", "textured", "unlit", "image"];
  uniforms = Object.fromEntries(names.map((name) => [name, gl.getUniformLocation(program, name)]));
  white = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, white);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  // A driver reset drops every GPU object. Loading the page again is the simplest full recovery.
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    setTimeout(() => location.reload(), 500);
  });
}

/** Upload a vertex array. `attributes` lists [data, width] for locations 0 to 3. */
function upload(attributes, indices) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [];
  const store = (target, data) => {
    const buffer = gl.createBuffer();
    buffers.push(buffer);
    gl.bindBuffer(target, buffer);
    gl.bufferData(target, data, gl.STATIC_DRAW);
  };
  attributes.forEach(([data, width], location) => {
    if (!data) return;
    store(gl.ARRAY_BUFFER, data);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, width, gl.FLOAT, false, 0, 0);
  });
  if (indices) store(gl.ELEMENT_ARRAY_BUFFER, indices);
  gl.bindVertexArray(null);
  return { vao, buffers, count: indices ? indices.length : attributes[0][0].length / 3 };
}

function release(mesh) {
  if (!mesh) return;
  gl.deleteVertexArray(mesh.vao);
  for (const b of mesh.buffers) gl.deleteBuffer(b);
}

/** Triangle edges as lines, built the first time the wireframe is shown. */
function wireOf(prim) {
  if (!prim.wire) {
    const at = (i) => (prim.indices ? prim.indices[i] : i);
    const lines = new Uint32Array(prim.mesh.count * 2);
    for (let i = 0, o = 0; i + 2 < prim.mesh.count; i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
      for (const v of [a, b, b, c, c, a]) lines[o++] = v;
    }
    prim.wire = upload([[prim.positions, 3]], lines);
  }
  return prim.wire;
}

// ---------------------------------------------------------------- scene and camera

let model = null;
let grid = null;
const camera = { yaw: 0.7, pitch: 0.45, distance: 5, target: [0, 0, 0] };
const FOV = 0.7;
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((v) => v / l);
};

function axes() {
  const back = [Math.cos(camera.pitch) * Math.sin(camera.yaw), Math.sin(camera.pitch), Math.cos(camera.pitch) * Math.cos(camera.yaw)];
  const right = [Math.cos(camera.yaw), 0, -Math.sin(camera.yaw)];
  return { back, right, up: cross(back, right), eye: camera.target.map((v, i) => v + back[i] * camera.distance) };
}

function viewProjection({ back, right, up, eye }, near, far) {
  const f = 1 / Math.tan(FOV / 2);
  const sx = (f * canvas.height) / canvas.width;
  const [a, b] = [(far + near) / (near - far), (2 * far * near) / (near - far)];
  const [x, y, z] = [-dot(right, eye), -dot(up, eye), -dot(back, eye)];
  return new Float32Array([
    sx * right[0], f * up[0], a * back[0], -back[0],
    sx * right[1], f * up[1], a * back[1], -back[1],
    sx * right[2], f * up[2], a * back[2], -back[2],
    sx * x, f * y, a * z + b, -z,
  ]);
}

function bounds(parts) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { matrix: m, prims } of parts) {
    for (const i of prims) {
      const p = model.prims[i].positions;
      for (let v = 0; v < p.length; v += 3) {
        for (let k = 0; k < 3; k++) {
          const c = m[k] * p[v] + m[4 + k] * p[v + 1] + m[8 + k] * p[v + 2] + m[12 + k];
          if (c < min[k]) min[k] = c;
          if (c > max[k]) max[k] = c;
        }
      }
    }
  }
  return { min, max, center: min.map((v, k) => (v + max[k]) / 2), radius: Math.hypot(...sub(max, min)) / 2 || 1 };
}

function fit() {
  if (!model) return;
  camera.target = [...model.box.center];
  const narrow = Math.min(1, canvas.clientWidth / canvas.clientHeight || 1);
  camera.distance = (model.box.radius * 1.1) / Math.sin(FOV / 2) / narrow;
  draw();
}

function buildGrid() {
  release(grid);
  const { min, center, radius } = model.box;
  const step = 10 ** Math.ceil(Math.log10(radius / 8));
  const half = Math.ceil((radius * 1.6) / step);
  const [cx, cz] = [Math.round(center[0] / step) * step, Math.round(center[2] / step) * step];
  const lines = [];
  for (let i = -half; i <= half; i++) {
    lines.push(cx + i * step, min[1], cz - half * step, cx + i * step, min[1], cz + half * step);
    lines.push(cx - half * step, min[1], cz + i * step, cx + half * step, min[1], cz + i * step);
  }
  grid = upload([[new Float32Array(lines), 3]]);
}

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
let queued = false;
function draw() {
  if (queued || !gl) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false;
    render();
  });
}

function paint({ prim, part }) {
  const m = prim.material;
  gl.uniformMatrix4fv(uniforms.world, false, part.matrix);
  gl.uniform4fv(uniforms.base, m.color);
  gl.uniform3fv(uniforms.emissive, m.emissive);
  gl.uniform1f(uniforms.metallic, m.metallic);
  gl.uniform1f(uniforms.roughness, m.roughness);
  gl.uniform1i(uniforms.textured, prim.texture ? 1 : 0);
  gl.bindTexture(gl.TEXTURE_2D, prim.texture ?? white);
  gl.vertexAttrib4f(3, 1, 1, 1, 1);
  gl.bindVertexArray(prim.mesh.vao);
  if (prim.indices) gl.drawElements(gl.TRIANGLES, prim.mesh.count, gl.UNSIGNED_INT, 0);
  else gl.drawArrays(gl.TRIANGLES, 0, prim.mesh.count);
}

function render() {
  const ratio = window.devicePixelRatio || 1;
  const [w, h] = [canvas.clientWidth, canvas.clientHeight].map((v) => Math.max(1, Math.round(v * ratio)));
  if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  if (!model || canvas.hidden) return;

  const frame = axes();
  const { center, radius } = model.box;
  const reach = Math.hypot(...sub(frame.eye, center)) + radius * 4;
  const near = Math.max(reach / 5000, camera.distance / 200);
  gl.uniformMatrix4fv(uniforms.camera, false, viewProjection(frame, near, reach));
  gl.uniform3fv(uniforms.eye, frame.eye);
  // The lamp hangs over the viewer's left shoulder.
  gl.uniform3fv(uniforms.keyLight, unit([0, 0.75, 0].map((v, i) => v + frame.back[i] * 0.55 - frame.right[i] * 0.45)));
  gl.uniform1i(uniforms.image, 0);
  gl.enable(gl.DEPTH_TEST);
  // Colours are written premultiplied, as the page expects from a canvas.
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  const solid = [];
  const clear = [];
  for (const part of model.parts) {
    if (part.hidden) continue;
    for (const i of part.prims) {
      const prim = model.prims[i];
      (prim.seeThrough ? clear : solid).push({ prim, part, depth: dot(sub(part.center, frame.eye), frame.back) });
    }
  }
  // Far to near: depth along `back` grows towards the eye.
  clear.sort((a, b) => a.depth - b.depth);

  gl.uniform1i(uniforms.unlit, 0);
  gl.enable(gl.POLYGON_OFFSET_FILL);
  gl.polygonOffset(1, 1);
  solid.forEach(paint);
  gl.disable(gl.POLYGON_OFFSET_FILL);

  gl.enable(gl.BLEND);
  gl.uniform1i(uniforms.unlit, 1);
  const ink = matchMedia("(prefers-color-scheme: dark)").matches ? [0.9, 0.92, 0.9] : [0.1, 0.13, 0.12];
  if ($("grid").checked) {
    gl.uniformMatrix4fv(uniforms.world, false, IDENTITY);
    gl.uniform4f(uniforms.base, ...ink, 0.16);
    gl.bindVertexArray(grid.vao);
    gl.drawArrays(gl.LINES, 0, grid.count);
  }
  if ($("wire").checked) {
    gl.uniform4f(uniforms.base, ...ink, 0.55);
    for (const { prim, part } of [...solid, ...clear]) {
      const wire = wireOf(prim);
      gl.uniformMatrix4fv(uniforms.world, false, part.matrix);
      gl.bindVertexArray(wire.vao);
      gl.drawElements(gl.LINES, wire.count, gl.UNSIGNED_INT, 0);
    }
  }
  gl.uniform1i(uniforms.unlit, 0);
  gl.depthMask(false);
  // Back faces first, so both walls of a glass part show.
  gl.enable(gl.CULL_FACE);
  for (const item of clear) {
    const [far, close] = item.part.mirrored ? [gl.BACK, gl.FRONT] : [gl.FRONT, gl.BACK];
    for (const side of [far, close]) {
      gl.cullFace(side);
      paint(item);
    }
  }
  gl.disable(gl.CULL_FACE);
  gl.depthMask(true);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
}

function show(next, keepView) {
  for (const prim of model?.prims ?? []) {
    release(prim.mesh);
    release(prim.wire);
    if (prim.texture) gl.deleteTexture(prim.texture);
  }
  model = next;
  for (const prim of model.prims) {
    prim.mesh = upload([[prim.positions, 3], [prim.normals, 3], [prim.uvs, 2], [prim.colors, 4]], prim.indices);
    prim.seeThrough = prim.material.color[3] < 0.995 || Boolean(prim.colors?.some((v, i) => i % 4 === 3 && v < 0.995));
    if (prim.material.image && prim.uvs) {
      prim.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, prim.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, prim.material.image);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  }
  model.box = bounds(model.parts);
  for (const part of model.parts) {
    part.center = bounds([part]).center;
    const m = part.matrix;
    part.mirrored = dot([m[0], m[1], m[2]], cross([m[4], m[5], m[6]], [m[8], m[9], m[10]])) < 0;
  }
  buildGrid();

  const triangles = model.parts.reduce((n, p) => n + p.prims.reduce((s, i) => s + model.prims[i].mesh.count / 3, 0), 0);
  const size = sub(model.box.max, model.box.min);
  let [scale, symbol] = [1, t.units];
  if (model.unit !== null) [scale, symbol] = Math.max(...size) * model.unit < 1 ? [model.unit * 1000, "mm"] : [model.unit, "m"];
  const number = (v) => v.toLocaleString(locale, { maximumFractionDigits: 3 });
  // Sculta's own x, y, z order: its z is up, the page's y is.
  const sizes = [size[0], size[2], size[1]].map((v) => number(v * scale)).join(" × ");
  $("facts").textContent = `${sizes} ${symbol}, ${number(triangles)} ${t.triangles}${model.parts.length > 1 ? `, ${model.parts.length} ${t.partCount}` : ""}`;

  const listedParts = model.parts.length < 2 ? [] : model.parts;
  $("parts-title").hidden = !listedParts.length;
  $("parts").replaceChildren(...listedParts.map((part) => {
    const [item, label, box, name] = ["li", "label", "input", "span"].map((tag) => document.createElement(tag));
    box.type = "checkbox";
    box.checked = true;
    box.addEventListener("change", () => {
      part.hidden = !box.checked;
      draw();
    });
    name.textContent = name.title = part.name;
    label.append(box, name);
    item.append(label);
    return item;
  }));
  if (keepView) draw();
  else fit();
}

// ---------------------------------------------------------------- files

const worker = new Worker("/loader.js");
let request = 0;
let keepView = false;
let current = null;

function open(name, { file = null, stamp = 0, again = false } = {}) {
  const ext = extension(name);
  const url = file ? null : `/files/${encodeURIComponent(name)}?v=${stamp}`;
  current = { name, stamp, local: Boolean(file) };
  request++;
  document.title = `${name} - Sculta`;
  if (!file) history.replaceState(null, "", `#${encodeURIComponent(name)}`);
  const picture = PICTURES.has(ext);
  const drawn = MODELS.has(ext);
  $("picture").hidden = !picture;
  canvas.hidden = !drawn;
  for (const el of document.querySelectorAll(".model")) el.hidden = !drawn;
  $("download").hidden = !url;
  if (url) Object.assign($("download"), { href: url, download: name });
  if (!again) {
    $("facts").textContent = "";
    $("parts").replaceChildren();
    $("parts-title").hidden = true;
  }
  markCurrent();
  if (picture) {
    if ($("picture").src.startsWith("blob:")) URL.revokeObjectURL($("picture").src);
    $("picture").alt = name;
    $("picture").src = url ?? URL.createObjectURL(file);
    say("");
  } else if (!drawn) say(t.noPreview);
  else if (!gl) say(t.noGl);
  else {
    if (!again) {
      canvas.hidden = true;
      say(t.loading);
    }
    keepView = again;
    worker.postMessage({ id: request, url, file, format: ext });
  }
}

worker.onmessage = ({ data }) => {
  if (data.id !== request) return;
  canvas.hidden = Boolean(data.error);
  say(data.error ? t.failed + data.error : "");
  if (!data.error) show(data.model, keepView && model !== null);
};
$("picture").addEventListener("error", () => say(t.failed + current.name));

const byteSize = (n) => (n < 1e6 ? `${Math.max(1, Math.round(n / 1e3))} KB` : `${(n / 1e6).toLocaleString(locale, { maximumFractionDigits: 1 })} MB`);

function markCurrent() {
  for (const b of $("files").querySelectorAll("button")) b.setAttribute("aria-current", String(!current?.local && b.dataset.name === current?.name));
}

let listed = "";
async function refresh() {
  let list;
  try {
    list = await (await fetch("/files.json", { cache: "no-store" })).json();
  } catch {
    $("folder").textContent = t.gone;
    return;
  }
  $("folder").textContent = list.folder;
  const text = JSON.stringify(list.files);
  if (text === listed) return;
  listed = text;
  $("empty").hidden = list.files.length > 0;
  $("files").replaceChildren(...list.files.map((f) => {
    const [item, button, name, size] = ["li", "button", "span", "span"].map((tag) => document.createElement(tag));
    button.type = "button";
    button.dataset.name = name.title = name.textContent = f.name;
    size.textContent = byteSize(f.size);
    button.append(name, size);
    button.addEventListener("click", () => open(f.name, { stamp: f.modified }));
    item.append(button);
    return item;
  }));
  markCurrent();
  if (!current) {
    let wanted = "";
    try {
      wanted = decodeURIComponent(location.hash.slice(1));
    } catch {
      // Not a file name.
    }
    // The list is newest first. Prefer a 3D model over its pictures.
    const file = list.files.find((f) => f.name === wanted) ?? list.files.find((f) => MODELS.has(extension(f.name))) ?? list.files[0];
    if (file) open(file.name, { stamp: file.modified });
    else say(t.pick);
    return;
  }
  const same = list.files.find((f) => !current.local && f.name === current.name);
  if (same && same.modified !== current.stamp) open(same.name, { stamp: same.modified, again: true });
}

// ---------------------------------------------------------------- input

function zoom(factor) {
  if (!model) return;
  camera.distance = Math.min(model.box.radius * 40, Math.max(model.box.radius / 200, camera.distance * factor));
  draw();
}
function pan(dx, dy) {
  const { right, up } = axes();
  const size = (2 * camera.distance * Math.tan(FOV / 2)) / canvas.clientHeight;
  camera.target = camera.target.map((v, i) => v + (dy * up[i] - dx * right[i]) * size);
  draw();
}
function turn(dx, dy) {
  camera.yaw -= dx * 0.008;
  camera.pitch = Math.min(1.55, Math.max(-1.55, camera.pitch + dy * 0.008));
  draw();
}

const pointers = new Map();
canvas.addEventListener("pointerdown", (e) => {
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, e);
});
for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, (e) => pointers.delete(e.pointerId));
canvas.addEventListener("contextmenu", (e) => e.preventDefault());
canvas.addEventListener("pointermove", (e) => {
  const last = pointers.get(e.pointerId);
  if (!last) return;
  const [dx, dy] = [e.clientX - last.clientX, e.clientY - last.clientY];
  if (pointers.size === 2) {
    const other = [...pointers.entries()].find(([id]) => id !== e.pointerId)[1];
    const gap = (p) => Math.hypot(p.clientX - other.clientX, p.clientY - other.clientY) || 1;
    zoom(gap(last) / gap(e));
    pan(dx / 2, dy / 2);
  } else if (e.shiftKey || (e.buttons & 6) !== 0) pan(dx, dy);
  else turn(dx, dy);
  pointers.set(e.pointerId, e);
});
canvas.addEventListener("wheel", (e) => {
  e.preventDefault();
  zoom(Math.exp(e.deltaY * (e.deltaMode ? 0.03 : 0.001)));
}, { passive: false });
canvas.addEventListener("dblclick", fit);
canvas.addEventListener("keydown", (e) => {
  const step = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
  if (step) turn(...step);
  else if (e.key === "+" || e.key === "=") zoom(0.9);
  else if (e.key === "-") zoom(1.1);
  else if (e.key === "f") fit();
  else return;
  e.preventDefault();
});
$("fit").addEventListener("click", fit);
for (const id of ["grid", "wire"]) $(id).addEventListener("change", draw);
new ResizeObserver(draw).observe(canvas);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", draw);

addEventListener("dragover", (e) => {
  e.preventDefault();
  document.body.classList.add("drop");
});
addEventListener("dragleave", (e) => {
  if (!e.relatedTarget) document.body.classList.remove("drop");
});
addEventListener("drop", (e) => {
  e.preventDefault();
  document.body.classList.remove("drop");
  const file = e.dataTransfer.files[0];
  if (file) open(file.name, { file });
});

(async function poll() {
  if (!document.hidden || !current) await refresh();
  setTimeout(poll, 1000);
})();
