// For a hook's tests, which render on the server: it keeps no state between renders and runs no effects. A test mocks
// 'react' with these hooks, and renders again after each step, as React would after each update. State and refs are
// kept in the order they're asked for, as React keeps them, so each render starts at next = 0, and a fresh mount with no
// slots. Effects run, after their cleanup, when their dependencies change, unless the test leaves them out: its options
// are read on each render, so a test can turn them on for a while
import type * as React from 'react';

export interface HookStore {
  slots: unknown[];
  next: number;
}

export const hookStore = (): HookStore => ({ slots: [], next: 0 });

export function storedHooks(react: typeof React, store: HookStore, options: { effects?: boolean } = {}): typeof React {
  const slot = <T,>(make: () => T): T => {
    const at = store.next++;
    if (!(at in store.slots)) store.slots[at] = make();
    return store.slots[at] as T;
  };
  const useState = (initial: unknown) => {
    const box = slot(() => ({ value: typeof initial === 'function' ? (initial as () => unknown)() : initial }));
    const set = (value: unknown) => {
      box.value = typeof value === 'function' ? (value as (previous: unknown) => unknown)(box.value) : value;
    };
    return [box.value, set];
  };
  const useEffect = (effect: React.EffectCallback, deps?: React.DependencyList) => {
    const box = slot(() => ({ deps: undefined as React.DependencyList | undefined, cleanup: undefined as ReturnType<React.EffectCallback> }));
    if (options.effects === false) return;
    if (box.deps && deps && deps.every((dep, i) => Object.is(dep, box.deps![i]))) return;
    if (typeof box.cleanup === 'function') box.cleanup();
    box.deps = deps;
    box.cleanup = effect();
  };
  return {
    ...react,
    useState: useState as typeof React.useState,
    useRef: ((initial: unknown) => slot(() => ({ current: initial }))) as typeof React.useRef,
    useCallback: (<T,>(callback: T) => callback) as typeof React.useCallback,
    useEffect: useEffect as typeof React.useEffect,
  };
}
