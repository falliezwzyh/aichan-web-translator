export interface PageObserverCallbacks {
  onAddedElements: (roots: Element[]) => void;
  onUrlChange?: (newUrl: string, oldUrl: string) => void;
}

const OWN_MARKER_SELECTOR =
  '[data-aichan-trans],[data-aichan-host],[data-aichan-loading],[data-aichan-error]';

function isOwnNode(node: Node): boolean {
  const el =
    node.nodeType === 1 ? (node as Element) : node.parentElement;
  if (!el) return false;
  try {
    return el.matches(OWN_MARKER_SELECTOR) || el.closest(OWN_MARKER_SELECTOR) !== null;
  } catch {
    return false;
  }
}

export class PageObserver {
  private observer: MutationObserver | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingRoots = new Set<Element>();
  private lastUrl = '';
  private readonly callbacks: PageObserverCallbacks;
  private readonly debounceMs: number;
  private readonly onRouteEvent = (): void => {
    this.checkUrlChange();
  };

  constructor(callbacks: PageObserverCallbacks, debounceMs = 250) {
    this.callbacks = callbacks;
    this.debounceMs = debounceMs;
  }

  start(): void {
    if (this.observer) return;
    this.lastUrl = location.href;

    if (typeof MutationObserver !== 'undefined' && document.body) {
      this.observer = new MutationObserver((mutations) => {
        this.checkUrlChange();

        for (const mutation of mutations) {
          if (isOwnNode(mutation.target)) continue;

          if (mutation.addedNodes.length === 0) continue;
          for (let i = 0; i < mutation.addedNodes.length; i += 1) {
            const added = mutation.addedNodes[i];
            if (isOwnNode(added)) continue;
            if (added.nodeType === 1) {
              this.pendingRoots.add(added as Element);
            } else if (added.nodeType === 3 && mutation.target.nodeType === 1) {
              const txt = added.nodeValue?.trim();
              if (txt) {
                this.pendingRoots.add(mutation.target as Element);
              }
            }
          }
        }

        if (this.pendingRoots.size > 0) {
          this.scheduleFlush();
        }
      });

      this.observer.observe(document.body, {
        childList: true,
        subtree: true,
      });
    }

    window.addEventListener('popstate', this.onRouteEvent);
    window.addEventListener('hashchange', this.onRouteEvent);
  }

  stop(): void {
    if (this.observer) {
      this.observer.disconnect();
      this.observer = null;
    }
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.pendingRoots.clear();
    window.removeEventListener('popstate', this.onRouteEvent);
    window.removeEventListener('hashchange', this.onRouteEvent);
  }

  private checkUrlChange(): void {
    const current = location.href;
    if (current !== this.lastUrl) {
      const prev = this.lastUrl;
      this.lastUrl = current;
      this.pendingRoots.clear();
      if (this.debounceTimer !== null) {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
      }
      this.callbacks.onUrlChange?.(current, prev);
    }
  }

  private scheduleFlush(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (this.pendingRoots.size === 0) return;

      // Filter out roots already contained within another pending root.
      const list = Array.from(this.pendingRoots);
      this.pendingRoots.clear();

      const roots = list.filter((candidate) => {
        if (!candidate.isConnected) return false;
        return !list.some(
          (other) => other !== candidate && other.contains(candidate),
        );
      });

      if (roots.length > 0) {
        this.callbacks.onAddedElements(roots);
      }
    }, this.debounceMs);
  }
}
