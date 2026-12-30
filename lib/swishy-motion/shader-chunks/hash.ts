import type { Chunk } from "./types";

/** Second-stream salt for multi-component hashes (golden ratio bits). */
export const HASH_SALT = 0x9e3779b9;

export const hash: Chunk = {
  wgsl: /* wgsl */ `
fn pcgHash(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn hashBits(x: f32) -> u32 {
  return select(bitcast<u32>(x), 0u, x == 0.0);
}
fn hashToUnit(h: u32) -> f32 {
  return f32(h >> 8u) * 5.9604644775390625e-8;
}
fn hash11(x: f32) -> f32 {
  return hashToUnit(pcgHash(hashBits(x)));
}
fn hash21(p: vec2f) -> f32 {
  return hashToUnit(pcgHash(pcgHash(hashBits(p.x)) ^ hashBits(p.y)));
}
fn hash22(p: vec2f) -> vec2f {
  let h = pcgHash(pcgHash(hashBits(p.x)) ^ hashBits(p.y));
  return vec2f(hashToUnit(h), hashToUnit(pcgHash(h ^ 2654435769u)));
}
fn hash33(p: vec3f) -> vec3f {
  let h = pcgHash(pcgHash(pcgHash(hashBits(p.x)) ^ hashBits(p.y)) ^ hashBits(p.z));
  let h2 = pcgHash(h ^ 2654435769u);
  let h3 = pcgHash(h2 ^ 2654435769u);
  return vec3f(hashToUnit(h), hashToUnit(h2), hashToUnit(h3));
}
`,
  glsl: /* glsl */ `
uint pcgHash(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
uint hashBits(float x) {
  return x == 0.0 ? 0u : floatBitsToUint(x);
}
float hashToUnit(uint h) {
  return float(h >> 8u) * 5.9604644775390625e-8;
}
float hash11(float x) {
  return hashToUnit(pcgHash(hashBits(x)));
}
float hash21(vec2 p) {
  return hashToUnit(pcgHash(pcgHash(hashBits(p.x)) ^ hashBits(p.y)));
}
vec2 hash22(vec2 p) {
  uint h = pcgHash(pcgHash(hashBits(p.x)) ^ hashBits(p.y));
  return vec2(hashToUnit(h), hashToUnit(pcgHash(h ^ 2654435769u)));
}
vec3 hash33(vec3 p) {
  uint h = pcgHash(pcgHash(pcgHash(hashBits(p.x)) ^ hashBits(p.y)) ^ hashBits(p.z));
  uint h2 = pcgHash(h ^ 2654435769u);
  uint h3 = pcgHash(h2 ^ 2654435769u);
  return vec3(hashToUnit(h), hashToUnit(h2), hashToUnit(h3));
}
`,
};
