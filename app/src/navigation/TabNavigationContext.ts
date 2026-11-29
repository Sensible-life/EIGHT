import { createContext, type RefObject } from 'react';
export const TabNavigation = createContext<RefObject<((path: string) => void) | null> | null>(null);
