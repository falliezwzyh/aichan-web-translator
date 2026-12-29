import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { skinToCssVariables } from './theme';
import type { SkinDefinition } from '@/shared/types';
import './theme.css';

interface ThemeContextValue {
  skin: SkinDefinition;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export interface ThemeProviderProps {
  skin: SkinDefinition;
  children: ReactNode;
  className?: string;
}

export function ThemeProvider({ skin, children, className }: ThemeProviderProps) {
  const vars = useMemo(() => skinToCssVariables(skin), [skin]);

  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-skin', skin.id);
    root.setAttribute('data-dark', String(skin.isDark));
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
    }
  }, [skin, vars]);

  const contextValue = useMemo<ThemeContextValue>(() => ({ skin }), [skin]);

  return (
    <ThemeContext.Provider value={contextValue}>
      <div
        className={className ? `ac-theme-root ${className}` : 'ac-theme-root'}
        data-skin={skin.id}
        data-dark={String(skin.isDark)}
        style={vars as CSSProperties}
      >
        {children}
      </div>
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
