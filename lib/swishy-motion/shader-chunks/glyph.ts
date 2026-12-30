import type { Chunk } from "./types";

export const glyph5x5: Chunk = {
  wgsl: /* wgsl */ `
fn glyph5x5Bit(bits: i32, cell: vec2f) -> f32 {
  let col = clamp(i32(floor(cell.x * 5.0)), 0, 4);
  let row = clamp(i32(floor(cell.y * 5.0)), 0, 4);
  return f32((bits >> u32(row * 5 + col)) & 1);
}
`,
  glsl: /* glsl */ `
float glyph5x5Bit(int bits, vec2 cell) {
  int col = clamp(int(floor(cell.x * 5.0)), 0, 4);
  int row = clamp(int(floor(cell.y * 5.0)), 0, 4);
  return float((bits >> (row * 5 + col)) & 1);
}
`,
};
