// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkbenchProvider } from '../context/WorkbenchContext';
import { hasExplicitHostTheme, readHostAppearance } from './dbx';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

describe('DBX host theme bridge and WorkbenchProvider linkage', () => {
  let container: HTMLDivElement;
  let root: Root | null = null;
  let originalMatchMedia: typeof window.matchMedia;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    delete window.dbxPlugin;
    document.documentElement.removeAttribute('data-dbx-theme');
    document.documentElement.removeAttribute('data-k8s-theme');
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
    window.localStorage?.clear?.();

    originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root?.unmount();
      });
      root = null;
    }
    container?.remove?.();
    delete window.dbxPlugin;
    window.matchMedia = originalMatchMedia;
    document.documentElement.removeAttribute('data-dbx-theme');
    document.documentElement.removeAttribute('data-k8s-theme');
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  });

  it('detects explicit host theme across explicit arg, bridge, DOM attribute, and tokens', () => {
    expect(hasExplicitHostTheme()).toBe(false);

    expect(readHostAppearance('dark').appearance).toBe('dark');
    expect(readHostAppearance({ appearance: 'light', tokens: { '--color-background': '#141315' } }).appearance).toBe('light');

    window.dbxPlugin = {
      ready: Promise.resolve(),
      theme: { appearance: 'dark', tokens: { '--color-background': '#141315' } },
      invoke: vi.fn(),
    };
    expect(hasExplicitHostTheme()).toBe(true);
    expect(readHostAppearance().appearance).toBe('dark');

    delete window.dbxPlugin;
    document.documentElement.setAttribute('data-dbx-theme', 'dark');
    expect(hasExplicitHostTheme()).toBe(true);
    expect(readHostAppearance().appearance).toBe('dark');

    document.documentElement.removeAttribute('data-dbx-theme');
    document.documentElement.classList.add('dark');
    expect(readHostAppearance().appearance).toBe('dark');

    document.documentElement.classList.remove('dark');
    expect(readHostAppearance({ tokens: { '--color-background': '#121215' } }).appearance).toBe('dark');
  });

  it('syncs data-k8s-theme and colorScheme on dbx-plugin-env, data-dbx-theme mutation, and onEvent', async () => {
    let emitHostEvent: ((evt: unknown) => void) | undefined;
    window.dbxPlugin = {
      ready: Promise.resolve(),
      theme: { appearance: 'light', tokens: { '--color-background': '#ffffff' } },
      invoke: vi.fn(),
      listConnections: vi.fn().mockResolvedValue([]),
      onEvent: (fn) => {
        emitHostEvent = fn;
        return () => {
          emitHostEvent = undefined;
        };
      },
    };

    root = createRoot(container);
    await act(async () => {
      root?.render(React.createElement(WorkbenchProvider, null, React.createElement('div', null, 'ok')));
    });

    expect(document.documentElement.getAttribute('data-k8s-theme')).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');

    // 1. CustomEvent 'dbx-plugin-env'
    await act(async () => {
      window.dispatchEvent(
        new CustomEvent('dbx-plugin-env', {
          detail: { theme: { appearance: 'dark', tokens: { '--color-background': '#141315' } } },
        }),
      );
    });
    expect(document.documentElement.getAttribute('data-k8s-theme')).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');

    // 2. MutationObserver on data-dbx-theme
    await act(async () => {
      document.documentElement.setAttribute('data-dbx-theme', 'light');
      await Promise.resolve();
    });
    expect(document.documentElement.getAttribute('data-k8s-theme')).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');

    // 3. window.dbxPlugin.onEvent (both detail-wrapped and flat payload)
    await act(async () => {
      emitHostEvent?.({ detail: { appearance: 'dark' } });
    });
    expect(document.documentElement.getAttribute('data-k8s-theme')).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');

    await act(async () => {
      emitHostEvent?.({ theme: { appearance: 'light' } });
    });
    expect(document.documentElement.getAttribute('data-k8s-theme')).toBe('light');
    expect(document.documentElement.style.colorScheme).toBe('light');
  });
});
