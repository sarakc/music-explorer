// The map's node shapes in WebGL: one canvas under the 2D canvas, every node not lifted drawn in
// one instanced batch, in depth (atlas-config.js): tracks far, soft discs of light; albums a step
// behind, a little softer; artists, labels and tags near and crisp; small marks fainter. Names,
// rings, lines and lifted nodes stay on the 2D canvas above. `ok` is false without WebGL2; the 2D canvas then draws every shape itself
// (atlas-draw.js `_drawNodes`). No library, no build step.
import { ATLAS } from './atlas-config.js';

// The shapes, as atlas-draw.js `_path` draws them: an index per kind.
export const SHAPE = Object.freeze({ artist: 0, tag: 1, label: 2, album: 3, track: 4 });
/** Floats per node: x, y (CSS px), r, shape, red, green, blue (0–1), alpha. */
export const STRIDE = 8;
/** Added to a track's index: a New track, drawn as its ring alone. */
export const HOLLOW = 8;
/** Added to a shape's index: a node a selection leaves out, which goes soft as the lift eases in. */
export const FADED = 16;
/** A ring's width, CSS px: 0.22 of its radius, at least a pixel. The shader's is the same. */
export const hollowWidth = (r) => Math.max(1, 0.22 * r);

// The depth (atlas-config.js): numbers as GLSL floats.
const f = (x) => Number(x).toFixed(4);
const C = ATLAS;

const VERT = `#version 300 es
in vec2 corner;
in vec4 node;   // x, y, r, shape
in vec4 colour; // rgb, alpha
uniform vec2 view;  // CSS px
uniform float dpr, crisp;
out vec2 local;     // px from the centre
out float radius, shape, hollow, hard;
out vec4 ink;
void main() {
  float r = node.z, s = node.w;
  float faded = s >= 15.5 ? 1.0 : 0.0;
  s -= 16.0 * faded;
  hollow = s >= 7.5 ? 1.0 : 0.0;
  s -= 8.0 * hollow;
  hard = crisp * faded;
  // Each shape's half extent, px: a track its disc (a New one its ring).
  float disc = hollow > 0.5 ? max(${f(C.trackCoreMin)}, ${f(C.trackCore)} * r) : max(${f(C.trackDiscMin)}, ${f(C.trackDisc)} * r);
  vec2 ext = s < 0.5 ? vec2(r) : s < 1.5 ? vec2(1.2 * r) : s < 2.5 ? vec2(0.9 * r) : s < 3.5 ? vec2(0.88 * r) : vec2(disc);
  // …plus room for the smoothed edge.
  ext += 1.5 / dpr;
  local = corner * ext;
  radius = r; shape = s; ink = colour;
  vec2 p = node.xy + local;
  gl_Position = vec4(p.x / view.x * 2.0 - 1.0, 1.0 - p.y / view.y * 2.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 local;
in float radius, shape, hollow, hard;
in vec4 ink;
uniform float dpr, night;
out vec4 outColour;
// Signed distance, px, to each shape's edge (negative inside).
float roundBox(vec2 p, vec2 b, float c) { vec2 q = abs(p) - b + c; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - c; }
void main() {
  vec2 p = local;
  float r = radius, d;
  if (shape > 3.5 && hollow < 0.5) {
    // A track is far: a flat disc of light, no rim, out of focus. Zoomed in it grows, its edge
    // tightens and its light gathers. Outside a pick it is a plain disc as wide as it is seen: no soft edge, no glow.
    float t = length(p), R = max(${f(C.trackDiscMin)}, ${f(C.trackDisc)} * r);
    float focus = clamp((r - ${f(C.trackFocus[0])}) / ${f(C.trackFocus[1] - C.trackFocus[0])}, 0.0, 1.0);
    float soft = mix(${f(C.trackSoft[0])}, ${f(C.trackSoft[1])}, focus) * R;
    R = mix(R, R - 0.5 * soft, hard); soft = mix(soft, min(1.0 / dpr, R), hard);
    float a = ink.a * mix(mix(${f(C.trackInkFar)}, ${f(C.trackInkFarNight)}, night), ${f(C.trackInkNear)}, focus * focus) * (1.0 - smoothstep(R - soft, R, t));
    if (a <= 0.002) discard;
    // Night sky: its light adds to the sky, so crowded tracks gather light.
    vec4 plain = vec4(ink.rgb * a, a);
    outColour = night > 0.5 ? mix(vec4(ink.rgb * a * ${f(C.trackNightGlow)}, a * ${f(C.trackNightCover)}), plain, hard) : plain;
    return;
  }
  if (shape < 0.5) d = length(p) - r;
  else if (shape < 1.5) d = (abs(p.x) + abs(p.y) - 1.2 * r) * 0.70710678;
  else if (shape < 2.5) { float s = 0.9 * r; d = max(max(-s - p.x, p.y - s), (p.x - p.y) * 0.70710678); }
  else if (shape < 3.5) { float s = 0.88 * r; d = roundBox(p, vec2(s), 0.35 * s); }
  else {
    // A New track: a crisp ring the size of its disc's core, hollowWidth wide inside its edge, at full ink.
    d = length(p) - max(${f(C.trackCoreMin)}, ${f(C.trackCore)} * r);
    float edge = max(1.0, 0.22 * r); d = max(d, -d - edge);
  }
  // The edge, smoothed over a device pixel (an album's over albumEdgePx, but outside a pick).
  float w = mix(shape > 2.5 && shape < 3.5 ? ${f(C.albumEdgePx)} : 1.0, 1.0, hard) / dpr;
  float a = ink.a * clamp(0.5 - d / w, 0.0, 1.0);
  // Distance haze: small on screen, fainter. Albums a step behind, labels and tags a little lighter.
  if (shape < 3.5) a *= clamp(${f(C.haze[0])} + (r - ${f(C.haze[1])}) / ${f(C.haze[2])}, ${f(C.haze[0])}, 1.0) * (shape > 2.5 ? ${f(C.albumInk)} : shape > 0.5 ? ${f(C.edgeKindInk)} : 1.0);
  if (a <= 0.002) discard;
  outColour = vec4(ink.rgb * a, a);
}`;

function compile(gl, type, source) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
}

export class NodeLayer {
    constructor(canvas) {
        this.canvas = canvas; this.ok = false; this.data = new Float32Array(0); this.count = 0;
        this.night = false; this.crisp = 0; // Night sky; how far what a pick leaves out has lost its soft edges, 0 to 1
        let gl = null;
        try { gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true, depth: false, stencil: false }); } catch (_) { gl = null; }
        if (!gl) return;
        try {
            const program = gl.createProgram();
            gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
            gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
            gl.linkProgram(program);
            if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || 'link');
            this.gl = gl; this.program = program;
            this.vao = gl.createVertexArray();
            gl.bindVertexArray(this.vao);
            const corners = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, corners);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
            const at = (name) => gl.getAttribLocation(program, name);
            gl.enableVertexAttribArray(at('corner'));
            gl.vertexAttribPointer(at('corner'), 2, gl.FLOAT, false, 0, 0);
            this.buffer = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
            for (const [name, offset] of [['node', 0], ['colour', 4]]) {
                gl.enableVertexAttribArray(at(name));
                gl.vertexAttribPointer(at(name), 4, gl.FLOAT, false, STRIDE * 4, offset * 4);
                gl.vertexAttribDivisor(at(name), 1);
            }
            gl.bindVertexArray(null);
            this.uView = gl.getUniformLocation(program, 'view');
            this.uDpr = gl.getUniformLocation(program, 'dpr');
            this.uNight = gl.getUniformLocation(program, 'night');
            this.uCrisp = gl.getUniformLocation(program, 'crisp');
            this.ok = true;
        } catch (err) { this.ok = false; this.error = String(err?.message || err); }
    }

    /** The canvas's size: CSS px and device pixels per CSS px. */
    resize(W, H, dpr) {
        this.W = W; this.H = H; this.dpr = dpr;
        this.canvas.width = Math.max(1, Math.round(W * dpr)); this.canvas.height = Math.max(1, Math.round(H * dpr));
        this.canvas.style.width = `${W}px`; this.canvas.style.height = `${H}px`;
    }

    /** Room for `n` nodes this frame; fill `data` from 0, STRIDE floats each, then draw(n). */
    reserve(n) {
        if (this.data.length < n * STRIDE) this.data = new Float32Array(Math.ceil(n * 1.25) * STRIDE);
        return this.data;
    }

    /** Draw the first `n` nodes of `data`, in order (later on top). */
    draw(n) {
        const gl = this.gl;
        if (!this.ok || gl.isContextLost()) return;
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.count = n;
        if (!n) return;
        gl.useProgram(this.program);
        gl.uniform2f(this.uView, this.W, this.H);
        gl.uniform1f(this.uDpr, this.dpr);
        gl.uniform1f(this.uNight, this.night ? 1 : 0);
        gl.uniform1f(this.uCrisp, this.crisp);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, n * STRIDE), gl.DYNAMIC_DRAW);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        gl.bindVertexArray(null);
    }

    /** Nothing drawn (the visualizer takes the map, the map goes). */
    clear() {
        if (!this.ok || !this.count) return;
        const gl = this.gl;
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        this.count = 0;
    }

    destroy() {
        this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
        this.ok = false; this.gl = null;
    }
}
