import { describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createPresetStarter } from '../../components/admin/themes/reactThemeSource';
import { createDemoApi } from '../../../workshop/demo-api.mjs';
import featureRegistry from '../../../../shared/platform-features.json';

const presets = import.meta.glob('../../../../server/src/modules/theme/builtin/*.theme.json', { eager: true, import: 'default' });
const exportedData = source => JSON.parse(source.trim().slice('export default '.length, -1));

describe('React source exports', () => {
  it.each(Object.values(presets))('generates a complete starter for $meta.slug', preset => {
    const { id, files } = createPresetStarter(preset);
    const definition = exportedData(files['theme.js']);
    const inherited = exportedData(files['preset.js']);
    expect(id).toBe(`${preset.meta.slug}-react`);
    expect(definition.id).toBe(id);
    expect(files[definition.thumbnail]).toBeTruthy();
    expect(files['index.jsx']).toContain("import preset from './preset'");
    expect(files['components/Header.jsx']).toContain('slots.template');
    expect(files['pages/HomePage.jsx']).toContain('regions.home');
    expect(files['pages/ProductPage.jsx']).toContain('slots.purchase');
    expect(files['theme.css']).toContain(`[data-react-store-theme="${id}"]`);
    expect(inherited.design).toEqual(preset.design);
    expect(inherited.layout).toEqual(preset.layout);
    expect(inherited.storefrontDesign).toEqual(preset.storefrontDesign);
    expect(inherited).not.toHaveProperty('dataSources');
  });

  it('includes workshop sample replies and keeps new demo enquiries in their own session', async () => {
    const directory = mkdtempSync(join(tmpdir(), 'workshop-enquiries-'));
    try {
      mkdirSync(join(directory, 'shared'));
      writeFileSync(join(directory, 'shared/platform-features.json'), JSON.stringify(featureRegistry));
      writeFileSync(join(directory, 'workshop.json'), JSON.stringify({ themeId: 'demo', name: 'Demo', catalogue: 'seeds' }));
      const api = createDemoApi(directory);
      const request = async (url, { method = 'GET', session = 'shopper', body } = {}) => {
        const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
          url, method, headers: { 'content-type': 'application/json', 'x-session-id': session },
        });
        const res = {
          writeHead(status) { this.status = status; },
          end(contents) { this.body = JSON.parse(contents); },
        };
        await api(req, res, () => { throw new Error('Expected a workshop API response'); });
        return res;
      };
      const { body: me } = await request('/api/users/me');
      expect(me.data.permissions).toContain('account.self');
      const sample = await request('/api/enquiries/mine?limit=1');
      expect(sample.body.meta).toMatchObject({ total: 2, totalPages: 2 });
      expect(sample.body.data[0].replies[0].message).toBe('Yes, it is in stock.');

      const submitted = await request('/api/enquiries', { method: 'POST', body: { message: 'A new demo enquiry' } });
      expect(submitted.status).toBe(201);
      const history = await request('/api/enquiries/mine');
      expect(history.body.data[0]).toMatchObject({ id: submitted.body.data.enquiry.id, status: 'pending' });
      expect((await request('/api/enquiries/mine', { session: 'another' })).body.meta.total).toBe(2);
      await request('/api/auth/logout', { method: 'POST' });
      expect((await request('/api/enquiries/mine')).status).toBe(401);
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  });
});
