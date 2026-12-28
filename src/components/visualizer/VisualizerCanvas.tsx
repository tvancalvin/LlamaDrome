import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { VisualizerFrame } from '../../types';
import {
  EMPTY_VISUALIZER_FRAME,
  VISUALIZER_MODES,
  createVisualizerDynamics,
  type VisualizerMode,
} from '../../lib/visualizer';
import { create2DRenderer } from './render2d';
import { createWebGLRenderer } from './renderWebGL';

interface VisualizerCanvasProps {
  mode: VisualizerMode;
  frameRef: RefObject<VisualizerFrame | null>;
}

export function VisualizerCanvas({ mode, frameRef }: VisualizerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);
  const info = VISUALIZER_MODES.find((item) => item.id === mode) ?? VISUALIZER_MODES[0];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    setError(null);

    const renderer =
      info.kind === 'webgl' && (mode === 'plasma' || mode === 'tunnel' || mode === 'milk')
        ? createWebGLRenderer(canvas, mode)
        : create2DRenderer(canvas, mode === 'oscilloscope' || mode === 'peak' ? mode : 'spectrum');

    if (!renderer) {
      setError('This WebGL mode is not available on this display. Pick another mode.');
      return undefined;
    }

    const dynamics = createVisualizerDynamics();
    let lastFrame: VisualizerFrame | null = null;
    let raf = 0;
    let last = performance.now();
    let elapsed = 0;

    const draw = (now: number) => {
      raf = window.requestAnimationFrame(draw);
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      elapsed += dt;
      const frame = frameRef.current ?? EMPTY_VISUALIZER_FRAME;
      if (frame !== lastFrame) {
        lastFrame = frame;
        dynamics.push(frame, now);
      }
      dynamics.tick(dt);
      renderer.draw(frame, dynamics, elapsed, dt);
    };

    raf = window.requestAnimationFrame(draw);
    return () => {
      window.cancelAnimationFrame(raf);
      renderer.dispose();
    };
  }, [frameRef, info.kind, mode]);

  return (
    <>
      <canvas
        key={mode}
        ref={canvasRef}
        className="visualizer-canvas"
        role="img"
        aria-label={`${info.name} visualization`}
      />
      {error && (
        <div className="visualizer-error" role="status">
          {error}
        </div>
      )}
    </>
  );
}
