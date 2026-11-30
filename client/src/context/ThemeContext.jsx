import { createThemeConfig, getReactTheme, themeAppearance, themeConfigKey, themeGroup } from '../storefront/themes/registry';
import platformFeatures from '../../../shared/platform-features.json';
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { ThemeProvider, createTheme, CssBaseline, Box, CircularProgress } from '@mui/material';
import settingsService from '../services/settingsService';
import { DEFAULT_STORE_NAME } from '../utils/store';
import { buildCriticalThemeCss, buildStorefrontCssVariables, buildStorefrontTheme } from '../utils/theme';
import { resolveDesignTokens } from '../utils/designTokens';
import { buildAdminTheme } from '../theme/adminTheme';
import { getPreviewStorageKey } from '../utils/previewStorage';
import { getStorefrontDesign } from '../utils/storefrontDesign';

function storefrontVisualSettings(settings) {
  const reactTheme = getReactTheme(settings);
  if (!reactTheme?.components.visualSettings) return getStorefrontDesign(settings)?.styles;
  const config = createThemeConfig(reactTheme, settings?.[themeGroup]?.[themeConfigKey(reactTheme.id)]);
  return themeAppearance(reactTheme, config.settings, 'visualSettings');
}

export const SettingsContext = createContext(null);
// Separate context for components that ONLY need the resolved design tokens
// (CSS-variable output). Subscribers do not re-render when unrelated
// settings (payments, shipping, product page) change — only when the
// theme tokens themselves change. See HomeExperience, HeroSection, etc.
export const DesignTokensContext = createContext(null);

/**
 * Slice hook — returns only the resolved design tokens object.
 * Re-renders only when the tokens change, not on every settings write.
 *
 * Usage: const { cssVariables, themeObj } = useDesignTokens();
 */
export const useDesignTokens = () => useContext(DesignTokensContext);

// Detect preview mode — storefront iframe loaded by the admin settings panel.
// When true, settings come from localStorage instead of the API so the admin
// can preview unsaved changes without touching production data.
const isPreviewMode = () =>
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('previewMode') === '1';

export const DEFAULT_TIER1_VISIBILITY = {
  admin: { pricing: true, cart: true, checkout: true, orders: true, payments: true, shipping: true },
  storefront: { pricing: true, cart: true, checkout: true, orders: true, payments: true, shipping: true },
};

export const DEFAULT_FALLBACK_FEATURES = {
  pricing: true,
  cart: true,
  checkout: true,
  orders: true,
  payments: true,
  shipping: true,
  ...platformFeatures.reservedDefaults,
  ...Object.fromEntries(platformFeatures.optional.map((feature) => [feature.key, feature.defaults.ecommerce])),
};

export const SettingsProvider = ({ children }) => {
  const [previewMode] = useState(isPreviewMode);
  const previewSettingsRef = useRef(null);

  const location = useLocation();
  const isAdminRoute = location.pathname === '/admin' || location.pathname.startsWith('/admin/');
  const useAdminSettings = isAdminRoute && location.pathname.replace(/\/+$/, '') !== '/admin/login';
  const [settings, setSettings] = useState(null);
  const [mode, setMode] = useState('ecommerce');           // APP_MODE from server
  const [features, setFeatures] = useState(null);         // fully resolved feature map
  const [lockedKeys, setLockedKeys] = useState([]);       // Tier 1 keys — greyed-out in Settings UI
  const [visibility, setVisibility] = useState(null);     // Tier 1 admin/storefront visibility
  const [loading, setLoading] = useState(true);

  const effectiveSettings = useMemo(() => {
    const styles = !isAdminRoute && storefrontVisualSettings(settings);
    if (!styles || !Object.keys(styles).length) return settings;
    return {
      ...settings,
      theme: { ...settings.theme, ...Object.fromEntries(Object.entries(styles).filter(([, value]) => value !== '')) },
    };
  }, [isAdminRoute, settings]);
  const t = effectiveSettings?.theme || {};

  useEffect(() => {
    localStorage.removeItem('adminDarkMode');
  }, []);

  // Memoize fetchSettings so any consumer that depends on `refreshSettings`
  // in a useEffect dep array does not infinite-loop. The previous version
  // returned a fresh closure on every render, which made ThemeGalleryPage's
  // 5 dependent effects re-fire on every render.
  const fetchSettings = useCallback(async () => {
    let data;
    try {
      // In preview mode read from localStorage — avoids API call and keeps
      // production data untouched while the admin previews unsaved changes.
      if (previewMode) {
        const session = new URLSearchParams(window.location.search).get('previewSession');
        const raw = localStorage.getItem(getPreviewStorageKey(session));
        data = raw ? JSON.parse(raw) : {};
      } else if (!useAdminSettings) {
        data = await settingsService.getPublicSettings();
      } else {
        try {
          data = await settingsService.getAllSettings();
        } catch (settingsError) {
          const status = settingsError?.response?.status;
          if (status !== 401 && status !== 403) throw settingsError;
          data = await settingsService.getPublicSettings();
        }
      }

      const [, featureData] = await Promise.all([
        Promise.resolve(data),
        settingsService.getFeatures(),
      ]);

      setSettings(previewMode ? previewSettingsRef.current || data : data);
      setMode(featureData?.mode || 'ecommerce');
      setFeatures({ ...data?.features, ...featureData?.features });
      setLockedKeys(featureData?.lockedKeys || []);
      setVisibility(featureData?.visibility || DEFAULT_TIER1_VISIBILITY);
      if (!previewMode) applyDocumentSettings(data);
    } catch (error) {
      console.error("Failed to load settings", error);
      // Fallback defaults — safe for both modes
      setSettings((previewMode && (previewSettingsRef.current || data)) || {
        theme: { primaryColor: '#1976d2', mode: 'light', fontFamily: 'Roboto' },
        general: { storeName: DEFAULT_STORE_NAME },
        features: { ...DEFAULT_FALLBACK_FEATURES },
        payments: {
          razorpayEnabled: true,
          stripeEnabled: false,
          payuEnabled: false,
          cashfreeEnabled: false,
          codEnabled: true,
          defaultMethod: 'razorpay',
        },
        productPage: {
          showSKU: true,
          showStockBadge: true,
          imageAlignment: 'horizontal',
          addToCartLabel: 'Add to Cart',
          showBuyNowButton: true,
          buyNowLabel: 'Buy Now',
        },
        sales: {
          allowScheduling: true,
          allowBulkSales: true,
          showCountdown: true,
          showSaleTiming: true,
          showSavingsAmount: true,
          showDiscountPercent: true,
          showSaleLabel: true,
          defaultSaleLabel: 'Limited Time Offer',
          endingSoonHours: 24,
        },
      });
      // On error, keep mode as ecommerce so the app doesn't silently hide features
      setMode('ecommerce');
      setFeatures({ ...DEFAULT_FALLBACK_FEATURES });
      setVisibility(DEFAULT_TIER1_VISIBILITY);
      // Fallback: treat all known Tier 1 keys as locked so UI remains correct offline
      setLockedKeys(['pricing','cart','checkout','orders','payments','shipping','enquiry']);
    } finally {
      setLoading(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewMode, useAdminSettings]);

  const applyDocumentSettings = (data) => {
    // Page title
    if (data?.general?.storeName) {
      document.title = data.general.storeName;
    }

    // Meta description
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc && data?.seo?.defaultDescription) {
      metaDesc.setAttribute('content', data.seo.defaultDescription);
    }

    // Favicon
    if (data?.logo?.favicon) {
      let link = document.querySelector("link[rel~='icon']");
      if (!link) {
        link = document.createElement('link');
        link.rel = 'icon';
        document.head.appendChild(link);
      }
      link.href = data.logo.favicon;
    }

    // Google Fonts — load only the weights actually used by the theme so we
    // don't request 7 weight files per family. See issue M4.
    const fontSettings = { ...data?.theme, ...storefrontVisualSettings(data) };
    if (fontSettings.fontFamily || fontSettings.headingFont) {
      const fonts = new Set();
      if (fontSettings.fontFamily) fonts.add(fontSettings.fontFamily);
      if (fontSettings.headingFont) fonts.add(fontSettings.headingFont);
      const bodyWeight = parseInt(fontSettings.bodyWeight, 10) || 400;
      const headingWeight = parseInt(fontSettings.headingWeight, 10) || 700;
      const families = [...fonts]
        .map((font) => {
          const weights = new Set([400, 700]);
          if (font === fontSettings.fontFamily) weights.add(bodyWeight);
          if (font === (fontSettings.headingFont || fontSettings.fontFamily)) weights.add(headingWeight);
          const range = [...weights].sort((a, b) => a - b).join(';');
          return `family=${font.replace(/\s+/g, '+')}:wght@${range}`;
        })
        .join('&');
      const linkId = 'google-font-link';
      let link = document.getElementById(linkId);
      if (!link) {
        link = document.createElement('link');
        link.id = linkId;
        link.rel = 'stylesheet';
        document.head.appendChild(link);
      }
      link.href = `https://fonts.googleapis.com/css2?${families}&display=swap`;
    }
  };

  useEffect(() => {
    if (previewMode && settings) applyDocumentSettings(settings);
  }, [previewMode, settings]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const storefrontTokens = useMemo(() => resolveDesignTokens(t, 'light'), [t]);
  const themeConfig = useMemo(
    () => (isAdminRoute ? buildAdminTheme(settings?.admin) : createTheme(buildStorefrontTheme(t, 'light'))),
    [isAdminRoute, settings?.admin, t]
  );
  // Resolved design tokens — used by DesignTokensContext subscribers.
  // Admin routes deliberately receive the stable admin theme, never merchant
  // storefront tokens, so saved storefront styling cannot leak into admin UI.
  const designTokens = useMemo(
    () => ({
      cssVariables: isAdminRoute ? {} : buildStorefrontCssVariables(t, 'light'),
      tokens: storefrontTokens,
      themeObj: t,
      isAdminRoute,
    }),
    [isAdminRoute, storefrontTokens, t]
  );

  const previewFeatures = useMemo(() => {
    if (!previewMode || !features) return features;
    const draftFeatures = { ...features };
    for (const key of Object.keys(features)) {
      const value = settings?.features?.[key];
      if (value != null && !lockedKeys.includes(key)) {
        draftFeatures[key] = value === true || value === 'true';
      }
    }
    return draftFeatures;
  }, [previewMode, features, settings?.features, lockedKeys]);

  const previewVisibility = useMemo(() => {
    if (!previewMode || !visibility) return visibility;
    return Object.fromEntries(Object.entries(visibility).map(([surface, values]) => [
      surface,
      Object.fromEntries(Object.entries(values).map(([key, enabled]) => {
        const preference = settings?.visibility?.[surface + key[0].toUpperCase() + key.slice(1)];
        return [key, preference == null ? enabled : (
          previewFeatures?.[key] === true && (preference === true || preference === 'true')
        )];
      })),
    ]));
  }, [previewMode, visibility, settings?.visibility, previewFeatures]);

  // Memoize the SettingsContext value object — without this, every
  // consumer of useSettings() re-renders on ANY change to any of the
  // 6 fields below. Combined with the new DesignTokensContext, components
  // that only need theme tokens can subscribe to that instead and stay
  // untouched by payments/shipping/etc. writes.
  const value = useMemo(
    () => ({
      settings: effectiveSettings,
      mode,        // 'ecommerce' | 'catalog'
      features: previewFeatures, // fully resolved feature map — use useFeature() to read individual flags
      visibility: previewVisibility, // Tier 1 presentation switches — use useFeatureVisible()
      lockedKeys,  // Tier 1 keys — use useIsFeatureLocked() to read
      loading,
      refreshSettings: fetchSettings,
    }),
    [effectiveSettings, mode, previewFeatures, previewVisibility, lockedKeys, loading, fetchSettings]
  );

  // Expose resolved storefront design tokens as CSS custom properties for custom CSS and widgets.
  // Admin routes must not receive merchant tokens: the admin theme is stable and
  // independent from storefront design settings.
  useEffect(() => {
    if (isAdminRoute) return undefined;
    const vars = buildStorefrontCssVariables(t, 'light');
    const root = document.documentElement;
    Object.entries(vars).forEach(([key, value]) => root.style.setProperty(key, value));

    return () => {
      Object.keys(vars).forEach((key) => root.style.removeProperty(key));
    };
  }, [isAdminRoute, t]);

  useEffect(() => {
    if (!previewMode || window.parent === window) return undefined;
    const handler = (event) => {
      if (
        event.origin !== window.location.origin ||
        event.source !== window.parent ||
        event.data?.type !== 'PREVIEW_SETTINGS_UPDATE'
      ) return;
      const nextSettings = event.data.settings;
      if (!nextSettings || typeof nextSettings !== 'object' || Array.isArray(nextSettings)) return;
      previewSettingsRef.current = nextSettings;
      setSettings(nextSettings);
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [previewMode]);

  // Inject critical CSS and package-level asset hints from theme settings.
  useEffect(() => {
    if (isAdminRoute) {
      document.getElementById('theme-critical-css')?.remove();
      return undefined;
    }
    const criticalCss = settings?.theme?.criticalCSS || settings?.theme?.performance?.criticalCSS || buildCriticalThemeCss(t, 'light');
    const styleId = 'theme-critical-css';
    let style = document.getElementById(styleId);

    if (criticalCss) {
      if (!style) {
        style = document.createElement('style');
        style.id = styleId;
        style.setAttribute('data-storefront-performance', 'critical-css');
        document.head.prepend(style);
      }
      style.textContent = criticalCss;
    } else if (style) {
      style.remove();
    }
  }, [isAdminRoute, settings?.theme?.criticalCSS, settings?.theme?.performance?.criticalCSS, t]);

  useEffect(() => {
    if (isAdminRoute) return undefined;
    const perf = settings?.theme?.performance || {};
    const assets = [
      ...(Array.isArray(perf.preloadAssets) ? perf.preloadAssets.map((asset) => ({ ...asset, rel: 'preload' })) : []),
      ...(Array.isArray(perf.prefetchAssets) ? perf.prefetchAssets.map((asset) => ({ ...asset, rel: 'prefetch' })) : []),
      ...(Array.isArray(perf.assetHints) ? perf.assetHints : []),
    ].filter((asset) => asset?.href);

    document.querySelectorAll('link[data-theme-asset-hint="true"]').forEach((node) => node.remove());

    assets.forEach((asset) => {
      const link = document.createElement('link');
      link.setAttribute('data-theme-asset-hint', 'true');
      link.rel = asset.rel || 'preload';
      link.href = asset.href;
      if (asset.as) link.as = asset.as;
      if (asset.type) link.type = asset.type;
      if (asset.crossOrigin) link.crossOrigin = asset.crossOrigin;
      if (asset.media) link.media = asset.media;
      if (asset.fetchPriority) link.fetchPriority = asset.fetchPriority;
      document.head.appendChild(link);
    });

    return () => {
      document.querySelectorAll('link[data-theme-asset-hint="true"]').forEach((node) => node.remove());
    };
  }, [isAdminRoute, settings?.theme?.performance]);

  // Inject custom CSS from admin settings
  useEffect(() => {
    if (isAdminRoute) {
      document.getElementById('admin-custom-css')?.remove();
      return undefined;
    }
    const customCss = settings?.advanced?.customCSS;
    const styleId = 'admin-custom-css';
    let style = document.getElementById(styleId);
    if (customCss) {
      if (!style) {
        style = document.createElement('style');
        style.id = styleId;
        document.head.appendChild(style);
      }
      style.textContent = customCss;
    } else if (style) {
      style.remove();
    }
  }, [isAdminRoute, settings?.advanced?.customCSS]);

  // Inject custom Head & Body scripts from admin settings
  useEffect(() => {
    if (isAdminRoute || previewMode) return undefined;
    const headScripts = settings?.advanced?.headScripts;
    const bodyScripts = settings?.advanced?.bodyScripts;

    const injectHtmlSnippet = (htmlString, targetContainer, scriptClass) => {
      const existing = targetContainer.querySelectorAll(`.${scriptClass}`);
      existing.forEach(el => el.remove());

      if (!htmlString || !htmlString.trim()) {
        return;
      }

      try {
        const parser = new DOMParser();
        const doc = parser.parseFromString(`<div>${htmlString}</div>`, 'text/html');
        const parsedContainer = doc.querySelector('div');

        if (!parsedContainer) return;

        const nodes = Array.from(parsedContainer.childNodes);
        for (const node of nodes) {
          if (node.nodeType === Node.ELEMENT_NODE) {
            let newEl;
            if (node.nodeName.toLowerCase() === 'script') {
              newEl = document.createElement('script');
              for (const attr of Array.from(node.attributes)) {
                newEl.setAttribute(attr.name, attr.value);
              }
              newEl.textContent = node.textContent;
            } else {
              newEl = node.cloneNode(true);
            }

            if (newEl && newEl.nodeType === Node.ELEMENT_NODE) {
              newEl.classList.add(scriptClass);
              targetContainer.appendChild(newEl);
            }
          }
        }
      } catch (err) {
        console.error(`Error injecting script for ${scriptClass}:`, err);
      }
    };

    injectHtmlSnippet(headScripts, document.head, 'admin-head-script');
    injectHtmlSnippet(bodyScripts, document.body, 'admin-body-script');

    return () => {
      document.head.querySelectorAll('.admin-head-script').forEach(el => el.remove());
      document.body.querySelectorAll('.admin-body-script').forEach(el => el.remove());
    };
  }, [isAdminRoute, previewMode, settings?.advanced?.headScripts, settings?.advanced?.bodyScripts]);

  return (
    <SettingsContext.Provider value={value}>
      <DesignTokensContext.Provider value={designTokens}>
        <ThemeProvider theme={themeConfig}>
          <CssBaseline />
          {loading ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh' }}>
              <CircularProgress />
            </Box>
          ) : children}
        </ThemeProvider>
      </DesignTokensContext.Provider>
    </SettingsContext.Provider>
  );
};
