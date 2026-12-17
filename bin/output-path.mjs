import { basename } from "node:path";

/** Folder that collects every output given as a bare file name. */
export const OUTPUT_DIR = "output";

/**
 * Where an output path is written: a bare file name goes into `output/`, while a path that names
 * a folder (`./part.glb`, `build/part.glb`) stays as given. Same rule as native `output_path`.
 */
export function outputPath(path) {
  return basename(path) === path ? `${OUTPUT_DIR}/${path}` : path;
}
