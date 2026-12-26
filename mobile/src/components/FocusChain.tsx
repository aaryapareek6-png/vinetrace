// The keyboard's Next key moves to the next box down the form. Every
// TextInputField inside a form (FormScope) registers here; Next measures
// where each box is on screen and focuses the one below, so boxes that
// appear later (e.g. the rate box after "Bought") still come in the right
// order. The last box closes the keyboard; it never saves by itself.

import React, { createContext, useContext, useMemo, useRef } from 'react';
import { TextInput } from 'react-native';

export type InputNode = React.ComponentRef<typeof TextInput>;
type InputRef = React.RefObject<InputNode | null>;

export interface FocusChain {
  register: (ref: InputRef) => () => void;
  next: (from: InputRef) => void;
}

const FocusChainContext = createContext<FocusChain | null>(null);

export function useFocusChain(): FocusChain | null {
  return useContext(FocusChainContext);
}

function position(ref: InputRef): Promise<{ ref: InputRef; x: number; y: number } | null> {
  return new Promise((resolve) => {
    const node = ref.current;
    if (!node) return resolve(null);
    try {
      node.measureInWindow((x, y, w, h) => resolve(w > 0 || h > 0 ? { ref, x, y } : null));
    } catch {
      resolve(null);
    }
  });
}

export function FocusChainProvider({ children }: { children: React.ReactNode }) {
  const items = useRef(new Set<InputRef>());
  const chain = useMemo<FocusChain>(
    () => ({
      register: (ref) => {
        items.current.add(ref);
        return () => {
          items.current.delete(ref);
        };
      },
      next: async (from) => {
        const found = (await Promise.all([...items.current].map(position))).filter(
          (p): p is { ref: InputRef; x: number; y: number } => p !== null,
        );
        found.sort((a, b) => a.y - b.y || a.x - b.x);
        const i = found.findIndex((p) => p.ref === from);
        const target = i >= 0 ? found[i + 1] : undefined;
        if (target) target.ref.current?.focus();
        else from.current?.blur();
      },
    }),
    [],
  );
  return <FocusChainContext.Provider value={chain}>{children}</FocusChainContext.Provider>;
}
