//! Native binary FBX 7.4 writer (no Autodesk SDK, no Blender), laid out for Unity.
//!
//! - Geometry and transforms are Y-up, the same space as the glTF writer, so nothing arrives rotated.
//! - Coordinates are metres and `UnitScaleFactor` says so, so Unity imports at scale 1.
//! - Every part is its own object, `group()` paths become empties and copies share one mesh.
//! - Each material becomes one submesh slot.

use std::collections::{BTreeMap, HashMap};
use std::sync::Arc;

use crate::export::{pack_glb_primitives, srgb_to_linear};
use crate::instancing::{deduplicate_scene_nodes, DedupInstance, SceneExportNode, Trs};
use crate::mesh::{Material, PolyMesh, Texture};
use crate::units::Unit;

const FBX_VERSION: u32 = 7400;
/// `FileId`, `CreationTime` and the footer id are checked against each other by the FBX SDK, so
/// they are one fixed set. This also keeps the output byte-identical between runs.
const FILE_ID: [u8; 16] = *b"\x28\xb3\x2a\xeb\xb6\x24\xcc\xc2\xbf\xc8\xb0\x2a\xa9\x2b\xfc\xf1";
const CREATION_TIME: &str = "1970-01-01 10:00:00:000";
const FOOTER_ID: [u8; 16] = *b"\xfa\xbc\xab\x09\xd0\xc8\xd4\x66\xb1\x76\xfb\x83\x1c\xf7\x26\x7e";
const FOOTER_MAGIC: [u8; 16] = *b"\xf8\x5a\x8c\x6a\xde\xf5\xd9\x7e\xec\xe9\x0c\xe3\x75\x8f\x29\x0b";
const UV_SET: &str = "UVMap";

enum Prop {
    Bool(bool),
    I32(i32),
    I64(i64),
    F64(f64),
    Str(String),
    Raw(Arc<[u8]>),
    I32s(Vec<i32>),
    F64s(Vec<f64>),
}

impl Prop {
    fn write(&self, out: &mut Vec<u8>) {
        fn sized(out: &mut Vec<u8>, code: u8, data: &[u8]) {
            out.push(code);
            out.extend_from_slice(&(data.len() as u32).to_le_bytes());
            out.extend_from_slice(data);
        }
        // Arrays: element count, encoding (0 = uncompressed), byte length.
        fn array_header(out: &mut Vec<u8>, code: u8, len: usize, width: usize) {
            out.push(code);
            for v in [len, 0, len * width] {
                out.extend_from_slice(&(v as u32).to_le_bytes());
            }
        }
        match self {
            Self::Bool(v) => out.extend_from_slice(&[b'C', u8::from(*v)]),
            Self::I32(v) => {
                out.push(b'I');
                out.extend_from_slice(&v.to_le_bytes());
            }
            Self::I64(v) => {
                out.push(b'L');
                out.extend_from_slice(&v.to_le_bytes());
            }
            Self::F64(v) => {
                out.push(b'D');
                out.extend_from_slice(&v.to_le_bytes());
            }
            Self::Str(s) => sized(out, b'S', s.as_bytes()),
            Self::Raw(data) => sized(out, b'R', data),
            Self::I32s(vals) => {
                array_header(out, b'i', vals.len(), 4);
                out.extend(vals.iter().flat_map(|v| v.to_le_bytes()));
            }
            Self::F64s(vals) => {
                array_header(out, b'd', vals.len(), 8);
                out.extend(vals.iter().flat_map(|v| v.to_le_bytes()));
            }
        }
    }
}

impl From<bool> for Prop {
    fn from(v: bool) -> Self {
        Self::Bool(v)
    }
}
impl From<i32> for Prop {
    fn from(v: i32) -> Self {
        Self::I32(v)
    }
}
impl From<i64> for Prop {
    fn from(v: i64) -> Self {
        Self::I64(v)
    }
}
impl From<f64> for Prop {
    fn from(v: f64) -> Self {
        Self::F64(v)
    }
}
impl From<&str> for Prop {
    fn from(v: &str) -> Self {
        Self::Str(v.to_owned())
    }
}
impl From<String> for Prop {
    fn from(v: String) -> Self {
        Self::Str(v)
    }
}
impl From<Vec<i32>> for Prop {
    fn from(v: Vec<i32>) -> Self {
        Self::I32s(v)
    }
}
impl From<Vec<f64>> for Prop {
    fn from(v: Vec<f64>) -> Self {
        Self::F64s(v)
    }
}

struct Node {
    name: &'static str,
    props: Vec<Prop>,
    children: Vec<Node>,
}

impl Node {
    fn new(name: &'static str) -> Self {
        Self { name, props: Vec::new(), children: Vec::new() }
    }

    /// A node holding one value.
    fn leaf(name: &'static str, value: impl Into<Prop>) -> Self {
        Self::new(name).prop(value)
    }

    /// An entry of `Objects`: id, `name\0\1Class`, subclass.
    fn object(class: &'static str, id: i64, name: &str, name_class: &str, subclass: &str) -> Self {
        Self::new(class).prop(id).prop(object_name(name, name_class)).prop(subclass)
    }

    fn prop(mut self, value: impl Into<Prop>) -> Self {
        self.props.push(value.into());
        self
    }

    fn child(mut self, node: Node) -> Self {
        self.children.push(node);
        self
    }

    fn write(&self, out: &mut Vec<u8>) {
        let start = out.len();
        out.extend_from_slice(&[0; 12]);
        out.push(self.name.len() as u8);
        out.extend_from_slice(self.name.as_bytes());
        let props_start = out.len();
        for p in &self.props {
            p.write(out);
        }
        let props_len = out.len() - props_start;
        for c in &self.children {
            c.write(out);
        }
        // A list of children, even an empty one, ends with a null record.
        if !self.children.is_empty() || self.props.is_empty() {
            out.extend_from_slice(&[0; 13]);
        }
        let end = out.len();
        for (i, v) in [end, self.props.len(), props_len].into_iter().enumerate() {
            out[start + i * 4..start + i * 4 + 4].copy_from_slice(&(v as u32).to_le_bytes());
        }
    }
}

/// FBX object names carry their class after a `\0\1` separator, so a name cannot contain NUL.
fn object_name(name: &str, class: &str) -> String {
    format!("{}\u{0}\u{1}{class}", name.replace('\u{0}', "_"))
}

/// Builder for a `Properties70` block.
struct Props(Node);

impl Props {
    fn new() -> Self {
        Self(Node::new("Properties70"))
    }

    fn row(mut self, name: &str, kind: &str, label: &str, flags: &str, values: Vec<Prop>) -> Self {
        let mut p = Node::new("P").prop(name).prop(kind).prop(label).prop(flags);
        p.props.extend(values);
        self.0.children.push(p);
        self
    }

    fn int(self, name: &str, v: i32) -> Self {
        self.row(name, "int", "Integer", "", vec![v.into()])
    }

    fn double(self, name: &str, v: f64) -> Self {
        self.row(name, "double", "Number", "", vec![v.into()])
    }

    fn number(self, name: &str, v: f64) -> Self {
        self.row(name, "Number", "", "A", vec![v.into()])
    }

    fn text(self, name: &str, label: &str, v: &str) -> Self {
        self.row(name, "KString", label, "", vec![v.into()])
    }

    fn vec3(self, name: &str, kind: &str, v: [f64; 3]) -> Self {
        self.row(name, kind, "", "A", v.map(Prop::from).into())
    }
}

/// FBX default rotation order: `R = Rz * Ry * Rx`, in degrees.
fn euler_xyz_deg(trs: &Trs) -> [f64; 3] {
    let m = trs.rotation_mat3();
    let cos_y = m[0][0].hypot(m[1][0]);
    let y = (-m[2][0]).atan2(cos_y);
    let (x, z) = if cos_y > 1e-9 {
        (m[2][1].atan2(m[2][2]), m[1][0].atan2(m[0][0]))
    } else {
        ((-m[1][2]).atan2(m[1][1]), 0.0)
    };
    // Adding zero turns -0.0 into 0.0.
    [x, y, z].map(|a| a.to_degrees() + 0.0)
}

fn model(id: i64, name: &str, subclass: &str, trs: &Trs, double_sided: bool) -> Node {
    let props = Props::new()
        .row("InheritType", "enum", "", "", vec![1.into()])
        .int("DefaultAttributeIndex", if subclass == "Mesh" { 0 } else { -1 })
        .vec3("Lcl Translation", "Lcl Translation", trs.translation)
        .vec3("Lcl Rotation", "Lcl Rotation", euler_xyz_deg(trs))
        .vec3("Lcl Scaling", "Lcl Scaling", trs.scale);
    Node::object("Model", id, name, "Model", subclass)
        .child(Node::leaf("Version", 232))
        .child(props.0)
        .child(Node::leaf("Shading", true))
        .child(Node::leaf("Culling", if double_sided { "CullingOff" } else { "CullingOn" }))
}

/// One mesh of the file and what every object showing it needs.
struct Geometry {
    id: i64,
    /// Material ids in slot order.
    materials: Vec<i64>,
    double_sided: bool,
}

/// The body of a `Geometry` object, built independently of every other mesh.
struct MeshBody<'a> {
    children: Vec<Node>,
    /// Material of each slot, and whether its faces have UVs.
    materials: Vec<(&'a Material, bool)>,
}

#[derive(Default)]
struct Writer<'a> {
    next_id: i64,
    objects: Vec<Node>,
    connections: Vec<Node>,
    materials: Vec<(&'a Material, bool, i64)>,
    textures: Vec<(&'a Texture, i64)>,
}

impl<'a> Writer<'a> {
    fn id(&mut self) -> i64 {
        self.next_id += 1;
        1_000_000 + self.next_id
    }

    fn connect(&mut self, child: i64, parent: i64) {
        self.connections.push(Node::new("C").prop("OO").prop(child).prop(parent));
    }

    fn connect_to_property(&mut self, child: i64, parent: i64, property: &str) {
        self.connections.push(Node::new("C").prop("OP").prop(child).prop(parent).prop(property));
    }

    /// Phong properties as Unity's importer reads them: linear colours, `Shininess` as squared
    /// smoothness and `ReflectionFactor` as metallic.
    fn material(&mut self, mat: &'a Material, has_uvs: bool) -> i64 {
        // Without UVs there is nothing to sample the images with.
        let textured = has_uvs && (mat.base_color_tex.is_some() || mat.emissive_tex.is_some());
        if let Some(&(_, _, id)) = self.materials.iter().find(|(m, t, _)| *t == textured && *m == mat) {
            return id;
        }
        let id = self.id();
        let base = if mat.name.is_empty() { "material" } else { mat.name.as_str() };
        // Unity finds materials by name, so different ones must not share it.
        let same_name = self.materials.iter().filter(|(m, ..)| m.name == mat.name).count();
        let name = if same_name == 0 { base.to_owned() } else { format!("{base}_{}", same_name + 1) };
        self.materials.push((mat, textured, id));

        let linear = |c: [f32; 3]| c.map(|v| f64::from(srgb_to_linear(v)));
        let diffuse = linear([mat.color[0], mat.color[1], mat.color[2]]);
        let alpha = f64::from(mat.color[3].clamp(0.0, 1.0));
        let smoothness = 1.0 - f64::from(mat.roughness.clamp(0.0, 1.0));
        let props = Props::new()
            .vec3("DiffuseColor", "Color", diffuse)
            .number("DiffuseFactor", 1.0)
            .vec3("EmissiveColor", "Color", linear(mat.emissive))
            .number("EmissiveFactor", f64::from(mat.emissive_strength.max(0.0)))
            .vec3("TransparentColor", "Color", [1.0; 3])
            .number("TransparencyFactor", 1.0 - alpha)
            .double("Opacity", alpha)
            .vec3("SpecularColor", "Color", [1.0; 3])
            .number("SpecularFactor", 0.25)
            .number("Shininess", smoothness * smoothness * 100.0)
            .number("ShininessExponent", smoothness * smoothness * 100.0)
            .number("ReflectionFactor", f64::from(mat.metallic.clamp(0.0, 1.0)));
        self.objects.push(
            Node::object("Material", id, &name, "Material", "")
                .child(Node::leaf("Version", 102))
                .child(Node::leaf("ShadingModel", "Phong"))
                .child(Node::leaf("MultiLayer", 0))
                .child(props.0),
        );
        if textured {
            for (tex, property) in [(&mat.base_color_tex, "DiffuseColor"), (&mat.emissive_tex, "EmissiveColor")] {
                if let Some(tex) = tex {
                    let tex_id = self.texture(tex);
                    self.connect_to_property(tex_id, id, property);
                }
            }
        }
        id
    }

    /// Embed an image (its stored PNG or JPEG bytes) and the texture that shows it.
    fn texture(&mut self, tex: &'a Texture) -> i64 {
        if let Some(&(_, id)) = self.textures.iter().find(|(t, _)| *t == tex) {
            return id;
        }
        let (id, video) = (self.id(), self.id());
        self.textures.push((tex, id));
        let stem: String = tex
            .name
            .chars()
            .map(|c| if c.is_alphanumeric() || c == '-' { c } else { '_' })
            .collect();
        let ext = if tex.mime == "image/jpeg" { "jpg" } else { "png" };
        let name = format!("{}_{}", if stem.is_empty() { "texture" } else { stem.as_str() }, self.textures.len());
        let file = format!("{name}.{ext}");
        const CLAMP_TO_EDGE: u16 = 33071;
        let wrap = |mode: u16| vec![i32::from(mode == CLAMP_TO_EDGE).into()];
        self.objects.push(
            Node::object("Video", video, &name, "Video", "Clip")
                .child(Node::leaf("Type", "Clip"))
                .child(Props::new().text("Path", "XRefUrl", &file).0)
                .child(Node::leaf("UseMipMap", 0))
                .child(Node::leaf("Filename", file.as_str()))
                .child(Node::leaf("RelativeFilename", file.as_str()))
                .child(Node::leaf("Content", Prop::Raw(Arc::clone(&tex.data)))),
        );
        let props = Props::new()
            .text("UVSet", "", UV_SET)
            .row("WrapModeU", "enum", "", "", wrap(tex.sampler[2]))
            .row("WrapModeV", "enum", "", "", wrap(tex.sampler[3]))
            .row("UseMaterial", "bool", "", "", vec![1.into()]);
        self.objects.push(
            Node::object("Texture", id, &name, "Texture", "")
                .child(Node::leaf("Type", "TextureVideoClip"))
                .child(Node::leaf("Version", 202))
                .child(Node::leaf("TextureName", object_name(&name, "Texture")))
                .child(props.0)
                .child(Node::leaf("Media", object_name(&name, "Video")))
                .child(Node::leaf("FileName", file.as_str()))
                .child(Node::leaf("RelativeFilename", file.as_str())),
        );
        self.connect(video, id);
        id
    }

    fn geometry(&mut self, body: MeshBody<'a>, name: &str) -> Geometry {
        let materials = body.materials.iter().map(|&(mat, has_uvs)| self.material(mat, has_uvs)).collect();
        let double_sided = body.materials.iter().any(|(mat, _)| mat.double_sided);
        let id = self.id();
        let mut geometry = Node::object("Geometry", id, name, "Geometry", "Mesh");
        geometry.children = body.children;
        self.objects.push(geometry);
        Geometry { id, materials, double_sided }
    }

    fn finish(self) -> Result<Vec<u8>, String> {
        let creator = concat!("sculta-core ", env!("CARGO_PKG_VERSION"));
        let mut stamp = Node::new("CreationTimeStamp").child(Node::leaf("Version", 1000));
        for (field, v) in [
            ("Year", 1970), ("Month", 1), ("Day", 1), ("Hour", 10), ("Minute", 0), ("Second", 0), ("Millisecond", 0),
        ] {
            stamp = stamp.child(Node::leaf(field, v));
        }
        let settings = Props::new()
            .int("UpAxis", 1)
            .int("UpAxisSign", 1)
            .int("FrontAxis", 2)
            .int("FrontAxisSign", 1)
            .int("CoordAxis", 0)
            .int("CoordAxisSign", 1)
            .int("OriginalUpAxis", 1)
            .int("OriginalUpAxisSign", 1)
            // Centimetres per file unit: coordinates are metres.
            .double("UnitScaleFactor", 100.0)
            .double("OriginalUnitScaleFactor", 100.0);

        let mut counts: BTreeMap<&'static str, i32> = BTreeMap::from([("GlobalSettings", 1)]);
        for o in &self.objects {
            *counts.entry(o.name).or_insert(0) += 1;
        }
        let mut definitions = Node::new("Definitions")
            .child(Node::leaf("Version", 100))
            .child(Node::leaf("Count", counts.values().sum::<i32>()));
        for (kind, n) in counts {
            definitions = definitions.child(Node::leaf("ObjectType", kind).child(Node::leaf("Count", n)));
        }
        let mut objects = Node::new("Objects");
        objects.children = self.objects;
        let mut connections = Node::new("Connections");
        connections.children = self.connections;

        let mut out = Vec::new();
        out.extend_from_slice(b"Kaydara FBX Binary  \x00\x1a\x00");
        out.extend_from_slice(&FBX_VERSION.to_le_bytes());
        for node in [
            Node::new("FBXHeaderExtension")
                .child(Node::leaf("FBXHeaderVersion", 1003))
                .child(Node::leaf("FBXVersion", FBX_VERSION as i32))
                .child(Node::leaf("EncryptionType", 0))
                .child(stamp)
                .child(Node::leaf("Creator", creator)),
            Node::leaf("FileId", Prop::Raw(Arc::from(FILE_ID))),
            Node::leaf("CreationTime", CREATION_TIME),
            Node::leaf("Creator", creator),
            Node::new("GlobalSettings").child(Node::leaf("Version", 1000)).child(settings.0),
            Node::new("Documents").child(Node::leaf("Count", 1)).child(
                Node::leaf("Document", 1_000_000_i64)
                    .prop("Scene")
                    .prop("Scene")
                    .child(Node::leaf("RootNode", 0_i64)),
            ),
            Node::new("References"),
            definitions,
            objects,
            connections,
            Node::new("Takes").child(Node::leaf("Current", "")),
        ] {
            node.write(&mut out);
        }
        out.extend_from_slice(&[0; 13]);
        out.extend_from_slice(&FOOTER_ID);
        out.extend_from_slice(&[0; 4]);
        out.resize(out.len() + 16 - out.len() % 16, 0);
        out.extend_from_slice(&FBX_VERSION.to_le_bytes());
        out.extend_from_slice(&[0; 120]);
        out.extend_from_slice(&FOOTER_MAGIC);
        // FBX 7.4 stores offsets as u32.
        if u32::try_from(out.len()).is_err() {
            return Err("FBX export exceeds the 4 GB limit of FBX 7.4".into());
        }
        Ok(out)
    }
}

/// Build the arrays and layers of `mesh`, or `None` when it has no triangles.
fn mesh_body(mesh: &PolyMesh, scale: f64) -> Option<MeshBody<'_>> {
    let packed = pack_glb_primitives(mesh, true, scale);
    if packed.is_empty() {
        return None;
    }
    let has_uvs = packed.iter().any(|p| !p.uvs.is_empty());
    let has_colors = packed.iter().any(|p| !p.colors.is_empty());

    // The glTF vertices are split by normal, UV and material. FBX keeps those per corner, so
    // corners at one position go back to a single control point and the surface stays closed.
    let mut points: HashMap<[u32; 3], i32> = HashMap::new();
    let mut verts: Vec<f64> = Vec::new();
    let mut polygons: Vec<i32> = Vec::new();
    let mut normals: Vec<f64> = Vec::new();
    let (mut uvs, mut uv_index) = (Vec::new(), Vec::new());
    let (mut colors, mut color_index) = (Vec::new(), Vec::new());
    let mut slots: Vec<i32> = Vec::new();
    let mut materials: Vec<(&Material, bool)> = Vec::new();

    for prim in &packed {
        let slot = mesh.materials.get(prim.gid).map_or(0, |mat| {
            let key = (mat, !prim.uvs.is_empty());
            materials.iter().position(|m| *m == key).unwrap_or_else(|| {
                materials.push(key);
                materials.len() - 1
            })
        });
        let point_of: Vec<i32> = prim
            .positions
            .iter()
            .map(|p| {
                let p = p.map(|c| c + 0.0);
                *points.entry(p.map(f32::to_bits)).or_insert_with(|| {
                    verts.extend(p.map(f64::from));
                    (verts.len() / 3 - 1) as i32
                })
            })
            .collect();

        let uv_base = (uvs.len() / 2) as i32;
        // Undo the glTF V flip: FBX, like Sculta, has V pointing up.
        uvs.extend(prim.uvs.iter().flat_map(|uv| [f64::from(uv[0]), 1.0 - f64::from(uv[1])]));
        if has_uvs && prim.uvs.is_empty() {
            uvs.extend([0.0, 0.0]);
        }
        let color_base = (colors.len() / 4) as i32;
        colors.extend(prim.colors.iter().flatten().map(|&c| f64::from(c) / 65535.0));
        if has_colors && prim.colors.is_empty() {
            colors.extend([1.0; 4]);
        }

        for tri in prim.indices.chunks_exact(3) {
            for (corner, &ix) in tri.iter().enumerate() {
                let vi = ix as usize;
                // The last corner of a polygon is stored as its bitwise complement.
                polygons.push(if corner == 2 { !point_of[vi] } else { point_of[vi] });
                normals.extend(prim.normals[vi].map(|c| f64::from(c) + 0.0));
                if has_uvs {
                    uv_index.push(uv_base + if prim.uvs.is_empty() { 0 } else { ix as i32 });
                }
                if has_colors {
                    color_index.push(color_base + if prim.colors.is_empty() { 0 } else { ix as i32 });
                }
            }
            slots.push(slot as i32);
        }
    }

    fn layer_element(kind: &'static str, version: i32, name: &str, mapping: &str, reference: &str) -> Node {
        Node::leaf(kind, 0)
            .child(Node::leaf("Version", version))
            .child(Node::leaf("Name", name))
            .child(Node::leaf("MappingInformationType", mapping))
            .child(Node::leaf("ReferenceInformationType", reference))
    }
    let mut layers = vec![layer_element("LayerElementNormal", 101, "", "ByPolygonVertex", "Direct")
        .child(Node::leaf("Normals", normals))];
    if has_colors {
        layers.push(
            layer_element("LayerElementColor", 101, "Col", "ByPolygonVertex", "IndexToDirect")
                .child(Node::leaf("Colors", colors))
                .child(Node::leaf("ColorIndex", color_index)),
        );
    }
    if has_uvs {
        layers.push(
            layer_element("LayerElementUV", 101, UV_SET, "ByPolygonVertex", "IndexToDirect")
                .child(Node::leaf("UV", uvs))
                .child(Node::leaf("UVIndex", uv_index)),
        );
    }
    if !materials.is_empty() {
        let (mapping, slots) = if materials.len() == 1 { ("AllSame", vec![0]) } else { ("ByPolygon", slots) };
        layers.push(
            layer_element("LayerElementMaterial", 101, "", mapping, "IndexToDirect")
                .child(Node::leaf("Materials", slots)),
        );
    }
    let mut layer = Node::leaf("Layer", 0).child(Node::leaf("Version", 100));
    for l in &layers {
        layer.children.push(
            Node::new("LayerElement")
                .child(Node::leaf("Type", l.name))
                .child(Node::leaf("TypedIndex", 0)),
        );
    }

    let mut children = vec![
        Node::leaf("GeometryVersion", 124),
        Node::leaf("Vertices", verts),
        Node::leaf("PolygonVertexIndex", polygons),
    ];
    children.extend(layers);
    children.push(layer);
    Some(MeshBody { children, materials })
}

/// Write placed meshes as one binary FBX 7.4 file. `frames` are the world transforms of `group()`
/// paths that have one. Nodes sharing an `Arc`, and with `deduplicate` moved, turned or scaled copies
/// of one shape too, share one FBX mesh.
pub(crate) fn write_scene_fbx(
    nodes: &[SceneExportNode<'_>],
    unit: Unit,
    deduplicate: bool,
    frames: &BTreeMap<&str, Trs>,
) -> Result<Vec<u8>, String> {
    let scale = unit.meters_per_unit();
    let local = |world: Trs, parent: Option<&str>| {
        parent
            .and_then(|path| frames.get(path))
            .map_or(world, |frame| world.relative_to_rigid(frame))
            .to_gltf_space(true, scale)
    };
    let (prototypes, instances) = if deduplicate {
        let shared = deduplicate_scene_nodes(nodes);
        (shared.prototypes, shared.instances)
    } else {
        let mut prototypes: Vec<&Arc<PolyMesh>> = Vec::new();
        let mut seen: HashMap<*const PolyMesh, usize> = HashMap::new();
        let mut instances = Vec::with_capacity(nodes.len());
        for n in nodes {
            let proto_idx = *seen.entry(Arc::as_ptr(n.mesh)).or_insert_with(|| {
                prototypes.push(n.mesh);
                prototypes.len() - 1
            });
            instances.push(DedupInstance { name: n.name, group: n.group, proto_idx, trs: n.trs });
        }
        (prototypes, instances)
    };
    let faces: usize = prototypes.iter().map(|m| m.faces.len()).sum();
    let bodies = crate::par::par_map(&prototypes, faces > 2_000, |m| mesh_body(m, scale));

    let mut w = Writer::default();
    let geometries: Vec<Option<Geometry>> = bodies
        .into_iter()
        .enumerate()
        .map(|(i, body)| {
            let name = instances.iter().find(|n| n.proto_idx == i).map_or("mesh", |n| n.name);
            body.map(|body| w.geometry(body, name))
        })
        .collect();
    let mut groups: HashMap<&str, i64> = HashMap::new();
    for node in &instances {
        let Some(geometry) = &geometries[node.proto_idx] else { continue };

        let mut parent = 0;
        let mut parent_path = None;
        if let Some(group) = node.group {
            for end in group.match_indices('/').map(|(i, _)| i).chain([group.len()]) {
                let path = &group[..end];
                let segment = path.rsplit('/').next().unwrap_or(path).trim();
                if segment.is_empty() {
                    continue;
                }
                parent = match groups.get(path) {
                    Some(&id) => id,
                    None => {
                        let id = w.id();
                        let world = frames.get(path).copied().unwrap_or(Trs::IDENTITY);
                        w.objects.push(model(id, segment, "Null", &local(world, parent_path), false));
                        w.connect(id, parent);
                        groups.insert(path, id);
                        id
                    }
                };
                parent_path = Some(path);
            }
        }

        let id = w.id();
        w.objects.push(model(id, node.name, "Mesh", &local(node.trs, parent_path), geometry.double_sided));
        w.connect(id, parent);
        w.connect(geometry.id, id);
        for &mat in &geometry.materials {
            w.connect(mat, id);
        }
    }
    if geometries.iter().all(Option::is_none) {
        return Err("cannot export empty scene to FBX".into());
    }
    w.finish()
}

/// Write one mesh as a binary FBX 7.4 file with a single object called `name`.
pub fn write_fbx_bytes_with_unit(mesh: &PolyMesh, unit: Unit, name: &str) -> Result<Vec<u8>, String> {
    let mesh = Arc::new(mesh.clone());
    let node = SceneExportNode { name, group: None, mesh: &mesh, trs: Trs::IDENTITY };
    write_scene_fbx(&[node], unit, false, &BTreeMap::new())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::math::Vec3;

    #[test]
    fn euler_angles_rebuild_the_rotation() {
        for (x, y, z) in [(0.0, 0.0, 0.0), (30.0, 40.0, 50.0), (-120.0, 10.0, 170.0), (20.0, 90.0, 0.0), (15.0, -90.0, 35.0)] {
            let one = Vec3::new(1.0, 1.0, 1.0);
            let trs = Trs::from_translation_rot_deg_scale(Vec3::ZERO, Vec3::new(x, y, z), one);
            let [ex, ey, ez] = euler_xyz_deg(&trs);
            let axis = |v| Trs::from_translation_rot_deg_scale(Vec3::ZERO, v, one);
            let p = Vec3::new(0.3, -0.7, 1.1);
            let q = axis(Vec3::new(ex, 0.0, 0.0)).apply_point(p);
            let q = axis(Vec3::new(0.0, ey, 0.0)).apply_point(q);
            let q = axis(Vec3::new(0.0, 0.0, ez)).apply_point(q);
            assert!((q - trs.apply_point(p)).len() < 1e-6, "{x} {y} {z}");
        }
    }
}
