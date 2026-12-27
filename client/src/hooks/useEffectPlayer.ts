import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EffectName } from '@zauberbuch/shared';
import { SAMPLE_RATE, renderEffect } from '../lib/soundfx';

/** Geräusch, das abgespielt werden soll: eingebaut oder eigene Datei */
export type EffectSource = { effect?: EffectName; soundId?: string };

/** So lange wartet ein Geräusch darauf, dass der Browser Ton erlaubt; danach käme es unpassend spät */
const PATIENCE_MS = 15_000;
const MAX_AT_ONCE = 8;

/**
 * Kurze Geräusche abspielen, mehrere gleichzeitig und unabhängig von der Musik. Browser erlauben Ton erst nach einem
 * Klick auf der Seite: bis dahin ist `blocked` gesetzt, sobald etwas zu hören sein sollte, und `unlock` holt es nach.
 */
export function useEffectPlayer(urlOf: (soundId: string) => string) {
  const [blocked, setBlocked] = useState(false);
  const [last, setLast] = useState('');
  const url = useRef(urlOf);
  url.current = urlOf;
  const ctx = useRef<AudioContext | null>(null);
  const buffers = useRef(new Map<string, Promise<AudioBuffer>>());
  const running = useRef<{ node: AudioBufferSourceNode; gain: GainNode }[]>([]);
  const waiting = useRef<{ source: EffectSource; volume: number; at: number } | null>(null);
  // „Anhalten“ gilt auch für Geräusche, die gerade noch laden
  const generation = useRef(0);

  const context = () => (ctx.current ??= new AudioContext());

  const load = useCallback((source: EffectSource) => {
    const key = source.effect ?? source.soundId ?? '';
    let b = buffers.current.get(key);
    if (!b) {
      b = (async () => {
        if (source.effect) {
          const data = renderEffect(source.effect);
          const buf = context().createBuffer(1, data.length, SAMPLE_RATE);
          buf.getChannelData(0).set(data);
          return buf;
        }
        const r = await fetch(url.current(source.soundId!), { credentials: 'same-origin' });
        if (!r.ok) throw new Error(String(r.status));
        return context().decodeAudioData(await r.arrayBuffer());
      })();
      buffers.current.set(key, b);
      b.catch(() => buffers.current.delete(key));
    }
    return b;
  }, []);

  const start = useCallback(
    async (source: EffectSource, volume: number) => {
      const gen = generation.current;
      const buf = await load(source);
      const c = ctx.current;
      if (!c || gen !== generation.current) return;
      const node = c.createBufferSource();
      const gain = c.createGain();
      node.buffer = buf;
      gain.gain.value = volume;
      node.connect(gain).connect(c.destination);
      const entry = { node, gain };
      running.current.push(entry);
      if (running.current.length > MAX_AT_ONCE) running.current.shift()?.node.stop();
      node.onended = () => (running.current = running.current.filter((x) => x !== entry));
      node.start();
      setLast(source.effect ?? source.soundId ?? '');
    },
    [load],
  );

  /** darf der Browser Ton abspielen? resume() bleibt sonst bis zum nächsten Klick offen, deshalb nur kurz warten */
  const allowed = useCallback(async () => {
    const c = context();
    if (c.state !== 'running') await Promise.race([c.resume().catch(() => undefined), new Promise((r) => window.setTimeout(r, 300))]);
    return c.state === 'running';
  }, []);

  const play = useCallback(
    async (source: EffectSource, volume: number) => {
      const gen = generation.current;
      if (await allowed()) {
        if (gen === generation.current) await start(source, volume);
        return;
      }
      if (gen !== generation.current) return;
      waiting.current = { source, volume, at: Date.now() };
      setBlocked(true);
    },
    [allowed, start],
  );

  const unlock = useCallback(async () => {
    if (!(await allowed())) return;
    setBlocked(false);
    const w = waiting.current;
    waiting.current = null;
    if (w && Date.now() - w.at < PATIENCE_MS) await start(w.source, w.volume).catch(() => undefined);
  }, [allowed, start]);

  const stop = useCallback(() => {
    generation.current++;
    waiting.current = null;
    setBlocked(false);
    const c = ctx.current;
    for (const { node, gain } of running.current) {
      if (!c) continue;
      gain.gain.setTargetAtTime(0, c.currentTime, 0.06);
      node.stop(c.currentTime + 0.4);
    }
  }, []);

  useEffect(
    () => () => {
      generation.current++;
      void ctx.current?.close().catch(() => undefined);
      ctx.current = null;
      buffers.current.clear();
      running.current = [];
    },
    [],
  );

  return useMemo(() => ({ play, stop, unlock, blocked, last }), [play, stop, unlock, blocked, last]);
}
