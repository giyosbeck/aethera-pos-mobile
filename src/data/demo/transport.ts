import type { Transport } from '../http';
import { createEngine, type Engine } from './engine';

/** A short wait so the demo feels like a network (spinners, disabled buttons) without being slow. */
const DEMO_LATENCY_MS = 120;

let engine: Engine | null = null;

/** The demo's one in-memory restaurant: shared by every screen until the app is closed. */
function demoEngine(): Engine {
  engine = engine ?? createEngine();
  return engine;
}

export function createDemoTransport(): Transport {
  return (req) =>
    new Promise((resolve) => {
      setTimeout(() => resolve(demoEngine().handle(req)), DEMO_LATENCY_MS);
    });
}
