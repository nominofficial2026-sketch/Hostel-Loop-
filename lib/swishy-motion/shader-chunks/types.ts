export type ShaderLang = "wgsl" | "glsl";

export type Chunk = {
  /** WGSL source (functions only, no module-scope bindings). */
  wgsl: string;
  /** GLSL ES 3.00 source (functions only, no #version or precision). */
  glsl: string;
  /** Chunks this one calls; included first by `include()`. */
  deps?: string[];
};
