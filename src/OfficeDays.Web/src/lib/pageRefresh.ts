import { getContext, onMount, setContext } from 'svelte';

type Refresh = () => Promise<void>;
type RegisterRefresh = (refresh: Refresh) => () => void;
const key = Symbol('page-refresh');

export function providePageRefresh(fallback: Refresh): Refresh {
  const callbacks = new Set<Refresh>();
  setContext<RegisterRefresh>(key, (refresh): (() => void) => {
    callbacks.add(refresh);
    return (): void => { callbacks.delete(refresh); };
  });
  return async (): Promise<void> => {
    if (!callbacks.size) {
      await fallback();
      return;
    }
    await Promise.all([...callbacks].map((refresh): Promise<void> => refresh()));
  };
}

export function onPageRefresh(refresh: Refresh): void {
  const register = getContext<RegisterRefresh | undefined>(key);
  onMount((): (() => void) | undefined => register?.(refresh));
}
