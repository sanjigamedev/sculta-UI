import { choice, expect, host, test } from "@anomaly/tear/mbt";
import { loadSculta, type ScultaSession } from "../lib/index.mjs";

type Action = { op: "part" | "scene"; ext: "fbx" | "FBX" | "gltf" };
const exporter = host<ScultaSession, Action, string>({
  async open() { return (await loadSculta()).createSession(); },
  act(s, { op, ext }) {
    s.eval("p = box(1,2,3)");
    const write = op === "scene" ? s.exportSceneBytes.bind(s) : s.exportBytes.bind(s);
    try {
      // @ts-expect-error Exercise extensions as supplied by JS callers.
      const bytes = write(ext);
      return Buffer.from(bytes).toString("ascii", 0, 18) === "Kaydara FBX Binary" ? "fbx" : "other bytes";
    } catch (error) {
      return String(error).includes("Closest supported format is .glb") ? "glb route" : String(error);
    }
  },
  close: s => s.free(),
});

export default test<Action, undefined, { exporter: typeof exporter }>({
  id: "fbx-export",
  hosts: { exporter },
  maxSteps: 1,
  choices: () => (["part", "scene"] as const).flatMap(op =>
    (["fbx", "FBX", "gltf"] as const).map(ext => choice<Action>({ op, ext }))),
  act(w, a) { w.hosts.exporter.send(a); },
  reply(_w, { action }, result) {
    expect(result, "fbx-route-" + action.op).toEqual(action.ext === "gltf" ? "glb route" : "fbx");
  },
});
