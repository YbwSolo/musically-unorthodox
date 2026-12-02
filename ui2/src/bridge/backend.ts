import type { Call, EngineEvents } from './protocol'
import { createMockBackend } from './mock'

// The one doorway to the engine. Inside the plugin it is the object JUCE puts on the page; in a plain browser
// (development, and the automated browser check) it is a stand-in that behaves like a session with a beat playing.
export interface Backend {
  kind: 'plugin' | 'mock'
  call(c: Call): void
  on<K extends keyof EngineEvents>(event: K, fn: (payload: EngineEvents[K]) => void): () => void
}

interface JuceBackend {
  addEventListener(id: string, fn: (payload: unknown) => void): [string, number]
  removeEventListener(token: [string, number]): void
  emitEvent(id: string, payload: unknown): void
}

declare global {
  interface Window { __JUCE__?: { backend?: JuceBackend } }
}

export function connect(): Backend {
  const juce = window.__JUCE__?.backend
  if (!juce) return createMockBackend(new URLSearchParams(location.search).get('mock') ?? 'play')
  return {
    kind: 'plugin',
    call: (c) => juce.emitEvent('mu:call', c),
    on: (event, fn) => {
      const token = juce.addEventListener(event, fn as (p: unknown) => void)
      return () => juce.removeEventListener(token)
    },
  }
}
