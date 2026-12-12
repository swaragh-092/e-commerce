import { useCallback, useContext, useState } from 'react';
import { Alert, Button, Chip, Divider, FormControlLabel, Link as MuiLink, MenuItem, Paper, Stack, Switch, TextField, Typography } from '@mui/material';
import { Link, useParams } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import { hasPermission, PERMISSIONS } from '../../utils/permissions';
import SupportThread, { SupportPager } from '../../components/support/SupportThread';
import { adminSupport, statusLabels, supportError, supportGet, supportWrite, useSupportResource } from '../../components/support/supportApi';

export function SupportQueue() {
  const [scope, setScope] = useState('all');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const load = useCallback(() => supportGet(`${adminSupport}/requests`, { scope, status: status || undefined, page }), [scope, status, page]);
  const loadMetrics = useCallback(() => supportGet(`${adminSupport}/metrics`), []);
  const { data, error } = useSupportResource(load);
  const { data: metrics } = useSupportResource(loadMetrics);

  return <Stack spacing={2}>
    <Typography variant="h4" component="h1">Customer support</Typography>
    {metrics && <Paper variant="outlined" sx={{ p: 2 }}>
      <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap">
        <Chip label={`Requests ${metrics.total}`} />
        <Chip label={metrics.reply_seconds == null ? 'No staff replies yet' : `Average first reply ${Math.round(metrics.reply_seconds / 60)} min`} />
        {metrics.oldest_unassigned && <Chip label={`Oldest unassigned ${new Date(metrics.oldest_unassigned).toLocaleString()}`} />}
        <Chip label={`Reopened ${metrics.total ? Math.round(metrics.reopened / metrics.total * 100) : 0}%`} />
        <Chip label={`Email delivery issues ${metrics.failed}`} />
      </Stack>
      {metrics.topics && <Typography variant="body2" sx={{ mt: 1 }}>
        {Object.entries(metrics.topics).map(([topic, total]) => `${topic} (${total})`).join(' · ')}
      </Typography>}
    </Paper>}
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
      <TextField select label="Assignment" value={scope} onChange={e => { setScope(e.target.value); setPage(0); }} sx={{ minWidth: 180 }}>
        <MenuItem value="all">All requests</MenuItem>
        <MenuItem value="unassigned">Unassigned</MenuItem>
        <MenuItem value="mine">Assigned to me</MenuItem>
      </TextField>
      <TextField select label="Status" value={status} onChange={e => { setStatus(e.target.value); setPage(0); }} sx={{ minWidth: 180 }}>
        <MenuItem value="">All statuses</MenuItem>
        {Object.entries(statusLabels).map(([value, label]) => <MenuItem value={value} key={value}>{label}</MenuItem>)}
      </TextField>
    </Stack>
    {error && <Alert severity="error">{error}</Alert>}
    {data?.length === 0 && <Typography>No requests match these filters.</Typography>}
    {data?.slice(0, 50).map(ticket => <Paper key={ticket.id} variant="outlined" sx={{ p: 2 }}>
      <MuiLink component={Link} to={`/admin/support/${ticket.id}`}>{ticket.topic}</MuiLink>
      <Typography variant="body2" color="text.secondary">
        {statusLabels[ticket.status]} · {ticket.assignee_id ? 'Assigned' : 'Unassigned'} · {new Date(ticket.updated_at).toLocaleString()}
      </Typography>
    </Paper>)}
    <SupportPager page={page} setPage={setPage} more={data?.length > 50} />
  </Stack>;
}

export function StaffSupportThread() {
  const { id } = useParams();
  const { user } = useContext(AuthContext);
  const canManage = hasPermission(user, PERMISSIONS.SUPPORT_MANAGE);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [failure, setFailure] = useState('');
  const [busy, setBusy] = useState(false);
  const endpoint = `${adminSupport}/requests/${id}`;
  const refresh = () => setRevision(value => value + 1);
  const load = useCallback(() => supportGet(endpoint, { page }), [endpoint, page, revision]);
  const loadStaff = useCallback(() => supportGet(`${adminSupport}/assignees`), []);
  const { data, error } = useSupportResource(load);
  const { data: staff, error: staffError } = useSupportResource(canManage ? loadStaff : null);

  async function update(change) {
    setBusy(true);
    setFailure('');
    try {
      await supportWrite('patch', endpoint, { ...change, expected: data.revision });
    } catch (err) {
      setFailure(supportError(err));
    } finally {
      setBusy(false);
      refresh();
    }
  }

  return <Stack spacing={2}>
    <MuiLink component={Link} to="/admin/support">Customer support</MuiLink>
    {(error || failure || staffError) && <Alert severity="error">{error || failure || staffError}</Alert>}
    {data && <>
      <Typography>{data.email}</Typography>
      {data.order && <Paper variant="outlined" sx={{ p: 2 }}>
        <MuiLink component={Link} to={`/admin/orders/${data.order.id}`}>Order {data.order.orderNumber}</MuiLink>
        <Typography variant="body2">Order status {data.order.status}{data.order.Payment && ` · Payment ${data.order.Payment.status}`}</Typography>
      </Paper>}
      {data.deliveries.some(item => ['failed', 'skipped'].includes(item.status)) &&
        <Alert severity="warning">An email alert could not be delivered. The conversation is available here.</Alert>}
      {canManage && <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField select label="Status" value={data.status} onChange={e => update({ status: e.target.value })} disabled={busy} sx={{ minWidth: 180 }}>
          {Object.entries(statusLabels).map(([value, label]) => <MenuItem value={value} key={value}>{label}</MenuItem>)}
        </TextField>
        <TextField select label="Assignee" value={data.assignee_id || ''} onChange={e => update({ assignee: e.target.value || null })}
          disabled={busy || !staff} sx={{ minWidth: 220 }}>
          <MenuItem value="">Unassigned</MenuItem>
          {data.assignee_id && !staff?.some(member => member.id === data.assignee_id) &&
            <MenuItem value={data.assignee_id} disabled>Current assignee unavailable</MenuItem>}
          {staff?.map(member => <MenuItem value={member.id} key={member.id}>{member.email}</MenuItem>)}
        </TextField>
      </Stack>}
      <SupportThread thread={data} endpoint={endpoint} refresh={refresh} canReply={canManage} page={page} setPage={setPage} />
    </>}
  </Stack>;
}

export function SupportSettings() {
  const load = useCallback(() => supportGet(`${adminSupport}/settings`), []);
  const { data, error } = useSupportResource(load);
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return <Typography>Loading support settings…</Typography>;
  return <SupportSettingsForm initial={data} />;
}

function SupportSettingsForm({ initial }) {
  const [form, setForm] = useState(initial);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (key, value) => {
    setSaved(false);
    setForm(previous => ({ ...previous, [key]: value }));
  };
  const updateItem = (key, index, change) => set(key, form[key].map((item, position) => position === index ? { ...item, ...change } : item));

  function moveTopic(index, direction) {
    const topics = [...form.topics];
    [topics[index], topics[index + direction]] = [topics[index + direction], topics[index]];
    set('topics', topics);
  }

  async function save(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      setForm(await supportWrite('put', `${adminSupport}/settings`, form));
      setSaved(true);
    } catch (err) {
      setError(supportError(err));
    } finally {
      setBusy(false);
    }
  }

  return <Stack component="form" spacing={2} onSubmit={save} sx={{ maxWidth: 760 }}>
    <Typography variant="h4" component="h1">Support settings</Typography>
    <Typography color="text.secondary">Superadmins can pause or resume intake in Platform Features.</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    {saved && <Alert severity="success">Support settings saved.</Alert>}
    <TextField label="Help title" required value={form.title} onChange={e => set('title', e.target.value)} inputProps={{ maxLength: 120 }} />
    <TextField label="Help introduction" multiline value={form.intro} onChange={e => set('intro', e.target.value)} inputProps={{ maxLength: 1500 }} />
    {[
      ['guest', 'Accept verified guest requests'], ['footer', 'Show Help in the footer'],
      ['account', 'Show Help in customer accounts'], ['order', 'Show Get help on order details'],
    ].map(([key, label]) => <FormControlLabel key={key} label={label}
      control={<Switch checked={form[key]} onChange={e => set(key, e.target.checked)} />} />)}
    <Divider />
    <Typography variant="h6" component="h2">Request topics</Typography>
    {form.topics.map((topic, index) => <Stack key={topic.id} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
      <TextField label={`Topic ${index + 1}`} required fullWidth value={topic.label}
        onChange={e => updateItem('topics', index, { label: e.target.value })} inputProps={{ maxLength: 120 }} />
      <FormControlLabel label="Active" control={<Switch checked={topic.enabled}
        onChange={e => updateItem('topics', index, { enabled: e.target.checked })} />} />
      <Button disabled={!index} onClick={() => moveTopic(index, -1)}>Up</Button>
      <Button disabled={index === form.topics.length - 1} onClick={() => moveTopic(index, 1)}>Down</Button>
    </Stack>)}
    <Button disabled={form.topics.length >= 30} onClick={() => set('topics', [...form.topics,
      { id: crypto.randomUUID(), label: '', enabled: true }])}>Add topic</Button>
    <Divider />
    <Typography variant="h6" component="h2">Frequently asked questions</Typography>
    {form.faqs.map((faq, index) => <Paper key={index} variant="outlined" sx={{ p: 2 }}>
      <Stack spacing={1}>
        <TextField label="Question" required value={faq.question} inputProps={{ maxLength: 200 }}
          onChange={e => updateItem('faqs', index, { question: e.target.value })} />
        <TextField label="Answer" required multiline value={faq.answer} inputProps={{ maxLength: 3000 }}
          onChange={e => updateItem('faqs', index, { answer: e.target.value })} />
        <Button onClick={() => set('faqs', form.faqs.filter((_, position) => position !== index))}>Remove question</Button>
      </Stack>
    </Paper>)}
    <Button disabled={form.faqs.length >= 20} onClick={() => set('faqs', [...form.faqs, { question: '', answer: '' }])}>Add question</Button>
    <Button variant="contained" type="submit" disabled={busy}>Save support settings</Button>
  </Stack>;
}
