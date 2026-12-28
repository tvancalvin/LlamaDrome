export const FULLSCREEN_VERTEX_SHADER = `#version 300 es
layout(location = 0) in vec2 aPosition;
out vec2 vUv;
void main() {
  vUv = aPosition * 0.5 + 0.5;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

const FRAGMENT_HEADER = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 fragColor;
uniform float uTime;
uniform float uBass;
uniform float uMid;
uniform float uTreble;
uniform float uEnergy;
uniform float uBeat;
uniform float uAspect;
uniform vec2 uResolution;
uniform sampler2D uWave;
uniform sampler2D uPrev;
uniform sampler2D uScene;

vec3 palette(float t) {
  return 0.5 + 0.5 * cos(6.28318530718 * (t + vec3(0.0, 0.28, 0.58)));
}
`;

export const PLASMA_FRAGMENT_SHADER = `${FRAGMENT_HEADER}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  p.x *= uAspect;
  float wave = texture(uWave, vec2(vUv.x, 0.5)).r * 2.0 - 1.0;
  float t = uTime * (0.26 + 0.34 * uEnergy);

  float warp = sin(p.y * (2.5 + 2.0 * uMid) + t * 1.3 + sin(p.x * 1.7 + t * 0.8) * 1.15);
  float a = sin(p.x * (2.8 + 2.4 * uBass) + t * 0.9 + warp);
  float b = sin((p.x * 0.7 + p.y * 0.95) * (3.4 + 2.8 * uTreble) - t * 1.15 + cos(p.y * 2.0 - t * 0.6));
  float c = sin(length(p * vec2(1.0, 1.15)) * (4.2 + 2.4 * uBeat) - t * 1.7 + a + b);
  float field = a * 1.15 + b * 0.9 + c * 0.75;

  float hue = 0.53 + field * 0.115 + uBass * 0.10 + 0.04 * sin(t * 0.37);
  vec3 col = palette(hue);
  col *= 0.62 + 0.42 * smoothstep(-2.5, 2.2, field);
  col += palette(hue + 0.38) * pow(max(0.0, c), 3.0) * (0.22 + 0.45 * uEnergy);

  float y = (vUv.y - 0.5) * 2.0;
  float waveY = wave * (0.30 + 0.12 * uEnergy);
  float dist = abs(y - waveY);
  float core = smoothstep(0.022, 0.0, dist);
  float halo = smoothstep(0.12, 0.0, dist);
  col += palette(hue + 0.34) * halo * (0.35 + 0.55 * uEnergy);
  col += vec3(1.0, 0.98, 0.88) * core * (0.55 + 0.45 * uEnergy);

  float glow = exp(-length(p * vec2(0.9, 1.2)) * 2.4) * (0.10 * uBass + 0.45 * uBeat);
  col += palette(hue + 0.5) * glow;

  float vig = smoothstep(1.8, 0.25, length(p * vec2(0.82, 1.08)));
  col *= 0.70 + 0.36 * vig;
  col = pow(max(col, 0.0), vec3(0.88));
  fragColor = vec4(col, 1.0);
}
`;

export const TUNNEL_FRAGMENT_SHADER = `${FRAGMENT_HEADER}
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  p.x *= uAspect;
  p.y += 0.025 * sin(uTime * 0.55);
  float r = max(length(p), 0.001);
  float a = atan(p.y, p.x);
  float depth = 1.0 / (r + 0.09);
  float t = uTime * (0.62 + 0.72 * uEnergy);
  float twist = a + depth * (0.14 + 0.07 * uBass) + sin(t * 0.35 + depth * 0.6) * 0.08;
  float wave = texture(uWave, vec2(vUv.x, 0.5)).r * 2.0 - 1.0;

  float bands = depth * (6.2 + 2.6 * uBass) - t * 3.4 + sin(twist * 7.0 + t * 0.4) * 0.9;
  float rings = 0.5 + 0.5 * sin(bands + wave * 1.1);
  float spokes = 0.5 + 0.5 * sin(twist * (12.0 + 5.0 * uEnergy) + depth * 0.55 + t * 0.8);
  float cell = smoothstep(0.25, 0.78, rings * 0.72 + spokes * 0.48);

  float hue = 0.55 + 0.10 * atan(p.y, p.x) / 3.14159265 + 0.08 * uBass
    + 0.05 * sin(depth * 0.45 - t * 0.7) + 0.04 * uBeat;
  vec3 col = palette(hue) * (0.12 + 0.88 * cell) * (0.72 + 0.46 * uEnergy);

  float edge = abs(rings - 0.52);
  col += palette(hue + 0.33) * smoothstep(0.16, 0.0, edge) * 0.25 * (0.4 + uEnergy);

  float centerLight = pow(max(0.0, 1.0 - r * 2.4), 4.0);
  col += vec3(1.0, 0.93, 0.72) * centerLight * (0.7 + 0.55 * uBeat + 0.25 * uBass);
  col += palette(hue + 0.45) * exp(-r * 2.1) * (0.16 * uBass + 0.35 * uBeat);

  float vig = smoothstep(0.02, 0.22, r) * (0.72 + 0.28 * smoothstep(1.75, 0.55, r));
  col *= 0.66 + 0.34 * vig;
  col *= 0.96 + 0.04 * sin(uTime * 21.0 + depth * 3.0);
  col = pow(max(col, 0.0), vec3(0.9));
  fragColor = vec4(col, 1.0);
}
`;

export const MILK_UPDATE_FRAGMENT_SHADER = `${FRAGMENT_HEADER}
void main() {
  float aspect = uResolution.x / max(uResolution.y, 1.0);
  vec2 uv = vUv;
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
  float r = length(p);
  float a = atan(p.y, p.x);
  float wave = texture(uWave, vec2(fract(uv.x + uTime * 0.012), 0.5)).r * 2.0 - 1.0;

  /* MilkDrop-style feedback: swirl, zoom, and waveform ripples bend the last frame. */
  float zoom = 0.992 - 0.014 * uBass - 0.012 * uBeat + 0.006 * sin(uTime * 0.21);
  float swirl = 0.018 + 0.048 * uEnergy + 0.040 * uBass;
  a += swirl * (0.25 + 0.95 * r) + 0.020 * sin(uTime * 0.33 + r * 4.0);
  r *= zoom;
  r += 0.016 * wave * (0.35 + 0.65 * uEnergy) * smoothstep(0.03, 0.35, r);
  vec2 warped = vec2(cos(a), sin(a)) * r;
  vec2 sampleUv = warped / vec2(aspect, 1.0) + 0.5;
  sampleUv = 0.5 + (sampleUv - 0.5) * (1.0 - 0.014 * uBeat);

  vec3 col = texture(uPrev, clamp(sampleUv, 0.001, 0.999)).rgb;
  vec2 edge = min(sampleUv, 1.0 - sampleUv);
  float borderFade = smoothstep(0.0, 0.12, min(edge.x, edge.y));
  col *= (0.895 + 0.03 * uEnergy + 0.012 * sin(uTime * 1.7)) * (0.3 + 0.7 * borderFade);

  float hue = uTime * 0.045 + uv.x * 0.32 + uv.y * 0.12 + uBass * 0.16;
  float y = (uv.y - 0.5) * 2.0;
  float waveY = wave * (0.30 + 0.10 * uEnergy);
  float dist = abs(y - waveY);
  float line = smoothstep(0.030, 0.0, dist);
  float halo = smoothstep(0.12, 0.0, dist);
  float paintLevel = 0.055 + 0.115 * uEnergy;

  vec3 paint = palette(hue + 0.45 * sin(uv.x * 5.0 + uTime * 0.25)) * line * paintLevel;
  paint += palette(hue + 0.22) * halo * 0.20 * paintLevel;
  paint += vec3(1.0, 0.95, 0.80) * smoothstep(0.007, 0.0, dist) * (0.06 + 0.12 * uEnergy);

  /* A second, finer ribbon mirrors the waveform for layered feedback. */
  float wave2 = texture(uWave, vec2(fract(uv.x - uTime * 0.018 + 0.37), 0.5)).r * 2.0 - 1.0;
  float dist2 = abs(y + wave2 * (0.42 + 0.15 * uMid));
  paint += palette(hue + 0.65) * smoothstep(0.014, 0.0, dist2) * (0.035 + 0.085 * uTreble);

  float glow = exp(-length(p) * 2.8) * (0.02 + 0.05 * uBass + 0.16 * uBeat);
  paint += palette(hue + 0.55) * glow;
  float sideGlow = exp(-length(p - vec2(0.55 * sin(uTime * 0.27), 0.20 * cos(uTime * 0.22))) * 4.0) * 0.08 * uTreble;
  paint += palette(hue + 0.8) * sideGlow;

  col += paint;
  col = clamp(col, 0.0, 1.0);
  fragColor = vec4(col, 1.0);
}
`;

export const MILK_DISPLAY_FRAGMENT_SHADER = `${FRAGMENT_HEADER}
void main() {
  vec2 c = vUv - 0.5;
  float ca = 0.0014 + 0.0022 * uBeat;
  vec3 col;
  col.r = texture(uScene, vUv + c * ca).r;
  col.g = texture(uScene, vUv).g;
  col.b = texture(uScene, vUv - c * ca).b;
  col = col * vec3(1.06, 1.02, 1.08);
  float vig = smoothstep(0.95, 0.28, length(c * vec2(1.35, 1.2)));
  col *= 0.50 + 0.58 * vig;
  col = pow(max(col, 0.0), vec3(0.9));
  fragColor = vec4(col, 1.0);
}
`;
