// Web Worker: reads .glb, .fbx, .obj, .stl and .3mf off the UI thread.
// Posts { prims, parts, unit }: prims hold GPU-ready arrays, parts place them (column-major matrices).
// Everything comes out Y-up. `unit` is the metres per coordinate, or null when the format has none.
"use strict";

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
// Sculta, STL, OBJ and 3MF are Z-up: (x, y, z) -> (x, z, -y).
const Z_UP = [1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1];
const DEFAULT_MATERIAL = { name: "", color: [0.39, 0.52, 0.71, 1], metallic: 0, roughness: 0.6, emissive: [0, 0, 0], image: null };

function multiply(a, b) {
  const out = new Array(16);
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}

const scaling = (s) => [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, 0, 0, 0, 1];

/** Flat normals for triangles without shared vertices. */
function flatNormals(p) {
  const n = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 9) {
    const ux = p[i + 3] - p[i], uy = p[i + 4] - p[i + 1], uz = p[i + 5] - p[i + 2];
    const vx = p[i + 6] - p[i], vy = p[i + 7] - p[i + 1], vz = p[i + 8] - p[i + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const l = Math.hypot(x, y, z) || 1;
    for (let k = 0; k < 9; k += 3) {
      n[i + k] = x / l;
      n[i + k + 1] = y / l;
      n[i + k + 2] = z / l;
    }
  }
  return n;
}

/** Expand indexed triangles into a flat-shaded primitive. */
function flatPrim(verts, indices, material = DEFAULT_MATERIAL) {
  const positions = new Float32Array(indices.length * 3);
  for (let i = 0; i < indices.length; i++) {
    const v = indices[i] * 3;
    positions[i * 3] = verts[v];
    positions[i * 3 + 1] = verts[v + 1];
    positions[i * 3 + 2] = verts[v + 2];
  }
  return { positions, normals: flatNormals(positions), uvs: null, colors: null, indices: null, material };
}

async function bitmap(bytes, type) {
  try {
    return await createImageBitmap(new Blob([bytes], { type }), { premultiplyAlpha: "none", colorSpaceConversion: "none" });
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- glTF binary

async function readGlb(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) throw new Error("not a binary glTF file");
  const jsonLength = view.getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 20, jsonLength)));
  const bin = 20 + jsonLength + 8;
  const types = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const widths = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

  const accessor = (index) => {
    const a = doc.accessors[index];
    const Type = types[a.componentType];
    const width = widths[a.type];
    const bv = doc.bufferViews[a.bufferView];
    const start = bin + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const rowBytes = width * Type.BYTES_PER_ELEMENT;
    const stride = bv.byteStride ?? rowBytes;
    let data;
    if (stride === rowBytes) {
      data = new Type(buffer.slice(start, start + a.count * rowBytes));
    } else {
      data = new Type(a.count * width);
      for (let i = 0; i < a.count; i++) data.set(new Type(buffer.slice(start + i * stride, start + i * stride + rowBytes)), i * width);
    }
    if (a.normalized && Type !== Float32Array) {
      const max = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }[a.componentType];
      data = Float32Array.from(data, (v) => Math.max(v / max, -1));
    }
    return { data, width, count: a.count };
  };

  const images = await Promise.all((doc.images ?? []).map((img) => {
    if (img.bufferView === undefined) return null;
    const bv = doc.bufferViews[img.bufferView];
    return bitmap(new Uint8Array(buffer, bin + (bv.byteOffset ?? 0), bv.byteLength), img.mimeType);
  }));
  const materials = (doc.materials ?? []).map((m) => {
    const pbr = m.pbrMetallicRoughness ?? {};
    const ext = m.extensions ?? {};
    const color = [...(pbr.baseColorFactor ?? [1, 1, 1, 1])];
    const transmission = ext.KHR_materials_transmission?.transmissionFactor ?? 0;
    // Same stand-in for glass as the PNG preview.
    if (transmission > 0 && color[3] >= 0.995) color[3] = Math.min(0.95, Math.max(0.12, 1 - 0.72 * transmission));
    const strength = ext.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    const tex = pbr.baseColorTexture;
    return {
      name: m.name ?? "",
      color,
      metallic: pbr.metallicFactor ?? 1,
      roughness: pbr.roughnessFactor ?? 1,
      emissive: (m.emissiveFactor ?? [0, 0, 0]).map((v) => v * strength),
      image: tex ? images[doc.textures[tex.index].source] : null,
    };
  });

  const prims = [];
  const meshes = (doc.meshes ?? []).map((mesh) => mesh.primitives.filter((p) => (p.mode ?? 4) === 4).map((p) => {
    const positions = accessor(p.attributes.POSITION);
    const indices = p.indices === undefined ? null : Uint32Array.from(accessor(p.indices).data);
    const material = materials[p.material] ?? DEFAULT_MATERIAL;
    if (p.attributes.NORMAL === undefined) {
      prims.push(flatPrim(positions.data, indices ?? Uint32Array.from({ length: positions.count }, (_, i) => i), material));
      return prims.length - 1;
    }
    let colors = null;
    if (p.attributes.COLOR_0 !== undefined) {
      const c = accessor(p.attributes.COLOR_0);
      colors = new Float32Array(c.count * 4).fill(1);
      for (let i = 0; i < c.count; i++) for (let k = 0; k < c.width; k++) colors[i * 4 + k] = c.data[i * c.width + k];
    }
    prims.push({
      positions: positions.data,
      normals: accessor(p.attributes.NORMAL).data,
      uvs: p.attributes.TEXCOORD_0 === undefined ? null : Float32Array.from(accessor(p.attributes.TEXCOORD_0).data),
      colors,
      indices,
      material,
    });
    return prims.length - 1;
  }));

  const trs = (t = [0, 0, 0], [x, y, z, w] = [0, 0, 0, 1], s = [1, 1, 1]) => [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1,
  ];
  const parts = [];
  const visit = (index, parent, depth) => {
    if (depth > 64) throw new Error("glTF node tree is too deep");
    const node = doc.nodes[index];
    const matrix = multiply(parent, node.matrix ?? trs(node.translation, node.rotation, node.scale));
    if (node.mesh !== undefined) {
      const name = node.name ?? doc.meshes[node.mesh].name ?? `part ${parts.length + 1}`;
      const gpu = node.extensions?.EXT_mesh_gpu_instancing?.attributes;
      if (gpu) {
        const [t, r, s] = ["TRANSLATION", "ROTATION", "SCALE"].map((k) => (gpu[k] === undefined ? null : accessor(gpu[k])));
        const row = (a, i) => a && a.data.slice(i * a.width, (i + 1) * a.width);
        for (let i = 0; i < (t ?? r ?? s).count; i++) {
          parts.push({ name: `${name} ${i + 1}`, prims: meshes[node.mesh], matrix: multiply(matrix, trs(row(t, i) ?? undefined, row(r, i) ?? undefined, row(s, i) ?? undefined)) });
        }
      } else {
        parts.push({ name, prims: meshes[node.mesh], matrix });
      }
    }
    for (const child of node.children ?? []) visit(child, matrix, depth + 1);
  };
  const scene = doc.scenes?.[doc.scene ?? 0];
  for (const root of scene?.nodes ?? (doc.nodes ?? []).map((_, i) => i)) visit(root, IDENTITY, 0);
  return { prims, parts, unit: 1 };
}

// ---------------------------------------------------------------- FBX binary

async function readFbx(buffer) {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const text = new TextDecoder();
  if (text.decode(bytes.subarray(0, 18)) !== "Kaydara FBX Binary") throw new Error("only binary FBX files can be previewed");
  const wide = view.getUint32(23, true) >= 7500;
  const packed = [];
  const arrays = { f: Float32Array, d: Float64Array, i: Int32Array, l: BigInt64Array, b: Uint8Array };

  const readNode = (at) => {
    const size = wide ? 8 : 4;
    const num = (i) => (wide ? Number(view.getBigUint64(at + i * 8, true)) : view.getUint32(at + i * 4, true));
    const end = num(0);
    if (end === 0) return null;
    let p = at + 3 * size;
    const nameLength = bytes[p++];
    const node = { name: text.decode(bytes.subarray(p, p + nameLength)), props: [], children: [], end };
    p += nameLength;
    const propsEnd = p + num(2);
    for (let left = num(1); left > 0; left--) {
      const code = String.fromCharCode(bytes[p++]);
      if (code === "C") node.props.push(bytes[p] !== 0), (p += 1);
      else if (code === "Y") node.props.push(view.getInt16(p, true)), (p += 2);
      else if (code === "I") node.props.push(view.getInt32(p, true)), (p += 4);
      else if (code === "F") node.props.push(view.getFloat32(p, true)), (p += 4);
      else if (code === "D") node.props.push(view.getFloat64(p, true)), (p += 8);
      else if (code === "L") node.props.push(Number(view.getBigInt64(p, true))), (p += 8);
      else if (code === "S" || code === "R") {
        const length = view.getUint32(p, true);
        const raw = bytes.subarray(p + 4, p + 4 + length);
        node.props.push(code === "S" ? text.decode(raw) : raw);
        p += 4 + length;
      } else if (arrays[code]) {
        const [encoding, length] = [view.getUint32(p + 4, true), view.getUint32(p + 8, true)];
        const raw = buffer.slice(p + 12, p + 12 + length);
        const slot = node.props.length;
        if (encoding === 0) node.props.push(new arrays[code](raw));
        else {
          node.props.push(null);
          const inflated = new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer();
          packed.push(inflated.then((b) => (node.props[slot] = new arrays[code](b))));
        }
        p += 12 + length;
      } else throw new Error(`unknown FBX property type '${code}'`);
    }
    for (p = propsEnd; p < end; ) {
      const child = readNode(p);
      if (!child) break;
      node.children.push(child);
      p = child.end;
    }
    return node;
  };
  const roots = {};
  for (let at = 27; at < bytes.length; ) {
    const node = readNode(at);
    if (!node) break;
    roots[node.name] = node;
    at = node.end;
  }
  await Promise.all(packed);

  const child = (node, name) => node?.children.find((c) => c.name === name);
  const value = (node, name) => child(node, name)?.props[0];
  const props = (node) => new Map((child(node, "Properties70")?.children ?? []).map((p) => [p.props[0], p.props.slice(4)]));
  const label = (node) => String(node.props[1]).split("\u0000")[0];

  const settings = props(roots.GlobalSettings);
  const objects = new Map((roots.Objects?.children ?? []).map((o) => [o.props[0], o]));
  const below = new Map();
  for (const { props: [kind, from, to, property] } of roots.Connections?.children ?? []) {
    if (!below.has(to)) below.set(to, []);
    below.get(to).push({ kind, object: objects.get(from), property });
  }
  const linked = (id, name) => (below.get(id) ?? []).filter((l) => l.object?.name === name);

  const materials = new Map();
  for (const [id, object] of objects) {
    if (object.name !== "Material") continue;
    const p = props(object);
    const number = (name, fallback) => p.get(name)?.[0] ?? fallback;
    const texture = linked(id, "Texture").find((l) => l.property === "DiffuseColor")?.object;
    const video = texture && linked(texture.props[0], "Video")[0]?.object;
    const content = video && value(video, "Content");
    const strength = number("EmissiveFactor", 1);
    materials.set(id, {
      name: label(object),
      color: [...(p.get("DiffuseColor") ?? [0.6, 0.6, 0.6]), number("Opacity", 1 - number("TransparencyFactor", 0))],
      metallic: number("ReflectionFactor", 0),
      roughness: 1 - Math.sqrt(Math.min(1, Math.max(0, number("Shininess", 20) / 100))),
      emissive: (p.get("EmissiveColor") ?? [0, 0, 0]).map((v) => v * strength),
      image: content instanceof Uint8Array && content.length ? await bitmap(content, content[0] === 0xff ? "image/jpeg" : "image/png") : null,
    });
  }

  /** Reads one layer element at polygon corner `corner` (control point `point`, polygon `polygon`). */
  const layer = (geometry, kind, data, index, width) => {
    const element = child(geometry, kind);
    const values = value(element, data);
    if (!values) return null;
    const indices = value(element, "ReferenceInformationType") === "Direct" ? null : value(element, index);
    const mapping = value(element, "MappingInformationType");
    return (out, at, corner, point, polygon) => {
      const i = mapping === "ByPolygonVertex" ? corner : mapping === "ByPolygon" ? polygon : mapping === "AllSame" ? 0 : point;
      const row = (indices ? indices[i] : i) * width;
      for (let k = 0; k < width; k++) out[at * width + k] = values[row + k];
    };
  };

  const prims = [];
  const built = new Map();
  const build = (geometry, slots) => {
    const verts = value(geometry, "Vertices");
    const polygons = value(geometry, "PolygonVertexIndex");
    if (!verts || !polygons) return [];
    // Material indices are plain values, not a reference into another array.
    const slotLayer = child(geometry, "LayerElementMaterial");
    const slotOf = value(slotLayer, "Materials");
    const slotPerPolygon = value(slotLayer, "MappingInformationType") === "ByPolygon";
    const normalAt = layer(geometry, "LayerElementNormal", "Normals", "NormalsIndex", 3);
    const uvAt = layer(geometry, "LayerElementUV", "UV", "UVIndex", 2);
    const colorAt = layer(geometry, "LayerElementColor", "Colors", "ColorIndex", 4);
    const bySlot = new Map();
    let polygon = 0;
    for (let start = 0, i = 0; i < polygons.length; i++) {
      if (polygons[i] >= 0) continue;
      const slot = slotOf ? slotOf[slotPerPolygon ? polygon : 0] : 0;
      if (!bySlot.has(slot)) bySlot.set(slot, []);
      const corners = bySlot.get(slot);
      for (let k = start + 1; k < i; k++) corners.push(start, k, k + 1, polygon);
      start = i + 1;
      polygon++;
    }
    const out = [];
    for (const [s, corners] of bySlot) {
      const count = (corners.length / 4) * 3;
      const positions = new Float32Array(count * 3);
      const normals = normalAt && new Float32Array(count * 3);
      const uvs = uvAt && new Float32Array(count * 2);
      const colors = colorAt && new Float32Array(count * 4);
      for (let t = 0, at = 0; t < corners.length; t += 4) {
        for (let k = 0; k < 3; k++, at++) {
          const corner = corners[t + k];
          const point = polygons[corner] < 0 ? ~polygons[corner] : polygons[corner];
          for (let c = 0; c < 3; c++) positions[at * 3 + c] = verts[point * 3 + c];
          normalAt?.(normals, at, corner, point, corners[t + 3]);
          uvAt?.(uvs, at, corner, point, corners[t + 3]);
          colorAt?.(colors, at, corner, point, corners[t + 3]);
        }
      }
      if (uvs) for (let i = 1; i < uvs.length; i += 2) uvs[i] = 1 - uvs[i];
      prims.push({ positions, normals: normals ?? flatNormals(positions), uvs, colors, indices: null, material: slots[s] ?? DEFAULT_MATERIAL });
      out.push(prims.length - 1);
    }
    return out;
  };

  const local = (model) => {
    const p = props(model);
    const [t, r, s] = [["Lcl Translation", 0], ["Lcl Rotation", 0], ["Lcl Scaling", 1]].map(([k, d]) => p.get(k) ?? [d, d, d]);
    const [x, y, z] = r.map((a) => (a * Math.PI) / 180);
    const [cx, sx, cy, sy, cz, sz] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y), Math.cos(z), Math.sin(z)];
    return [
      cz * cy * s[0], sz * cy * s[0], -sy * s[0], 0,
      (cz * sy * sx - sz * cx) * s[1], (sz * sy * sx + cz * cx) * s[1], cy * sx * s[1], 0,
      (cz * sy * cx + sz * sx) * s[2], (sz * sy * cx - cz * sx) * s[2], cy * cx * s[2], 0,
      t[0], t[1], t[2], 1,
    ];
  };
  const parts = [];
  const visit = (id, parent, depth) => {
    if (depth > 64) throw new Error("FBX node tree is too deep");
    for (const { object: model } of linked(id, "Model")) {
      const modelId = model.props[0];
      const matrix = multiply(parent, local(model));
      const geometry = linked(modelId, "Geometry")[0]?.object;
      if (geometry) {
        const slots = linked(modelId, "Material").map((l) => materials.get(l.object.props[0]));
        const key = `${geometry.props[0]}:${linked(modelId, "Material").map((l) => l.object.props[0])}`;
        if (!built.has(key)) built.set(key, build(geometry, slots));
        parts.push({ name: label(model), prims: built.get(key), matrix });
      }
      visit(modelId, matrix, depth + 1);
    }
  };
  const metres = (settings.get("UnitScaleFactor")?.[0] ?? 1) / 100;
  const root = settings.get("UpAxis")?.[0] === 2 ? multiply(scaling(metres), Z_UP) : scaling(metres);
  visit(0, root, 0);
  return { prims, parts, unit: 1 };
}

// ---------------------------------------------------------------- OBJ, STL, 3MF

function readObj(buffer) {
  const verts = [];
  const objects = [];
  let current = null;
  for (const line of new TextDecoder().decode(buffer).split(/\r?\n/)) {
    const [key, ...rest] = line.trim().split(/\s+/);
    if (key === "v") verts.push(+rest[0], +rest[1], +rest[2]);
    else if (key === "o" || key === "g") objects.push((current = { name: rest.join(" "), indices: [] }));
    else if (key === "f") {
      if (!current) objects.push((current = { name: "mesh", indices: [] }));
      const face = rest.map((r) => {
        const i = Number.parseInt(r, 10);
        return i < 0 ? verts.length / 3 + i : i - 1;
      });
      for (let k = 2; k < face.length; k++) current.indices.push(face[0], face[k - 1], face[k]);
    }
  }
  const used = objects.filter((o) => o.indices.length);
  return {
    prims: used.map((o) => flatPrim(verts, o.indices)),
    parts: used.map((o, i) => ({ name: o.name, prims: [i], matrix: Z_UP })),
    unit: null,
  };
}

function readStl(buffer) {
  const view = new DataView(buffer);
  let positions;
  const count = buffer.byteLength >= 84 ? view.getUint32(80, true) : 0;
  if (count > 0 && 84 + count * 50 === buffer.byteLength) {
    positions = new Float32Array(count * 9);
    for (let t = 0; t < count; t++) {
      for (let k = 0; k < 9; k++) positions[t * 9 + k] = view.getFloat32(84 + t * 50 + 12 + k * 4, true);
    }
  } else {
    const found = new TextDecoder().decode(buffer).matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g);
    positions = Float32Array.from([...found].flatMap((m) => [+m[1], +m[2], +m[3]]));
  }
  const prim = { positions, normals: flatNormals(positions), uvs: null, colors: null, indices: null, material: DEFAULT_MATERIAL };
  return { prims: [prim], parts: [{ name: "mesh", prims: [0], matrix: Z_UP }], unit: null };
}

async function read3mf(buffer) {
  const view = new DataView(buffer);
  const text = new TextDecoder();
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a 3MF file");
  let xml = null;
  for (let i = view.getUint16(end + 10, true), at = view.getUint32(end + 16, true); i > 0; i--) {
    const [method, size, nameLength] = [view.getUint16(at + 10, true), view.getUint32(at + 20, true), view.getUint16(at + 28, true)];
    const name = text.decode(new Uint8Array(buffer, at + 46, nameLength));
    if (/(^|\/)3D\/[^/]*\.model$/i.test(name)) {
      const local = view.getUint32(at + 42, true);
      const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      const raw = new Blob([new Uint8Array(buffer, start, size)]);
      xml = await (method === 0 ? raw : new Response(raw.stream().pipeThrough(new DecompressionStream("deflate-raw")))).text();
      break;
    }
    at += 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  if (xml === null) throw new Error("the 3MF file has no model");
  const attribute = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  const entities = { "&quot;": '"', "&apos;": "'", "&lt;": "<", "&gt;": ">", "&amp;": "&" };
  const units = { micron: 1e-6, millimeter: 1e-3, centimeter: 1e-2, inch: 0.0254, foot: 0.3048, meter: 1 };
  const prims = [];
  const byId = new Map();
  for (const [, head, body] of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
    const verts = [];
    for (const [tag] of body.matchAll(/<vertex\b[^>]*>/g)) verts.push(...["x", "y", "z"].map((k) => +attribute(tag, k)));
    const indices = [];
    for (const [tag] of body.matchAll(/<triangle\b[^>]*>/g)) indices.push(...["v1", "v2", "v3"].map((k) => +attribute(tag, k)));
    if (!indices.length) continue;
    prims.push(flatPrim(verts, indices));
    const name = attribute(head, "name")?.replace(/&\w+;/g, (e) => entities[e] ?? e);
    byId.set(attribute(head, "id"), { name: name ?? `object ${prims.length}`, prim: prims.length - 1 });
  }
  const parts = [];
  for (const [tag] of xml.matchAll(/<item\b[^>]*>/g)) {
    const object = byId.get(attribute(tag, "objectid"));
    if (!object) continue;
    const m = attribute(tag, "transform")?.trim().split(/\s+/).map(Number);
    const placed = m ? [m[0], m[1], m[2], 0, m[3], m[4], m[5], 0, m[6], m[7], m[8], 0, m[9], m[10], m[11], 1] : IDENTITY;
    parts.push({ name: object.name, prims: [object.prim], matrix: multiply(Z_UP, placed) });
  }
  return { prims, parts, unit: units[attribute(/<model\b[^>]*>/.exec(xml)?.[0] ?? "", "unit")] ?? 1e-3 };
}

const readers = { glb: readGlb, fbx: readFbx, obj: readObj, stl: readStl, "3mf": read3mf };

self.onmessage = async ({ data: { id, url, file, format } }) => {
  try {
    const source = file ?? (await fetch(url, { cache: "no-store" }));
    if (source.ok === false) throw new Error(`HTTP ${source.status}`);
    const buffer = await source.arrayBuffer();
    const model = await readers[format](buffer);
    if (!model.prims.some((p) => p.positions.length)) throw new Error("the file has no triangles");
    const transfer = new Set();
    for (const p of model.prims) {
      for (const a of [p.positions, p.normals, p.uvs, p.colors, p.indices]) if (a) transfer.add(a.buffer);
    }
    self.postMessage({ id, model }, [...transfer]);
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
