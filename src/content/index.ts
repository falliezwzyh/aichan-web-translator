import { DEFAULT_CONFIG } from '@/shared/constants';
import { resolveTargetLanguage } from '@/shared/lang';
import { sendMessage } from '@/shared/messages';
import { resolveActiveSkin } from '@/shared/skins';
import { matchSpecialRule } from '@/shared/specialRules';
import { loadConfig, matchSiteRule, onConfigChanged, patchConfig } from '@/shared/storage';
import type {
  ApiProfile,
  ExtensionConfig,
  LanguageCode,
  PageCommand,
  PageTranslationStatus,
  SkinDefinition,
  SpecialSiteRule,
  TranslationMode,
} from '@/shared/types';
import { extractReadableBlocks } from './extractor';
import { FloatingBall } from './floatingBall';
import { HoverTranslator } from './hover';
import { InputTranslator } from './inputTranslate';
import { PageObserver } from './observer';
import { TranslationRenderer } from './renderer';
import { TranslationScheduler } from './scheduler';
import { SelectionPopover } from './selection';

declare global {
  interface Window {
    __AICHAN_TRANSLATE_LOADED__?: boolean;
    __AICHAN_RUNTIME_ID__?: string;
    __AICHAN_CLEANUP__?: () => void;
  }
}

function getCurrentRuntimeId(): string {
  try {
    return typeof chrome !== 'undefined' && chrome.runtime?.id
      ? chrome.runtime.id
      : 'local';
  } catch {
    return '';
  }
}

function cleanupOrphanedDomArtifacts(): void {
  const selectors = [
    '[data-aichan-host]',
    '[data-aichan-style]',
    '[data-aichan-trans]',
    '[data-aichan-loading]',
    '[data-aichan-error]',
  ];
  for (const sel of selectors) {
    document.querySelectorAll(sel).forEach((node) => node.remove());
  }
}

function getActiveProfile(config: ExtensionConfig): ApiProfile {
  return (
    config.profiles.find((p) => p.id === config.activeProfileId) ??
    config.profiles[0] ??
    DEFAULT_CONFIG.profiles[0]
  );
}

function samplePageText(): string {
  const title = document.title || '';
  const bodyText = document.body?.innerText || document.body?.textContent || '';
  return `${title}\n${bodyText.slice(0, 1200)}`.trim();
}

function isSiteDisabled(url: string, config: ExtensionConfig): boolean {
  return matchSiteRule(url, config.siteRules)?.action === 'disable';
}

function isSiteAuto(url: string, config: ExtensionConfig): boolean {
  return matchSiteRule(url, config.siteRules)?.action === 'auto';
}

function nextCycleMode(current: TranslationMode): TranslationMode {
  if (current === 'bilingual') return 'replace';
  if (current === 'replace') return 'original';
  return 'bilingual';
}

function safeSendStatus(status: PageTranslationStatus): void {
  try {
    void sendMessage({
      type: 'PAGE_STATUS_UPDATE',
      payload: status,
    }).catch(() => {
      // Ignore if background service worker is asleep or context invalidated.
    });
  } catch {
    // Ignore synchronous errors (e.g. extension reloaded).
  }
}

function bootstrap(): void {
  let config: ExtensionConfig = { ...DEFAULT_CONFIG };
  let activeSkin: SkinDefinition = resolveActiveSkin(config, getActiveProfile(config));
  let siteDisabled = false;
  let pageActive = false;
  let currentLang: LanguageCode = config.defaultTargetLang;
  let activeSpecialRule: SpecialSiteRule | null = null;

  const getEffectiveIgnoreSelectors = (): string[] => [
    ...config.ignoreSelectors,
    ...(activeSpecialRule?.noTranslateSelectors ?? []),
  ];

  const computeSpecialRule = (url: string): SpecialSiteRule | null =>
    config.enableSpecialRules ? matchSpecialRule(url) : null;

  const renderer = new TranslationRenderer({
    skin: activeSkin,
    mode: config.translationMode,
    style: config.translationStyle,
    fontScale: config.fontScale,
    opacity: config.opacity,
  });

  let floatingBall: FloatingBall | null = null;
  let selection: SelectionPopover | null = null;
  let hover: HoverTranslator | null = null;
  let inputTranslator: InputTranslator | null = null;

  const scheduler = new TranslationScheduler(
    renderer,
    {
      getActiveProfile: () => getActiveProfile(config),
      getIgnoreSelectors: getEffectiveIgnoreSelectors,
      getActiveSkinId: () => activeSkin.id,
      getSpecialRule: () => activeSpecialRule,
    },
    {
      onStatusChange: (status) => {
        floatingBall?.setStatus(status);
        safeSendStatus(status);
      },
    },
  );

  renderer.setOnRetryBlock((el) => {
    void scheduler.translateSingle(el, currentLang, {
      forceBilingual: renderer.getMode() === 'original',
    });
  });

  const startPageTranslation = (
    overrideLang?: LanguageCode,
    overrideMode?: TranslationMode,
  ): void => {
    if (siteDisabled) return;

    const targetLang =
      overrideLang ?? resolveTargetLanguage(samplePageText(), config);
    const modeToUse: TranslationMode =
      overrideMode && overrideMode !== 'original'
        ? overrideMode
        : renderer.getMode() === 'original'
          ? config.translationMode === 'original'
            ? 'bilingual'
            : config.translationMode
          : renderer.getMode();

    currentLang = targetLang;
    pageActive = true;
    renderer.updateVisualSettings({ mode: modeToUse });

    const blocks = extractReadableBlocks(document.body ?? document, {
      ignoreSelectors: config.ignoreSelectors,
      skipSameLang: true,
      targetLang,
      includeContext: true,
      includeUiElements: modeToUse === 'replace' ? true : undefined,
      specialRule: activeSpecialRule,
    });

    scheduler.start(blocks, targetLang);
  };

  const enqueueMissingUiElements = (): void => {
    if (siteDisabled || renderer.getMode() !== 'replace') return;
    const existing = renderer.getTranslatedElementsSet();
    const freshBlocks = extractReadableBlocks(document.body ?? document, {
      ignoreSelectors: config.ignoreSelectors,
      existingElements: existing,
      skipSameLang: true,
      targetLang: currentLang,
      includeContext: true,
      includeUiElements: true,
      specialRule: activeSpecialRule,
    });
    if (freshBlocks.length > 0) {
      scheduler.enqueueBlocks(freshBlocks);
    }
  };

  const restoreOriginalPage = (keepCache = true): void => {
    pageActive = false;
    scheduler.abort(true);
    renderer.updateVisualSettings({ mode: 'original' });
    renderer.restoreAll(keepCache);
    scheduler.emitStatusNow();
  };

  const syncFloatingBallMount = (): void => {
    const shouldShow = !siteDisabled && config.showFloatingBall;
    if (shouldShow && !floatingBall) {
      floatingBall = new FloatingBall(
        activeSkin,
        scheduler.getStatus(),
        config.floatingBallPosition,
        {
          onTranslateBilingual: () => {
            if (pageActive && renderer.getMode() === 'bilingual' && scheduler.isRunning()) {
              return;
            }
            if (
              renderer.getTranslatedElementsSet().size > 0 &&
              !scheduler.isRunning()
            ) {
              pageActive = true;
              renderer.updateVisualSettings({ mode: 'bilingual' });
              scheduler.emitStatusNow();
            } else {
              startPageTranslation(currentLang, 'bilingual');
            }
          },
          onReplaceMode: () => {
            if (renderer.getTranslatedElementsSet().size > 0) {
              pageActive = true;
              renderer.updateVisualSettings({ mode: 'replace' });
              enqueueMissingUiElements();
              scheduler.emitStatusNow();
            } else {
              startPageTranslation(currentLang, 'replace');
            }
          },
          onRestoreOriginal: () => {
            restoreOriginalPage(true);
          },
          onChangeTargetLang: (lang) => {
            if (lang === currentLang && renderer.getTranslatedElementsSet().size > 0) {
              return;
            }
            currentLang = lang;
            renderer.clearCache();
            startPageTranslation(lang, renderer.getMode() === 'original' ? 'bilingual' : renderer.getMode());
          },
          onHideBall: () => {
            void patchConfig({ showFloatingBall: false }).catch(() => {});
          },
          onDisableSite: () => {
            const host = location.hostname;
            if (!host) return;
            const filtered = config.siteRules.filter(
              (r) => r.pattern.trim().toLowerCase() !== host.toLowerCase(),
            );
            void patchConfig({
              siteRules: [{ pattern: host, action: 'disable' }, ...filtered],
            }).catch(() => {});
          },
          onOpenOptions: () => {
            try {
              void sendMessage({ type: 'OPEN_OPTIONS' }).catch(() => {});
            } catch {
              // Ignore.
            }
          },
          onPositionChange: (pos) => {
            void patchConfig({ floatingBallPosition: pos }).catch(() => {});
          },
        },
      );
      floatingBall.mount();
    } else if (!shouldShow && floatingBall) {
      floatingBall.unmount();
      floatingBall = null;
    } else if (floatingBall) {
      floatingBall.setSkin(activeSkin);
      floatingBall.setPosition(config.floatingBallPosition);
      floatingBall.setStatus(scheduler.getStatus());
    }
  };

  const syncInteractiveHelpers = (): void => {
    const mergedIgnoreSelectors = getEffectiveIgnoreSelectors();
    if (!selection) {
      selection = new SelectionPopover(activeSkin, config);
    }
    if (!hover) {
      hover = new HoverTranslator(config.hoverKey, mergedIgnoreSelectors, {
        onHoverTrigger: (el, isToggleClick) => {
          if (siteDisabled) return;
          if (isToggleClick) {
            const toggled = renderer.toggleSingleBlockVisibility(el);
            if (toggled !== null) {
              scheduler.emitStatusNow();
              return;
            }
          }
          const targetLang = resolveTargetLanguage(
            el.textContent ?? samplePageText(),
            config,
          );
          void scheduler.translateSingle(el, targetLang, {
            forceBilingual: true,
            isHover: true,
          });
        },
      });
    }
    if (!inputTranslator) {
      inputTranslator = new InputTranslator(activeSkin, config);
    }

    if (siteDisabled) {
      selection.updateConfig(config, false);
      selection.stop();
      hover.updateConfig(config.hoverKey, mergedIgnoreSelectors, false);
      hover.stop();
      inputTranslator.updateConfig(config, false);
      inputTranslator.stop();
      return;
    }

    selection.setSkin(activeSkin);
    selection.updateConfig(config, config.enableSelectionPopup);
    if (config.enableSelectionPopup) {
      selection.start();
    } else {
      selection.stop();
    }

    hover.updateConfig(config.hoverKey, mergedIgnoreSelectors, config.hoverKey !== 'none');
    if (config.hoverKey !== 'none') {
      hover.start();
    } else {
      hover.stop();
    }

    inputTranslator.setSkin(activeSkin);
    inputTranslator.updateConfig(config, config.enableInputTranslate);
    if (config.enableInputTranslate) {
      inputTranslator.start();
    } else {
      inputTranslator.stop();
    }
  };

  const applyConfig = (next: ExtensionConfig, isInitial: boolean): void => {
    const prevDisabled = siteDisabled;
    config = next;
    activeSkin = resolveActiveSkin(config, getActiveProfile(config));
    siteDisabled = isSiteDisabled(location.href, config);
    activeSpecialRule = computeSpecialRule(location.href);

    if (isInitial) {
      currentLang = resolveTargetLanguage(samplePageText(), config);
    }

    scheduler.setDisabled(siteDisabled);

    renderer.updateVisualSettings({
      skin: activeSkin,
      style: config.translationStyle,
      fontScale: config.fontScale,
      opacity: config.opacity,
      ...(isInitial ? { mode: config.translationMode } : {}),
    });

    if (siteDisabled && !prevDisabled) {
      restoreOriginalPage(true);
    }

    syncFloatingBallMount();
    syncInteractiveHelpers();
    scheduler.emitStatusNow();

    if (
      (isInitial || (prevDisabled && !siteDisabled)) &&
      !siteDisabled &&
      isSiteAuto(location.href, config)
    ) {
      startPageTranslation(undefined, config.translationMode === 'original' ? 'bilingual' : config.translationMode);
    }
  };

  const observer = new PageObserver(
    {
      onAddedElements: (roots) => {
        renderer.pruneDisconnected();
        if (siteDisabled || !pageActive || renderer.getMode() === 'original') {
          return;
        }
        const existing = renderer.getTranslatedElementsSet();
        const freshBlocks = roots.flatMap((root) =>
          extractReadableBlocks(root, {
            ignoreSelectors: config.ignoreSelectors,
            existingElements: existing,
            skipSameLang: true,
            targetLang: currentLang,
            includeContext: true,
            includeUiElements: renderer.getMode() === 'replace' ? true : undefined,
            specialRule: activeSpecialRule,
          }),
        );
        if (freshBlocks.length > 0) {
          scheduler.enqueueBlocks(freshBlocks);
        }
      },
      onUrlChange: (newUrl, oldUrl) => {
        const samePath = newUrl.split('#')[0] === oldUrl.split('#')[0];
        if (samePath) return;

        scheduler.abort(false);
        renderer.pruneDisconnected();
        pageActive = false;
        siteDisabled = isSiteDisabled(newUrl, config);
        activeSpecialRule = computeSpecialRule(newUrl);
        scheduler.setDisabled(siteDisabled);
        syncFloatingBallMount();
        syncInteractiveHelpers();

        if (!siteDisabled && isSiteAuto(newUrl, config)) {
          startPageTranslation(undefined, config.translationMode === 'original' ? 'bilingual' : config.translationMode);
        } else {
          scheduler.resetStats();
        }
      },
    },
    250,
  );

  const handleCommand = (command: PageCommand): PageTranslationStatus => {
    switch (command.type) {
      case 'get-status':
        return scheduler.getStatus();

      case 'restore':
        restoreOriginalPage(true);
        return scheduler.getStatus();

      case 'translate':
        if (!siteDisabled) {
          startPageTranslation(
            command.targetLang,
            renderer.getMode() === 'original' ? 'bilingual' : renderer.getMode(),
          );
        }
        return scheduler.getStatus();

      case 'set-mode':
        if (command.mode === 'original') {
          restoreOriginalPage(true);
        } else if (!siteDisabled) {
          if (renderer.getTranslatedElementsSet().size > 0) {
            pageActive = true;
            renderer.updateVisualSettings({ mode: command.mode });
            if (command.mode === 'replace') enqueueMissingUiElements();
            scheduler.emitStatusNow();
          } else {
            startPageTranslation(currentLang, command.mode);
          }
        }
        return scheduler.getStatus();

      case 'set-lang':
        if (!siteDisabled) {
          currentLang = command.targetLang;
          renderer.clearCache();
          startPageTranslation(
            command.targetLang,
            renderer.getMode() === 'original' ? 'bilingual' : renderer.getMode(),
          );
        }
        return scheduler.getStatus();

      case 'toggle':
        if (siteDisabled) return scheduler.getStatus();
        if (
          scheduler.isRunning() ||
          (pageActive && renderer.getMode() !== 'original')
        ) {
          restoreOriginalPage(true);
        } else if (renderer.getTranslatedElementsSet().size > 0) {
          const nextMode =
            config.translationMode === 'original' ? 'bilingual' : config.translationMode;
          pageActive = true;
          renderer.updateVisualSettings({ mode: nextMode });
          scheduler.emitStatusNow();
        } else {
          startPageTranslation(
            undefined,
            config.translationMode === 'original' ? 'bilingual' : config.translationMode,
          );
        }
        return scheduler.getStatus();

      case 'cycle': {
        if (siteDisabled) return scheduler.getStatus();
        if (!pageActive && renderer.getTranslatedElementsSet().size === 0) {
          startPageTranslation(undefined, 'bilingual');
          return scheduler.getStatus();
        }
        const next = nextCycleMode(renderer.getMode());
        if (next === 'original') {
          restoreOriginalPage(true);
        } else if (renderer.getTranslatedElementsSet().size > 0) {
          pageActive = true;
          renderer.updateVisualSettings({ mode: next });
          if (next === 'replace') enqueueMissingUiElements();
          scheduler.emitStatusNow();
        } else {
          startPageTranslation(currentLang, next);
        }
        return scheduler.getStatus();
      }
    }
  };

  const messageListener = (
    message: { type?: string; payload?: { command?: PageCommand } },
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: unknown) => void,
  ) => {
    if (message?.type === 'PAGE_COMMAND' && message.payload?.command) {
      try {
        const status = handleCommand(message.payload.command);
        sendResponse({ ok: true, status });
      } catch (err) {
        sendResponse({
          ok: false,
          error: err instanceof Error ? err.message : 'Command execution failed',
        });
      }
      return false;
    }
    return false;
  };

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener(messageListener);
  }

  const unsubscribeConfig = onConfigChanged((newConfig) => {
    applyConfig(newConfig, false);
  });

  window.__AICHAN_CLEANUP__ = () => {
    pageActive = false;
    observer.stop();
    hover?.stop();
    selection?.stop();
    inputTranslator?.stop();
    floatingBall?.unmount();
    floatingBall = null;
    scheduler.abort(false);
    renderer.restoreAll(false);
    unsubscribeConfig();
    try {
      chrome.runtime?.onMessage?.removeListener(messageListener);
    } catch {
      // Ignore if old extension context is already invalidated.
    }
    cleanupOrphanedDomArtifacts();
  };

  observer.start();

  void loadConfig()
    .then((loaded) => {
      applyConfig(loaded, true);
    })
    .catch(() => {
      applyConfig({ ...DEFAULT_CONFIG }, true);
    });
}

const currentRuntimeId = getCurrentRuntimeId();
const shouldReinject =
  !window.__AICHAN_TRANSLATE_LOADED__ ||
  (Boolean(currentRuntimeId) && window.__AICHAN_RUNTIME_ID__ !== currentRuntimeId);

if (shouldReinject) {
  if (window.__AICHAN_TRANSLATE_LOADED__) {
    try {
      window.__AICHAN_CLEANUP__?.();
    } catch {
      // Ignore failures from invalidated previous instance.
    }
    cleanupOrphanedDomArtifacts();
  }
  window.__AICHAN_TRANSLATE_LOADED__ = true;
  window.__AICHAN_RUNTIME_ID__ = currentRuntimeId;
  bootstrap();
}
