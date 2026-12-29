import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { VisualizerFrame } from '../../types';
import {
  EMPTY_VISUALIZER_FRAME,
  VISUALIZER_MODES,
  createVisualizerDynamics,
  type VisualizerMode,
  type VisualizerRenderer,
} from '../../lib/visualizer';
import { create2DRenderer } from './render2d';
import { createWebGLRenderer } from './renderWebGL';

interface VisualizerCanvasProps {
  mode: VisualizerMode;
  frameRef: RefObject<VisualizerFrame | null>;
}

const MODE_UNAVAILABLE = 'This visualizer mode could not start on this display. Pick another mode.';

export function VisualizerCanvas({ mode, frameRef }: VisualizerCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState<string | null>(null);
  const info = VISUALIZER_MODES.find((item) => item.id === mode) ?? VISUALIZER_MODES[0];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    setError(null);

    let cancelled = false;
    let cleanup: (() => void) | undefined;

    const startLoop = (renderer: VisualizerRenderer) => {
      const dynamics = createVisualizerDynamics();
      let lastFrame: VisualizerFrame | null = null;
      let raf = 0;
      let last = 0;
      let elapsed = 0;
      let running = false;

      const stop = () => {
        running = false;
        window.cancelAnimationFrame(raf);
      };

      const draw = (now: number) => {
        if (!running) return;
        if (document.visibilityState === 'hidden') {
          stop();
          return;
        }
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
        raf = window.requestAnimationFrame(draw);
      };

      const start = () => {
        if (running || document.visibilityState === 'hidden') return;
        running = true;
        last = performance.now();
        raf = window.requestAnimationFrame(draw);
      };

      const onVisibilityChange = () => {
        if (document.visibilityState === 'hidden') stop();
        else start();
      };

      document.addEventListener('visibilitychange', onVisibilityChange);
      start();

      cleanup = () => {
        stop();
        document.removeEventListener('visibilitychange', onVisibilityChange);
        renderer.dispose();
      };
    };

    const setup = async () => {
      let renderer: VisualizerRenderer | null = null;
      try {
        if (mode === 'dancer') {
          /* Keep the clip data and Dancer renderer out of the other windows' startup bundle. */
          const [{ createDancerRenderer }, { DANCER_CLIPS }] = await Promise.all([
            import('./renderDancer'),
            import('../../lib/dancer'),
          ]);
          if (cancelled) return;
          if (DANCER_CLIPS.length === 0) {
            setError('No Trancer clips are bundled. Run the clip preprocessing tool, then rebuild the app.');
            return;
          }
          renderer = createDancerRenderer(canvas, DANCER_CLIPS);
        } else if (info.kind === 'webgl' && (mode === 'plasma' || mode === 'tunnel' || mode === 'milk')) {
          renderer = createWebGLRenderer(canvas, mode);
        } else {
          renderer = create2DRenderer(
            canvas,
            mode === 'oscilloscope' || mode === 'vu' ? mode : 'spectrum',
          );
        }
      } catch (loadError) {
        console.warn('Visualizer mode failed to load:', loadError);
        if (!cancelled) setError(MODE_UNAVAILABLE);
        return;
      }

      if (cancelled) {
        renderer?.dispose();
        return;
      }
      if (!renderer) {
        setError(MODE_UNAVAILABLE);
        return;
      }
      startLoop(renderer);
    };

    void setup();

    return () => {
      cancelled = true;
      cleanup?.();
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
