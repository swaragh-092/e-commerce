import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { assertReactThemeSetting, manifest } = require('../../src/modules/settings/reactThemes');
const { normalizePayload } = require('../../src/modules/settings/designDraft.service');
const { pickPublicGroup } = require('../../src/config/publicSettings');

const { group, selection, configPrefix } = manifest;
const configKey = configPrefix + 'aster-vale';
const config = {
  settings: { brand: 'Aster Vale', accent: '#b4cae7', catalogueImage: 'asset:assets/detail.webp' },
  regions: {
    home: [{ id: 'hero-1', type: 'campaign', enabled: true, settings: { title: 'Draft campaign', image: '/uploads/saved.webp' } }],
    footer: [],
  },
};

describe('Registered React storefront themes', () => {
  it('accepts a draft with the compiled theme selector and editable values', () => {
    expect(normalizePayload([
      { group, key: selection, value: 'aster-vale' },
      { group, key: configKey, value: config },
    ])).toEqual([
      { group, key: selection, operation: 'upsert', value: 'aster-vale' },
      { group, key: configKey, operation: 'upsert', value: config },
    ]);
  });

  it.each([
    [selection, 'unknown-theme', /unavailable/],
    [configPrefix + 'unknown-theme', config, /unavailable/],
    [configKey, { ...config, settings: { accent: 'red' } }, /hex color/],
    [configKey, { ...config, settings: { productLayout: 'unlisted' } }, /listed option/],
    [configKey, { ...config, settings: { catalogueImage: 'asset:assets/missing.webp' } }, /missing/],
    [configKey, { ...config, settings: { shopLink: '//external.example' } }, /valid link/],
    [configKey, { ...config, settings: { calculatePrice: 'text' } }, /unknown setting/i],
    [configKey, { ...config, regions: { footer: config.regions.home } }, /invalid or duplicate/i],
    [configKey, { ...config, regions: { home: [...config.regions.home, ...config.regions.home] } }, /invalid or duplicate/i],
  ])('rejects invalid values for %s with a specific error', (key, value, error) => {
    expect(() => assertReactThemeSetting(key, value)).toThrow(error);
  });

  it('projects configuration only for the selected theme in public settings', () => {
    expect(pickPublicGroup(group, { [configKey]: config })).toEqual({});
    expect(pickPublicGroup(group, {
      [selection]: 'aster-vale', [configKey]: config, [configPrefix + 'retired']: config,
    })).toEqual({ [selection]: 'aster-vale', [configKey]: config });
  });
});
