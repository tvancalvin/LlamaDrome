import type { VisualizerFrame } from '../../types';
import type { VisualizerDynamics, VisualizerRenderer } from '../../lib/visualizer';
import { VIS_WAVE_POINTS } from '../../lib/visualizer';
import { clamp } from '../../lib/format';
import {
  FULLSCREEN_VERTEX_SHADER,
  MILK_DISPLAY_FRAGMENT_SHADER,
  MILK_UPDATE_FRAGMENT_SHADER,
  PLASMA_FRAGMENT_SHADER,
  TUNNEL_FRAGMENT_SHADER,
} from './shaders';

export type RendererWebGLMode = 'plasma' | 'tunnel' | 'milk';

const UNIFORM_NAMES = [
  'uTime',
  'uBass',
  'uMid',
  'uTreble',
  'uEnergy',
  'uBeat',
  'uAspect',
  'uResolution',
  'uWave',
  'uPrev',
  'uScene',
] as const;

type UniformName = (typeof UNIFORM_NAMES)[number];
type UniformMap = Record<UniformName, WebGLUniformLocation | null>;

function compileShader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn('Visualizer shader failed to compile:', gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function createProgram(gl: WebGL2RenderingContext, fragmentSource: string): WebGLProgram | null {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, FULLSCREEN_VERTEX_SHADER);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  if (!vertex || !fragment) {
    if (vertex) gl.deleteShader(vertex);
    if (fragment) gl.deleteShader(fragment);
    return null;
  }
  const program = gl.createProgram();
  if (!program) {
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    return null;
  }
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Visualizer shader failed to link:', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  return program;
}

function getUniforms(gl: WebGL2RenderingContext, program: WebGLProgram): UniformMap {
  const map = {} as UniformMap;
  for (const name of UNIFORM_NAMES) map[name] = gl.getUniformLocation(program, name);
  return map;
}

function setFloat(gl: WebGL2RenderingContext, uniforms: UniformMap, name: UniformName, value: number) {
  const location = uniforms[name];
  if (location) gl.uniform1f(location, value);
}

function setVec2(gl: WebGL2RenderingContext, uniforms: UniformMap, name: UniformName, x: number, y: number) {
  const location = uniforms[name];
  if (location) gl.uniform2f(location, x, y);
}

function setSampler(gl: WebGL2RenderingContext, uniforms: UniformMap, name: UniformName, unit: number) {
  const location = uniforms[name];
  if (location) gl.uniform1i(location, unit);
}

function applyCommon(
  gl: WebGL2RenderingContext,
  uniforms: UniformMap,
  dynamics: VisualizerDynamics,
  time: number,
  aspect: number,
) {
  setFloat(gl, uniforms, 'uTime', time);
  setFloat(gl, uniforms, 'uBass', dynamics.bass);
  setFloat(gl, uniforms, 'uMid', dynamics.mid);
  setFloat(gl, uniforms, 'uTreble', dynamics.treble);
  setFloat(gl, uniforms, 'uEnergy', dynamics.energy);
  setFloat(gl, uniforms, 'uBeat', dynamics.beat);
  setFloat(gl, uniforms, 'uAspect', aspect);
}

export function createWebGLRenderer(canvas: HTMLCanvasElement, mode: RendererWebGLMode): VisualizerRenderer | null {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;

  const vao = gl.createVertexArray();
  const buffer = gl.createBuffer();
  const waveTexture = gl.createTexture();
  if (!vao || !buffer || !waveTexture) {
    if (vao) gl.deleteVertexArray(vao);
    if (buffer) gl.deleteBuffer(buffer);
    if (waveTexture) gl.deleteTexture(waveTexture);
    return null;
  }

  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  gl.disable(gl.DEPTH_TEST);
  gl.disable(gl.BLEND);

  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.bindTexture(gl.TEXTURE_2D, waveTexture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const initialWave = new Uint8Array(VIS_WAVE_POINTS * 4);
  for (let i = 0; i < VIS_WAVE_POINTS; i += 1) {
    initialWave[i * 4] = 128;
    initialWave[i * 4 + 3] = 255;
  }
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, VIS_WAVE_POINTS, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, initialWave);

  const waveBytes = new Uint8Array(VIS_WAVE_POINTS * 4);
  let lastFrame: VisualizerFrame | null = null;

  const uploadWave = (frame: VisualizerFrame) => {
    const wave = frame.wave;
    for (let i = 0; i < VIS_WAVE_POINTS; i += 1) {
      let value = 0;
      if (wave.length) {
        const index = Math.min(wave.length - 1, Math.floor((i / VIS_WAVE_POINTS) * wave.length));
        value = Number.isFinite(wave[index]) ? clamp(wave[index], -1, 1) : 0;
      }
      waveBytes[i * 4] = Math.round((value * 0.5 + 0.5) * 255);
      waveBytes[i * 4 + 1] = 0;
      waveBytes[i * 4 + 2] = 0;
      waveBytes[i * 4 + 3] = 255;
    }
    gl.bindTexture(gl.TEXTURE_2D, waveTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, VIS_WAVE_POINTS, 1, gl.RGBA, gl.UNSIGNED_BYTE, waveBytes);
  };

  const syncSize = () => {
    const cssWidth = Math.max(1, canvas.clientWidth);
    const cssHeight = Math.max(1, canvas.clientHeight);
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(cssWidth * dpr));
    const height = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    return { width, height };
  };

  const drawFullscreen = () => {
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  };

  const resources: Array<{ dispose: () => void }> = [];
  const addShaderResources = (program: WebGLProgram | null): WebGLProgram | null => {
    if (program) resources.push({ dispose: () => gl.deleteProgram(program) });
    return program;
  };

  let singleProgram: WebGLProgram | null = null;
  let singleUniforms: UniformMap | null = null;
  let updateProgram: WebGLProgram | null = null;
  let updateUniforms: UniformMap | null = null;
  let displayProgram: WebGLProgram | null = null;
  let displayUniforms: UniformMap | null = null;

  interface Target {
    fbo: WebGLFramebuffer;
    texture: WebGLTexture;
  }
  let targets: Target[] = [];
  let targetWidth = 0;
  let targetHeight = 0;
  let previous = 0;

  const destroyTargets = () => {
    for (const target of targets) {
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.texture);
    }
    targets = [];
    targetWidth = 0;
    targetHeight = 0;
    previous = 0;
  };

  const makeTarget = (width: number, height: number): Target | null => {
    const texture = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!texture || !fbo) {
      if (texture) gl.deleteTexture(texture);
      if (fbo) gl.deleteFramebuffer(fbo);
      return null;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!complete) {
      console.warn('Visualizer feedback buffer is not complete.');
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(texture);
      return null;
    }
    return { fbo, texture };
  };

  const ensureTargets = (width: number, height: number): boolean => {
    const scale = Math.min(1, 1280 / Math.max(width, height));
    const nextWidth = Math.max(1, Math.round(width * scale));
    const nextHeight = Math.max(1, Math.round(height * scale));
    if (targets.length === 2 && nextWidth === targetWidth && nextHeight === targetHeight) return true;
    destroyTargets();
    const a = makeTarget(nextWidth, nextHeight);
    const b = makeTarget(nextWidth, nextHeight);
    if (!a || !b) {
      if (a) {
        gl.deleteFramebuffer(a.fbo);
        gl.deleteTexture(a.texture);
      }
      if (b) {
        gl.deleteFramebuffer(b.fbo);
        gl.deleteTexture(b.texture);
      }
      return false;
    }
    targets = [a, b];
    targetWidth = nextWidth;
    targetHeight = nextHeight;
    previous = 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  };

  if (mode === 'milk') {
    updateProgram = addShaderResources(createProgram(gl, MILK_UPDATE_FRAGMENT_SHADER));
    displayProgram = addShaderResources(createProgram(gl, MILK_DISPLAY_FRAGMENT_SHADER));
    if (!updateProgram || !displayProgram) {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buffer);
      gl.deleteTexture(waveTexture);
      for (const resource of resources) resource.dispose();
      return null;
    }
    updateUniforms = getUniforms(gl, updateProgram);
    displayUniforms = getUniforms(gl, displayProgram);
  } else {
    singleProgram = addShaderResources(
      createProgram(gl, mode === 'plasma' ? PLASMA_FRAGMENT_SHADER : TUNNEL_FRAGMENT_SHADER),
    );
    if (!singleProgram) {
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buffer);
      gl.deleteTexture(waveTexture);
      for (const resource of resources) resource.dispose();
      return null;
    }
    singleUniforms = getUniforms(gl, singleProgram);
  }

  const drawSingle = (frame: VisualizerFrame, dynamics: VisualizerDynamics, time: number, _dt: number) => {
    const { width, height } = syncSize();
    if (frame !== lastFrame) {
      uploadWave(frame);
      lastFrame = frame;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(singleProgram);
    applyCommon(gl, singleUniforms as UniformMap, dynamics, time, width / height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, waveTexture);
    setSampler(gl, singleUniforms as UniformMap, 'uWave', 0);
    drawFullscreen();
  };

  const drawMilk = (frame: VisualizerFrame, dynamics: VisualizerDynamics, time: number, _dt: number) => {
    const { width, height } = syncSize();
    if (frame !== lastFrame) {
      uploadWave(frame);
      lastFrame = frame;
    }
    if (!ensureTargets(width, height)) return;
    const prev = targets[previous];
    const next = targets[1 - previous];

    gl.bindFramebuffer(gl.FRAMEBUFFER, next.fbo);
    gl.viewport(0, 0, targetWidth, targetHeight);
    gl.useProgram(updateProgram);
    applyCommon(gl, updateUniforms as UniformMap, dynamics, time, targetWidth / targetHeight);
    setVec2(gl, updateUniforms as UniformMap, 'uResolution', targetWidth, targetHeight);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, prev.texture);
    setSampler(gl, updateUniforms as UniformMap, 'uPrev', 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, waveTexture);
    setSampler(gl, updateUniforms as UniformMap, 'uWave', 1);
    drawFullscreen();
    previous = 1 - previous;

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.useProgram(displayProgram);
    applyCommon(gl, displayUniforms as UniformMap, dynamics, time, width / height);
    setVec2(gl, displayUniforms as UniformMap, 'uResolution', width, height);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, targets[previous].texture);
    setSampler(gl, displayUniforms as UniformMap, 'uScene', 0);
    drawFullscreen();
  };

  return {
    draw: mode === 'milk' ? drawMilk : drawSingle,
    dispose: () => {
      destroyTargets();
      for (const resource of resources) resource.dispose();
      gl.deleteVertexArray(vao);
      gl.deleteBuffer(buffer);
      gl.deleteTexture(waveTexture);
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    },
  };
}
