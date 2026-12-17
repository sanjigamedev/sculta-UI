---
name: sculta
description: Create, change, check, preview and export 3D models with this project's Sculta engine. Use when the user asks for a model, part, prop, game asset, FBX for Unity, GLB, STL or STEP, or wants to look at an exported model.
---

# Model with Sculta

## New model: ask first, in the browser

Before building a new model, let the user answer the 25 questions on the local form. Do not ask them in the terminal.

1. Run this as a background command (`run_in_background`), with an English snake_case name and the user's request in English, because the whole form is in English:
   `./target/release/sculta brief field_radio --about "a radio that a soldier holds" --type item`
   The types are `character`, `weapon` and `item`. If the binary is missing, run `cargo build --release` first.
2. Say in one sentence that the form is open at http://127.0.0.1:7879/, then end the turn. Do not poll, do not read the command's output and do not start modeling.
3. The command exits when the user sends the form, and that wakes you. Read `briefs/latest.md`: it holds the complete brief and the path it was saved to. Start modeling at once without asking for confirmation. Use the name from the brief, because the user can change it.
4. Look at every picture under `Reference images` with Read. Answers marked `recommended` are defaults, so adapt them when they do not suit the model.
5. Read [modeling-standards.md](modeling-standards.md) and build to the brief. Sculta has no skeleton, animation or texture painting, and `.blend` needs Blender. If the brief asks for one of these, build everything else and say clearly what is missing.
6. When the brief asks to keep the source, save the final script as `briefs/<name>/<name>.sculta`.
7. After the first good export, open the viewer (step 5 below).

Skip the form for a change to an existing model, a new preview or a repeated export, or when the user says not to ask.

## Build

Use the `sculta` MCP tools. Their `eval` description already holds the language reference. If they are missing, run `cargo build --release` and ask the user to approve the `sculta` server in `/mcp`; until then use `./target/release/sculta eval`.

1. Write the whole model in one `eval` call. Start with `units("mm")`, use English part names, give every separately moving part its own name, and prefix helpers with `_`.
2. Export in that same call: `out: ["name.fbx", "name.png"], scene: true, view: "quad"`. Bare names go to `output/`. Choose `.fbx` for Unity, `.glb` for the web and Blender, `.step` for CAD and `.3mf` for printing.
3. Read the returned PNG and the line for each part. Done means `WT=ok NM=0`, the requested size, and no lint finding that you cannot explain.
4. To fix something, send only the changed parts in the next `eval`, again with `out`. A failed strict `eval` rolls back by itself, so it needs no checkpoint.
5. When the user wants to look at it, run `./target/release/sculta view output/name.fbx` as a background command. The page reloads after every export, so start it once.

Facts that save a lookup:

- **Moving parts:** finish a part with `| pivot((x,y,z))` at its hinge, or `| pivot("base")`. Put parts under one parent with `group("name", ["a", "b"])`.
- **Lists:** a comprehension takes one `for`. Join two lists or use `i % n` and `floor(i / n)` for a grid.
- **Unity FBX:** already in metres and Y-up, with names, pivots, normals, UVs, colors, emission, transparency and embedded textures. Unity ignores metallic and transmission, so tell the user to set Metallic on the material and to use Linear color space. Textures need **Extract Textures** into the folder of the FBX.

Read more only when needed: `inspect` with `topic` for deform, curves, uv, normals, remesh or scene, `inspect` with `part` for one part, and recipes in [SKILL.md](../../../SKILL.md).
