import { useEffect, useState } from 'react';
import { Alert, Button, Checkbox, FormControlLabel, MenuItem, Paper, Stack, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import { Link } from 'react-router-dom';
import { v4 as uuid } from 'uuid';
import { useAuth } from '../../hooks/useAuth';
import { PERMISSIONS } from '../../utils/permissions';
import { getShippingHealth, applyItemProfile, getShippingHistory } from '../../services/adminService';
import { getSettingsGroup, updateSettingsBulk } from '../../services/settingsService';

const labels = { weightGrams: 'Weight (g)', lengthCm: 'Length (cm)', breadthCm: 'Breadth (cm)', heightCm: 'Height (cm)', noMatchingBox: 'No box fits' };
const fields = Object.keys(labels).slice(0, 4);
const values = row => Object.fromEntries(fields.map(key => [key, Number(row[key])]));
const empty = { name: '', weightGrams: '', lengthCm: '', breadthCm: '', heightCm: '' };
const blocked = row => row.issues.length || row.blockedVariants.length;
const display = row => [row.weightGrams ?? '—', ...fields.slice(1).map(k => row[k] ?? '—')].join(' / ');

export default function ShippingHealth() {
  const { hasPermission } = useAuth();
  const canEdit = hasPermission(PERMISSIONS.PRODUCTS_UPDATE);
  const canReadOrders = hasPermission(PERMISSIONS.ORDERS_READ);
  const [rows, setRows] = useState([]);
  const [history, setHistory] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [draft, setDraft] = useState(empty);
  const [selected, select] = useState([]);
  const [profileId, choose] = useState('');
  const [replace, setReplace] = useState(false);
  const [packMode, setPackMode] = useState('keep');
  const [verified, verify] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('blocked');
  const [page, setPage] = useState(0);
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const profile = profiles.find(p => p.id === profileId);
  const targets = rows.filter(r => selected.includes(r.id));
  const filtered = rows.filter(r => (filter === 'all' || (filter === 'blocked' ? blocked(r) : r.issues.includes(filter)))
    && [r.name, r.sku, ...r.blockedVariants].join(' ').toLowerCase().includes(search.toLowerCase().trim()));
  useEffect(() => {
    let active = true;
    async function load() {
      setBusy(true);
      setError('');
      select([]);
      verify(false);
      setPage(0);
      const all = [];
      while (active) {
        const { data: { data } } = await getShippingHealth(all.length);
        all.push(...data.rows);
        if (!data.rows.length || all.length >= data.count) break;
      }
      const settings = await getSettingsGroup('shipping');
      if (!active) return;
      setRows(all);
      setProfiles(settings.itemProfiles || []);
      if (canReadOrders) {
        const result = await getShippingHistory();
        if (active) setHistory(result.data.data);
      }
    }
    load().catch(() => { if (active) setError('Could not load shipping health. Check permissions and refresh.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [revision, canReadOrders]);

  async function save(fn) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      refresh(n => n + 1);
    } catch (err) {
      setError(err.response?.data?.error?.message || 'Could not save. Refresh and try again.');
      setBusy(false);
    }
  }

  const saveProfiles = next => updateSettingsBulk([{ group: 'shipping', key: 'itemProfiles', value: next }]);
  const updateSelection = ids => { select(ids); verify(false); };
  const pageRows = filtered.slice(page * 25, (page + 1) * 25);
  return <Stack spacing={2}>
    <Typography variant="h6">Shipping health</Typography>
    <Typography>{busy ? 'Checking products…' : `${rows.filter(blocked).length} of ${rows.length} enabled, published physical products need attention`}</Typography>
    <Button sx={{ alignSelf: 'start' }} disabled={busy} onClick={() => refresh(n => n + 1)}>Refresh checks</Button>
    {error && <Alert severity="error">{error}</Alert>}
    {notice && <Alert severity="success">{notice}</Alert>}
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography variant="subtitle1">Reusable item measurements</Typography>
      <Typography variant="body2">Measure one sale unit without the shipping box. Applying a profile copies its values to products. Future profile changes do not change saved measurements.</Typography>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={1} mt={2}>
        {Object.keys(empty).map(key => <TextField key={key} size="small" label={labels[key] || 'Profile name'}
          type={key === 'name' ? 'text' : 'number'} value={draft[key]} onChange={e => setDraft({ ...draft, [key]: e.target.value })} />)}
        <Button disabled={busy || !draft.name.trim() || fields.some(k => !(Number(draft[k]) > (k === 'weightGrams' ? 0 : 0.5)))}
          onClick={() => save(async () => {
            const id = uuid();
            await saveProfiles([...profiles, { id, name: draft.name.trim(), ...values(draft) }]);
            choose(id);
            setDraft(empty);
            setNotice('Profile saved.');
          })}>Save profile</Button>
      </Stack>
    </Paper>
    <Stack direction={{ xs: 'column', md: 'row' }} spacing={2}>
      <TextField size="small" label="Product or SKU" value={search} onChange={e => { setSearch(e.target.value); setPage(0); updateSelection([]); }} />
      <TextField select size="small" label="Show" value={filter} onChange={e => { setFilter(e.target.value); setPage(0); updateSelection([]); }}>
        <MenuItem value="blocked">Needs attention</MenuItem>
        <MenuItem value="all">All physical products</MenuItem>
        {Object.entries(labels).map(([key, label]) => <MenuItem key={key} value={key}>{label} · {rows.filter(r => r.issues.includes(key)).length}</MenuItem>)}
      </TextField>
    </Stack>
    <TableContainer><Table size="small">
      <TableHead><TableRow><TableCell>Product</TableCell><TableCell>SKU</TableCell><TableCell>g / L / B / H (cm)</TableCell><TableCell>Packing</TableCell><TableCell>Check</TableCell></TableRow></TableHead>
      <TableBody>{pageRows.map(r => <TableRow key={r.id}>
        <TableCell>{canEdit && <Checkbox inputProps={{ 'aria-label': r.name }} checked={selected.includes(r.id)} disabled={busy}
          onChange={e => updateSelection(e.target.checked ? [...selected, r.id] : selected.filter(id => id !== r.id))} />}
          <Link to={`/admin/products/${r.id}/edit`}>{r.name}</Link></TableCell>
        <TableCell>{r.sku}</TableCell><TableCell>{display(r)}</TableCell><TableCell>{r.packingMode}</TableCell>
        <TableCell>{blocked(r) ? r.issues.map(k => labels[k]).join(', ') : 'Ready'}
          {r.blockedVariants.length > 0 && <div>Check variants {r.blockedVariants.join(', ')}</div>}</TableCell>
      </TableRow>)}</TableBody>
    </Table></TableContainer>
    <Stack direction="row" alignItems="center">
      <Button disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
      <Typography>{filtered.length ? page * 25 + 1 : 0}–{page * 25 + pageRows.length} of {filtered.length}</Typography>
      <Button disabled={(page + 1) * 25 >= filtered.length} onClick={() => setPage(page + 1)}>Next</Button>
    </Stack>
    {canEdit && <Stack spacing={1}>
      <TextField select size="small" label="Item profile" value={profile ? profileId : ''} onChange={e => { choose(e.target.value); verify(false); }}>
        <MenuItem value="">Select measurements</MenuItem>
        {profiles.map(p => <MenuItem key={p.id} value={p.id}>{p.name} · {display(p)}</MenuItem>)}
      </TextField>
      {profile && <Button sx={{ alignSelf: 'start' }} disabled={busy} onClick={() => {
        if (window.confirm('Remove this profile? Existing products keep their measurements.')) save(() => saveProfiles(profiles.filter(p => p.id !== profileId)));
      }}>Remove profile</Button>}
      <TextField select size="small" label="Packing preference" value={packMode} onChange={e => { setPackMode(e.target.value); verify(false); }}>
        <MenuItem value="keep">Keep current packing rules</MenuItem>
        <MenuItem value="standard">Allow compatible items to share a box</MenuItem>
        <MenuItem value="separate">One unit per parcel</MenuItem>
      </TextField>
      <FormControlLabel control={<Checkbox checked={replace} onChange={e => { setReplace(e.target.checked); verify(false); }} />} label="Replace existing measurements. Otherwise fill only missing or invalid fields." />
      <Typography variant="body2">Selected ({targets.length}/100) {targets.map(t => t.sku || t.name).join(', ')}. Variant overrides stay in place.</Typography>
      <FormControlLabel control={<Checkbox checked={verified} onChange={e => verify(e.target.checked)} />} label="I verified these measurements and packing rules for every selected product." />
      <Button variant="contained" disabled={busy || !verified || !profile || !targets.length || targets.length > 100} onClick={() => save(async () => {
        const result = await applyItemProfile({ targets: targets.map(({ id, updatedAt }) => ({ id, updatedAt })), profileId, expectedProfile: values(profile), verified, replace, packMode });
        setNotice(`Updated ${result.data.data.count} products. Review remaining variant warnings.`);
        setReplace(false);
        setPackMode('keep');
      })}>Apply to selected products</Button>
    </Stack>}
    {canReadOrders && <>
      <Typography variant="h6">Recent checkout blocks and booking rates</Typography>
      <Typography variant="body2">Latest 100 events. Differences compare carrier estimates at checkout and booking, before final invoices. Customer charges stay unchanged.</Typography>
      {history.length === 0 && <Typography>No recorded events yet.</Typography>}
      {history.map(({ createdAt, changes: c, entity }, i) => <Typography key={i} variant="body2">
        {new Date(createdAt).toLocaleString()} · {entity === 'ShippingBlock' ? c.code : `Shipment ${c.shipmentId} · quoted ${c.quoted ?? 'unknown'} · booking ${c.measured} · difference ${c.difference ?? 'unknown'} INR`}
        {c.products?.map((id, j) => <Link key={j} to={`/admin/products/${id}/edit`}> {rows.find(r => r.id === id)?.name || 'Review product'} </Link>)}
      </Typography>)}
    </>}
  </Stack>;
}
