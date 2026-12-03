import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';

const require = createRequire(import.meta.url);
const { DesignDraft, DesignDraftVersion, DesignDraftArchive, Setting, sequelize } = require('../../src/modules');
afterEach(() => vi.restoreAllMocks());
const AuditService = require('../../src/modules/audit/audit.service');
const DesignDraftService = require('../../src/modules/settings/designDraft.service');
const SettingsService = require('../../src/modules/settings/settings.service');

describe('Design draft safety', () => {
  it('uses a selected React template as the source even when an old draft has native template metadata', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const payload = [{ group: 'storefrontDesign', key: 'reactTheme', value: 'the-spray-theory' }];
    const draft = {
      status: 'draft', revision: 4, payload,
      baseSnapshot: { templateSource: { kind: 'builtin', name: 'Orbi Seeds' } },
      toJSON() { return { ...this }; },
      update: vi.fn(async function (values) { Object.assign(this, values); return this; }),
    };
    vi.spyOn(sequelize, 'transaction').mockImplementation(async fn => fn(transaction));
    vi.spyOn(DesignDraft, 'findOne').mockResolvedValue(draft);
    vi.spyOn(Setting, 'findAll').mockResolvedValue([]);
    vi.spyOn(AuditService, 'log').mockResolvedValue();

    expect((await DesignDraftService.getDraft()).draft.templateSource).toEqual({ kind: 'builtin', name: 'The Spray Theory' });
    await DesignDraftService.saveDraft({ settings: payload, expectedRevision: 4 }, { id: 'user' });
    expect(draft.baseSnapshot.templateSource).toEqual({ kind: 'builtin', name: 'The Spray Theory' });
  });

  it('creates independent named drafts and clones the source navigation', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const selectedLinks = [{ label: 'Catalog', url: '/products' }];
    vi.spyOn(sequelize, 'transaction').mockImplementation(async (fn) => fn(transaction));
    vi.spyOn(SettingsService, 'getGroupDefaults').mockReturnValue({});
    vi.spyOn(Setting, 'findAll').mockResolvedValue([{ group: 'nav', key: 'headerLinks', value: [] }]);
    vi.spyOn(DesignDraft, 'findOne').mockResolvedValue({
      status: 'draft', baseSnapshot: {}, payload: [{ group: 'nav', key: 'headerLinks', value: selectedLinks }],
    });
    vi.spyOn(DesignDraft, 'create').mockImplementation(async (values) => ({ toJSON: () => ({ ...values }) }));
    const first = await DesignDraftService.createNamedDraft({ name: 'Summer' }, { id: 'user' });
    const second = await DesignDraftService.createNamedDraft({ name: 'Winter', sourceDraftKey: first.draftKey }, { id: 'user' });
    expect(first.draftKey).not.toBe(second.draftKey);
    expect(first.name).toBe('Summer');
    expect(second.name).toBe('Winter');
    expect(second.payload).toEqual([{ group: 'nav', key: 'headerLinks', operation: 'upsert', value: selectedLinks }]);
    expect(DesignDraft.findOne).toHaveBeenCalledWith(expect.objectContaining({ where: { draftKey: first.draftKey } }));
  });

  it.each([
    { draftRevision: 1, lastPublishedRevision: 46, expected: 47 },
    { draftRevision: 46, lastPublishedRevision: 46, expected: 47 },
    { draftRevision: 50, lastPublishedRevision: 46, expected: 50 },
    { draftRevision: 1, lastPublishedRevision: null, expected: 1 },
  ])('publishes above retained history without reusing a revision: %j', async ({ draftRevision, lastPublishedRevision, expected }) => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const draft = {
      id: 'draft', status: 'draft', revision: draftRevision, payload: [], baseSnapshot: {},
      toJSON() { return { revision: this.revision, status: this.status }; },
      update: vi.fn(async function (values) { Object.assign(this, values); return this; }),
    };
    vi.spyOn(sequelize, 'transaction').mockImplementation(async (fn) => fn(transaction));
    vi.spyOn(DesignDraft, 'findOne').mockResolvedValue(draft);
    vi.spyOn(Setting, 'findAll').mockResolvedValue([]);
    vi.spyOn(DesignDraftVersion, 'max').mockResolvedValue(lastPublishedRevision);
    vi.spyOn(DesignDraftVersion, 'create').mockImplementation(async (values) => ({ toJSON: () => values }));
    vi.spyOn(AuditService, 'log').mockResolvedValue();
    const result = await DesignDraftService.publishDraft({ expectedRevision: draftRevision }, { id: 'user' });
    expect(DesignDraft.findOne).toHaveBeenCalledWith(expect.objectContaining({ transaction, lock: 'UPDATE' }));
    expect(DesignDraftVersion.max).toHaveBeenCalledWith('revision', { where: { draftKey: 'store' }, transaction });
    expect(result.version.revision).toBe(expected);
    expect(result.draft.revision).toBe(expected + 1);
    expect(result.published).toBe(true);
  });

  it('reports stale live settings on load without modifying the saved draft', async () => {
    const draft = { status: 'draft', revision: 46, baseSnapshot: { theme: { primaryColor: '#000000' } }, payload: [{ group: 'theme', key: 'primaryColor', value: '#111111' }], toJSON() { return { ...this }; } };
    vi.spyOn(DesignDraft, 'findOne').mockResolvedValue(draft);
    vi.spyOn(Setting, 'findAll').mockResolvedValue([{ group: 'theme', key: 'primaryColor', value: '#ffffff' }]);
    const result = await DesignDraftService.getDraft();
    expect(result.conflicts).toEqual([{ group: 'theme', key: 'primaryColor' }]);
    expect(result.draft.revision).toBe(46);
    expect(result.draft).not.toHaveProperty('baseSnapshot');
  });

  it('does not discard a draft edited in another session', async () => {
    const destroy = vi.fn();
    vi.spyOn(sequelize, 'transaction').mockImplementation(async (fn) => fn({ LOCK: { UPDATE: 'UPDATE' } }));
    vi.spyOn(DesignDraft, 'findOne').mockResolvedValue({ status: 'draft', revision: 47, destroy, toJSON: () => ({ revision: 47 }) });
    await expect(DesignDraftService.discardDraft({ id: 'user' }, 46)).rejects.toMatchObject({ code: 'DRAFT_CONFLICT' });
    expect(destroy).not.toHaveBeenCalled();
  });

  it('archives before deleting a discarded draft and preserves it if archiving fails', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const destroy = vi.fn();
    vi.spyOn(sequelize, 'transaction').mockImplementation(async (fn) => fn(transaction));
    vi.spyOn(DesignDraft, 'findOne').mockResolvedValue({
      id: 'draft', draftKey: 'store', status: 'draft', revision: 4, payload: [], baseSnapshot: {}, destroy,
    });
    vi.spyOn(DesignDraftArchive, 'create').mockRejectedValue(new Error('archive failed'));
    await expect(DesignDraftService.discardDraft({ id: 'user' }, 4)).rejects.toThrow('archive failed');
    expect(DesignDraftArchive.create).toHaveBeenCalledWith(expect.objectContaining({ revision: 4, archivedBy: 'user' }), { transaction });
    expect(destroy).not.toHaveBeenCalled();
  });

  it('restores an archive at the next revision against the fresh live snapshot', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const draft = { id: 'draft', status: 'draft', revision: 8, update: vi.fn(async function (values) { Object.assign(this, values); return this; }), toJSON() { return { ...this }; } };
    vi.spyOn(sequelize, 'transaction').mockImplementation(async (fn) => fn(transaction));
    vi.spyOn(DesignDraftArchive, 'findOne').mockResolvedValue({ id: 'archive', revision: 3, payload: [{ group: 'theme', key: 'primaryColor', value: '#111' }], baseSnapshot: { ignored: true } });
    vi.spyOn(DesignDraftArchive, 'create').mockResolvedValue({});
    vi.spyOn(DesignDraft, 'findOne').mockResolvedValue(draft);
    vi.spyOn(Setting, 'findAll').mockResolvedValue([{ group: 'theme', key: 'primaryColor', value: '#fff' }]);
    const auditLog = vi.spyOn(AuditService, 'log').mockResolvedValue();
    const result = await DesignDraftService.restoreArchivedDraft({ archiveId: 'archive', expectedRevision: 8 }, { id: 'user' });
    expect(draft.update).toHaveBeenCalledWith(expect.objectContaining({ revision: 9, baseSnapshot: { theme: { primaryColor: '#fff' } }, payload: [{ group: 'theme', key: 'primaryColor', value: '#111', operation: 'upsert' }] }), { transaction });
    expect(result.draft.baseSnapshot).toBeUndefined();
    expect(auditLog).toHaveBeenCalledWith(expect.objectContaining({ changes: expect.objectContaining({ action: 'restore-archive', archiveId: 'archive' }) }), transaction);
  });

  it('does not replace a draft or log a restore if archiving the current draft fails', async () => {
    const transaction = { LOCK: { UPDATE: 'UPDATE' } };
    const update = vi.fn();
    vi.spyOn(sequelize, 'transaction').mockImplementation(async (fn) => fn(transaction));
    vi.spyOn(DesignDraftArchive, 'findOne').mockResolvedValue({ id: 'archive', revision: 2, payload: [] });
    vi.spyOn(DesignDraftArchive, 'create').mockRejectedValue(new Error('archive failed'));
    vi.spyOn(DesignDraft, 'findOne').mockResolvedValue({ status: 'draft', revision: 8, update });
    const auditLog = vi.spyOn(AuditService, 'log').mockResolvedValue();
    await expect(DesignDraftService.restoreArchivedDraft({ archiveId: 'archive', expectedRevision: 8 }, { id: 'user' })).rejects.toThrow('archive failed');
    expect(update).not.toHaveBeenCalled();
    expect(auditLog).not.toHaveBeenCalled();
  });

  it('omits archive payload and base snapshot from archive metadata', async () => {
    const row = { toJSON: () => ({ id: 'archive', payload: ['private'], baseSnapshot: { private: true }, revision: 3 }) };
    vi.spyOn(DesignDraftArchive, 'findAll').mockResolvedValue([row]);
    const result = await DesignDraftService.getArchivedDrafts();
    expect(DesignDraftArchive.findAll).toHaveBeenCalledWith(expect.objectContaining({ attributes: { exclude: ['payload', 'baseSnapshot'] } }));
    expect(result.archives[0]).not.toHaveProperty('payload');
    expect(result.archives[0]).not.toHaveProperty('baseSnapshot');
  });

  it('ignores object key order but preserves array order when comparing live settings', () => {
    const payload = [{ group: 'homepage', key: 'sections', value: [{ id: 'draft' }] }];
    expect(DesignDraftService.findPublishConflicts(
      { homepage: { sections: [{ id: 'hero', enabled: true }] } },
      { homepage: { sections: [{ enabled: true, id: 'hero' }] } },
      payload,
    )).toEqual([]);
    expect(DesignDraftService.findPublishConflicts(
      { homepage: { sections: [{ id: 'hero' }, { id: 'footer' }] } },
      { homepage: { sections: [{ id: 'footer' }, { id: 'hero' }] } },
      payload,
    )).toEqual([{ group: 'homepage', key: 'sections' }]);
  });

  it('allows live changes that already match the desired draft value', () => {
    expect(DesignDraftService.findPublishConflicts(
      { theme: { primaryColor: '#000000' } },
      { theme: { primaryColor: '#ffffff' } },
      [{ group: 'theme', key: 'primaryColor', value: '#ffffff' }],
    )).toEqual([]);
  });

  it('allows a reset when the live override has already been removed', () => {
    expect(DesignDraftService.findPublishConflicts(
      { theme: { radius: 12 } },
      {},
      [{ group: 'theme', key: 'radius', operation: 'delete' }],
    )).toEqual([]);
  });

  it('accepts Designer settings and rejects operational groups', () => {
    expect(DesignDraftService.normalizePayload([
      { group: 'theme', key: 'primaryColor', value: '#0f766e' },
      { group: 'advanced', key: 'customCSS', value: '.card { color: red; }' },
    ])).toHaveLength(2);

    expect(() => DesignDraftService.normalizePayload([
      { group: 'payments', key: 'codEnabled', value: true },
    ])).toThrow(/not allowed/);
  });

  it('only permits custom CSS in the advanced group', () => {
    expect(() => DesignDraftService.normalizePayload([
      { group: 'advanced', key: 'scripts', value: '<script />' },
    ])).toThrow(/not allowed/);
  });

  it.each(['default', 'alternate'])('validates block placement for the %s Product template', (template) => {
    const entry = (productPlacement) => {
      const sections = [{ type: 'product-info', heroBlocks: [{ productPlacement }] }];
      return template === 'default' ? { group: 'productPage', key: 'sections', value: sections } : {
        group: 'productPage', key: 'alternateTemplates', value: [{
          id: 'b44157f1-27e9-4afc-82cb-2c3698403af4', name: 'Seeds', productSlugs: [], settings: { sections },
        }],
      };
    };
    expect(DesignDraftService.normalizePayload([entry('after-details')])).toHaveLength(1);
    expect(() => DesignDraftService.normalizePayload([entry('invalid')])).toThrow(/Invalid product block placement/);
  });

  it('normalizes reset operations and keeps the last operation per setting', () => {
    const payload = DesignDraftService.normalizePayload([
      { group: 'theme', key: 'radius', value: 12 },
      { group: 'theme', key: 'radius', operation: 'delete' },
    ]);

    expect(payload).toEqual([{ group: 'theme', key: 'radius', operation: 'delete' }]);
  });

  it('preserves an explicit Details order and rejects duplicate entries', () => {
    const entry = (detailsBlockOrder) => ({ group: 'productPage', key: 'sections', value: [{
      id: 'prod-info', type: 'product-info', detailsBlockOrder, heroBlocks: [{ id: 'care', type: 'text' }],
    }] });
    const valid = entry(['title', 'description', 'custom:care', 'purchase']);
    expect(DesignDraftService.normalizePayload([valid])[0].value).toEqual(valid.value);
    expect(() => DesignDraftService.normalizePayload([entry(['purchase', 'purchase'])])).toThrow(/Invalid product details order/);
  });

  it('freezes the published payload at the draft revision before incrementing it', () => {
    const publishedAt = new Date('2026-09-23T12:00:00.000Z');
    expect(DesignDraftService.buildPublishedVersion({
      revision: 7,
      payload: [{ group: 'theme', key: 'primaryColor', value: '#0f766e' }],
    }, 'user-1', publishedAt)).toEqual({
      draftKey: 'store',
      revision: 7,
      payload: [{ group: 'theme', key: 'primaryColor', value: '#0f766e' }],
      publishedAt,
      publishedBy: 'user-1',
    });
  });

  it('detects live changes that conflict with the draft base snapshot', () => {
    const conflicts = DesignDraftService.findPublishConflicts(
      { theme: { primaryColor: '#0f766e' } },
      { theme: { primaryColor: '#be123c' } },
      [{ group: 'theme', key: 'primaryColor', value: '#111827' }],
    );

    expect(conflicts).toEqual([{ group: 'theme', key: 'primaryColor' }]);
  });

  it('detects a live override added after the draft started', () => {
    const conflicts = DesignDraftService.findPublishConflicts(
      { theme: {} },
      { theme: { radius: 16 } },
      [{ group: 'theme', key: 'radius', value: 12 }],
    );

    expect(conflicts).toEqual([{ group: 'theme', key: 'radius' }]);
  });

  it('allows publishing when the live base remains unchanged', () => {
    const conflicts = DesignDraftService.findPublishConflicts(
      { theme: { primaryColor: '#0f766e' } },
      { theme: { primaryColor: '#0f766e' } },
      [{ group: 'theme', key: 'primaryColor', value: '#111827' }],
    );

    expect(conflicts).toEqual([]);
  });

  it('protects a staged reset when the live override changes', () => {
    const conflicts = DesignDraftService.findPublishConflicts(
      { theme: { radius: 12 } },
      { theme: { radius: 16 } },
      [{ group: 'theme', key: 'radius', operation: 'delete' }],
    );

    expect(conflicts).toEqual([{ group: 'theme', key: 'radius' }]);
  });
});
