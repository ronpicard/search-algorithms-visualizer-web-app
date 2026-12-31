// GLSL for the field. World units are cells; y is up; z grows with the row.
const HEAD = `#version 300 es
precision highp float;
uniform mat4 uVP; uniform vec2 uGrid; uniform float uTime;
`;
const LIGHT = `
uniform sampler2D uGlow, uHeight;
const float PAD = 3.0;
vec2 uvOf(vec2 xz) { return (xz + uGrid * .5 + PAD) / (uGrid + 2. * PAD); }
vec3 lin(vec3 c) { return c * c * (c * .305 + .682) + c * .0125; }
vec3 show(vec3 c) { c = c / (1. + .22 * max(max(c.r, c.g), c.b)); return pow(max(c, 0.), vec3(1. / 2.2)); }
`;

export const CELLS = {
  vs: HEAD + `
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor;
layout(location=2) in vec4 a0; layout(location=3) in vec4 a1; layout(location=4) in vec4 a2; layout(location=5) in vec4 a3;
out vec3 vW, vN; out vec2 vL; flat out vec4 v0, v1, v2, v3; flat out float vTop;
void main() {
  float c = float(gl_InstanceID % int(uGrid.x)), r = float(gl_InstanceID / int(uGrid.x));
  vec3 p = vec3(aPos.x * .95, mix(-.55, a0.x, aPos.y), aPos.z * .95);
  vL = aPos.xz; vN = aNor; v0 = a0; v1 = a1; v2 = a2; v3 = a3; vTop = a0.x;
  p.xz += vec2(c, r) - uGrid * .5 + .5;
  vW = p; gl_Position = uVP * vec4(p, 1.);
}`,
  fs: HEAD + LIGHT + `
in vec3 vW, vN; in vec2 vL; flat in vec4 v0, v1, v2, v3; flat in float vTop; out vec4 o;
float H(vec2 xz) { return texture(uHeight, uvOf(xz)).r * 1.6; }
float line(float d, float w) { float a = fwidth(d); return 1. - smoothstep(w - a, w + a, abs(d)); }
void main() {
  float vis = v0.y, front = v0.z, flash = v0.w, side = v1.w, wall = v2.x, level = v2.y, prune = v2.z, scan = v2.w;
  vec3 hue = lin(v1.rgb);
  vec3 ground = mix(vec3(.0085, .0105, .0145), vec3(.030, .037, .050), level);
  vec3 base = mix(ground, vec3(.115, .135, .175), wall);
  bool top = vN.y > .5;
  // key light from the back left: march the height field toward it
  vec2 toL = vec2(-.62, -.5);
  float lit = 1.;
  for (int i = 1; i <= 5; i++) { float k = float(i) * .2; lit = min(lit, 1. - smoothstep(-.02, .16, H(vW.xz + vN.xz * .1 + toL * k) - vW.y - k)); }
  float nl = max(dot(vN, normalize(vec3(-.5, .8, .42))), 0.);
  vec3 near = texture(uGlow, uvOf(vW.xz + vN.xz * .62)).rgb;
  vec3 c;
  if (top) {
    float occ = 0.;
    occ += max(H(vW.xz + vec2(.5, 0)) - vW.y, 0.) + max(H(vW.xz - vec2(.5, 0)) - vW.y, 0.) + max(H(vW.xz + vec2(0, .5)) - vW.y, 0.) + max(H(vW.xz - vec2(0, .5)) - vW.y, 0.);
    float ao = 1. - .42 * clamp(occ, 0., 1.5);
    float e = .5 - max(abs(vL.x), abs(vL.y));
    float rimL = (1. - smoothstep(0., .07, min(vL.x, vL.y) + .5)), rimD = (1. - smoothstep(0., .08, .5 - max(vL.x, vL.y)));
    c = base * (.35 + 1.15 * nl * mix(.35, 1., lit)) * ao;
    c += base * rimL * 1.1 * lit - c * rimD * .4;
    float glass = .62 + .3 * smoothstep(0., .4, e) + .25 * rimL;
    vec3 fill = hue * 1.18 * glass * mix(1., ao, .55) * mix(.8, 1., lit);
    // searches from the goal carry a hatch as well as their own ramp
    float hatch = smoothstep(.35, .65, abs(fract((vL.x + vL.y) * 2.5) - .5) * 2.);
    fill *= mix(1., mix(.62, 1.06, hatch), side);
    c = mix(c, fill, vis * (1. - wall));
    // terrain mark: one chevron for hills, two for peaks
    if (level > .2 && wall < .5) {
      float y = vL.y - abs(vL.x) * .62 + .1;
      float m = (level > .75 ? max(line(y - .11, .026), line(y + .11, .026)) : line(y, .026)) * step(abs(vL.x), .22);
      c = mix(c, mix(vec3(.12, .145, .19), hue * .28, vis), m * .85);
    }
    float ring = smoothstep(.035, .055, e) * (1. - smoothstep(.125, .15, e));
    vec3 edge = mix(hue, vec3(1.), .5) * (1.15 + .2 * sin(uTime * 4. - (vW.x + vW.z) * .7));
    c = mix(c, mix(hue * .2 + ground, edge, ring), front * (1. - wall));
    float dotm = 1. - smoothstep(.10, .15, length(vL));
    c = mix(c, hue * .85, dotm * scan * (1. - vis) * (1. - front));
    float cross_ = max(line(vL.x - vL.y, .035), line(vL.x + vL.y, .035)) * step(max(abs(vL.x), abs(vL.y)), .2);
    c = mix(c, mix(ground + hue * .07, vec3(.62, .24, .17), cross_), prune * (1. - wall));
    c += (hue * .7 + .28) * flash * (1. - wall);
    c += near * (.10 + .10 * wall);
    c = mix(c, vec3(1.), v3.y * (1. - smoothstep(.05, .09, abs(e - .07))) * .9);
  } else {
    float deep = clamp((vW.y + .55) / (vTop + .55), 0., 1.), rise = clamp(vW.y / max(vTop, .05), 0., 1.);
    c = base * (.25 + 1.0 * nl) * mix(.35, 1., deep);
    c += near * (.55 + .5 * wall) * (1. - .62 * rise) * smoothstep(-.4, .1, vW.y);
    c += hue * (vis * .34 + front * .2 + flash * .5) * (1. - wall) * mix(.25, 1., deep);
  }
  o = vec4(show(c * v3.x + vec3(.0022, .0026, .0032) * (1. - v3.x)), 1.);
}` };

export const GROUND = {
  vs: HEAD + `layout(location=0) in vec3 aPos; out vec2 vP;
void main() { vP = aPos.xz * (uGrid + 40.); gl_Position = uVP * vec4(vP.x, -.56, vP.y, 1.); }`,
  fs: HEAD + LIGHT + `in vec2 vP; out vec4 o;
void main() {
  vec2 q = max(abs(vP) - uGrid * .5, 0.); float d = length(q);
  vec3 c = vec3(.0022, .0026, .0032) + texture(uGlow, uvOf(vP)).rgb * .5 * exp(-d * .9);
  o = vec4(show(c), 1.);
}` };

export const RIBBON = {
  vs: HEAD + `layout(location=0) in vec3 aPos; layout(location=1) in vec4 aDir; uniform float uWidth; out vec2 vS;
void main() { vec3 p = aPos; p.xz += aDir.xy * aDir.z * uWidth; vS = vec2(aDir.w, aDir.z); gl_Position = uVP * vec4(p, 1.); }`,
  fs: HEAD + `in vec2 vS; uniform float uHead, uWalked, uAlpha, uHalo, uMotion; uniform vec3 uTint; out vec4 o;
void main() {
  if (vS.x > uHead) discard;
  float a = abs(vS.y), old = 1. - smoothstep(uWalked - .2, uWalked, vS.x), tip = exp(-(uHead - vS.x) * .8);
  if (uHalo > .5) { float g = pow(1. - a, 2.2) * (.34 + .5 * tip) * mix(1., .25, old) * uAlpha; o = vec4(uTint * g, 0.); return; }
  float w = fwidth(a), body = 1. - smoothstep(1. - w, 1., a), core = 1. - smoothstep(.62 - w, .62 + w, a);
  float beat = smoothstep(.0, .25, abs(fract(vS.x * .42 - uTime * .9 * uMotion + vS.y * vS.y * .06) - .5));
  vec3 c = mix(vec3(.015, .02, .02), mix(vec3(.72, .95, .82), vec3(1.), beat), core);
  c = mix(c, c * .42, old);
  o = vec4(c, 1.) * body * uAlpha;
}` };

export const TREE = {
  vs: HEAD + `layout(location=0) in vec3 aPos; layout(location=1) in vec4 aSeg; layout(location=2) in vec4 aCol; out vec2 vQ; out float vL; out vec4 vC;
void main() {
  vec2 d = aSeg.zw - aSeg.xy; float L = max(length(d), 1e-4); d /= L; float w = .055 + .05 * aCol.a;
  vec2 q = vec2(mix(-w, L + w, aPos.x + .5), aPos.z * 2. * w); vQ = vec2(q.x, q.y) / w; vL = L / w; vC = aCol;
  vec2 p = aSeg.xy + d * q.x + vec2(-d.y, d.x) * q.y;
  gl_Position = uVP * vec4(p.x, .06 + .02 * aCol.a, p.y, 1.);
}`,
  fs: HEAD + `in vec2 vQ; in float vL; in vec4 vC; out vec4 o;
void main() { float d = length(vec2(vQ.x - clamp(vQ.x, 0., vL), vQ.y)), w = fwidth(d); float a = 1. - smoothstep(1. - w, 1., d); o = vec4(mix(vC.rgb, vec3(1.), vC.a * .6), 1.) * a; }` };

export const ORB = {
  vs: HEAD + `layout(location=0) in vec3 aPos; layout(location=1) in vec4 aC; layout(location=2) in vec4 aK; uniform vec3 uRight, uUp, uEye; out vec2 vQ; flat out vec4 vK;
void main() { vQ = aPos.xz * 2.; vK = aK; vec3 p = aC.xyz + (uRight * vQ.x + uUp * vQ.y) * aC.w; p += normalize(uEye - p) * aC.w; gl_Position = uVP * vec4(p, 1.); }`,
  fs: HEAD + `in vec2 vQ; flat in vec4 vK; out vec4 o;
void main() {
  float r = length(vQ); if (r > 1.) discard;
  if (vK.a < 1.5) { float g = pow(1. - r, 2.4) * vK.a; o = vec4(vK.rgb * g, 0.); return; }
  vec3 n = vec3(vQ, sqrt(1. - r * r)); float d = max(dot(n, normalize(vec3(-.45, .7, .6))), 0.), f = pow(1. - n.z, 2.);
  float a = 1. - smoothstep(1. - fwidth(r) * 1.5, 1., r);
  o = vec4(vK.rgb * (.45 + .6 * d) + pow(d, 24.) * .7 + vK.rgb * f * .4, 1.) * a;
}` };

export const MESH = {
  vs: HEAD + `layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNor; uniform vec4 uAt; uniform vec3 uScale; out vec3 vN; out float vY;
void main() { float c = cos(uAt.w), s = sin(uAt.w); mat3 R = mat3(c, 0, -s, 0, 1, 0, s, 0, c); vN = R * aNor; vY = aPos.y; gl_Position = uVP * vec4(uAt.xyz + R * (aPos * uScale), 1.); }`,
  fs: HEAD + `in vec3 vN; in float vY; uniform vec3 uTint; out vec4 o;
void main() { vec3 n = normalize(vN); float d = max(dot(n, normalize(vec3(-.5, .8, .42))), 0.); o = vec4(uTint * (.42 + .75 * d) + pow(d, 12.) * .25, 1.); }` };
