import { useCallback, useContext, useState } from 'react';
import { Alert, Box, Button, Chip, Divider, FormControlLabel, LinearProgress, Link as MuiLink, MenuItem, Paper, Stack, Switch, Tab, Tabs, TextField, Typography } from '@mui/material';
import ArrowBack from '@mui/icons-material/ArrowBack';
import ChevronRight from '@mui/icons-material/ChevronRight';
import ExpandMore from '@mui/icons-material/ExpandMore';
import { Link, useParams } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import { hasPermission, PERMISSIONS } from '../../utils/permissions';
import SupportThread, { SupportPager } from '../../components/support/SupportThread';
import { adminSupport, statusLabels, supportError, supportGet, supportWrite, useSupportResource } from '../../components/support/supportApi';

const ticketColumns = {
  display: 'grid',
  gridTemplateColumns: { xs: 'minmax(0, 1fr) auto', md: 'minmax(0, 2fr) minmax(0, 1.35fr) minmax(0, 1fr) minmax(0, 1.3fr) auto' },
  columnGap: { xs: 1.5, md: 2 },
  alignItems: 'center',
  px: { xs: 2, md: 3 },
};

function TicketStatus({ status }) {
  const color = status === 'open' ? 'primary' : status === 'waiting' ? 'warning' : 'default';
  return <Chip size="small" variant="outlined" color={color} label={statusLabels[status]} sx={{ maxWidth: '100%' }} />;
}

export function SupportQueue() {
  const [scope, setScope] = useState('all');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(0);
  const load = useCallback(() => supportGet(`${adminSupport}/requests`, { scope, status: status || undefined, page }), [scope, status, page]);
  const loadMetrics = useCallback(() => supportGet(`${adminSupport}/metrics`), []);
  const { data, error } = useSupportResource(load);
  const { data: metrics } = useSupportResource(loadMetrics);

  return <Stack spacing={3}>
    <Box component="header">
      <Typography variant="h4" component="h1" sx={{ fontWeight: 700 }}>Customer support</Typography>
    </Box>
    <Paper variant="outlined" sx={{ minWidth: 0, overflow: 'hidden', borderRadius: 3 }}>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={{ xs: 1, sm: 2 }} alignItems={{ sm: 'center' }}
        justifyContent="space-between" sx={{ px: { xs: 1, sm: 2 }, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
        <Tabs value={scope} onChange={(_, value) => { setScope(value); setPage(0); }}
          aria-label="Assignment" variant="scrollable" scrollButtons="auto" sx={{
            minWidth: 0, '& .MuiTab-root': { minWidth: 0, px: { xs: 0.75, sm: 2 }, textTransform: 'none' },
          }}>
          <Tab value="all" label="All requests" />
          <Tab value="unassigned" label="Unassigned" />
          <Tab value="mine" label="Assigned to me" />
        </Tabs>
        <TextField select size="small" label="Status" value={status}
          onChange={e => { setStatus(e.target.value); setPage(0); }}
          SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}
          sx={{ minWidth: 165, mx: { xs: 1, sm: 0 } }}>
          <MenuItem value="">All statuses</MenuItem>
          {Object.entries(statusLabels).map(([value, label]) => <MenuItem value={value} key={value}>{label}</MenuItem>)}
        </TextField>
      </Stack>
      {!data && !error && <LinearProgress aria-label="Loading requests" />}
      {error && <Alert severity="error" sx={{ m: 2 }}>{error}</Alert>}
      {data?.length === 0 && <Stack spacing={1} alignItems="center" sx={{ textAlign: 'center', py: 6, px: 2 }}>
        <Typography variant="h6" component="h2">No matching requests</Typography>
        {(scope !== 'all' || status) && <Button onClick={() => { setScope('all'); setStatus(''); setPage(0); }}>Clear filters</Button>}
      </Stack>}
      {data?.length > 0 && <>
        <Box aria-hidden="true" sx={{ ...ticketColumns, display: { xs: 'none', md: 'grid' }, py: 1,
          bgcolor: 'action.hover', typography: 'body2', color: 'text.secondary' }}>
          <span>Request</span><span>Status</span><span>Assignment</span><span>Updated</span><Box sx={{ width: 20 }} />
        </Box>
        <Box component="ul" sx={{ p: 0, m: 0, listStyle: 'none' }}>
          {data.slice(0, 50).map(ticket => <Box component="li" key={ticket.id}
            sx={{ '&:not(:last-child)': { borderBottom: 1, borderColor: 'divider' } }}>
            <MuiLink component={Link} to={`/admin/support/${ticket.id}`} underline="none" color="text.primary"
              sx={{ ...ticketColumns, py: 2, rowGap: 0.75, '&:hover, &:focus-visible': { bgcolor: 'action.hover' },
                '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: -2 } }}>
              <Typography component="span" sx={{ fontWeight: 650, overflowWrap: 'anywhere' }}>{ticket.topic}</Typography>
              <Box component="span" sx={{ gridColumn: { xs: 1, md: 'auto' } }}><TicketStatus status={ticket.status} /></Box>
              <Typography component="span" variant="body2" color="text.secondary" sx={{ gridColumn: { xs: 1, md: 'auto' } }}>
                {ticket.assignee_id ? 'Assigned' : 'Unassigned'}
              </Typography>
              <Typography component="time" dateTime={ticket.updated_at} variant="body2" color="text.secondary"
                sx={{ gridColumn: { xs: 1, md: 'auto' } }}>{new Date(ticket.updated_at).toLocaleString()}</Typography>
              <ChevronRight fontSize="small" sx={{ gridColumn: { xs: 2, md: 'auto' }, gridRow: { xs: '1 / 5', md: 'auto' }, color: 'text.secondary' }} />
            </MuiLink>
          </Box>)}
        </Box>
      </>}
      {(page > 0 || data?.length > 50) && <Box sx={{ p: 1.5, borderTop: 1, borderColor: 'divider' }}>
        <SupportPager page={page} setPage={setPage} more={data?.length > 50} />
      </Box>}
    </Paper>
    {metrics && <Box component="details" sx={{ '&[open] summary svg': { transform: 'rotate(180deg)' } }}>
      <Stack component="summary" direction="row" spacing={1} alignItems="center"
        sx={{ cursor: 'pointer', listStyle: 'none', '&::-webkit-details-marker': { display: 'none' }, py: 1 }}>
        <Typography component="span" sx={{ fontWeight: 650 }}>Queue activity</Typography>
        {metrics.failed > 0 && <Chip size="small" color="warning" variant="outlined" label={`${metrics.failed} email delivery issues`} />}
        <ExpandMore fontSize="small" />
      </Stack>
      <Stack direction="row" spacing={2} useFlexGap flexWrap="wrap" sx={{ py: 1 }}>
        <Typography variant="body2">Requests {metrics.total}</Typography>
        <Typography variant="body2">{metrics.reply_seconds == null ? 'No staff replies yet' : `Average first reply ${Math.round(metrics.reply_seconds / 60)} min`}</Typography>
        {metrics.oldest_unassigned && <Typography variant="body2">Oldest unassigned {new Date(metrics.oldest_unassigned).toLocaleString()}</Typography>}
        <Typography variant="body2">Reopened {metrics.total ? Math.round(metrics.reopened / metrics.total * 100) : 0}%</Typography>
      </Stack>
      {metrics.topics && <Typography variant="body2" color="text.secondary">
        {Object.entries(metrics.topics).map(([topic, total]) => `${topic} (${total})`).join(' · ')}
      </Typography>}
    </Box>}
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

  return <Stack spacing={2.5}>
    <Button component={Link} to="/admin/support" startIcon={<ArrowBack fontSize="small" />} sx={{ alignSelf: 'start' }}>
      Back to support queue
    </Button>
    {(error || failure || staffError) && <Alert severity="error">{error || failure || staffError}</Alert>}
    {!data && !error && <LinearProgress aria-label="Loading conversation" />}
    {data && <>
      <Box component="header">
        <Typography variant="h4" component="h1" sx={{ fontWeight: 700, overflowWrap: 'anywhere', mb: 1 }}>{data.topic}</Typography>
        <Stack direction="row" spacing={1} useFlexGap alignItems="center" flexWrap="wrap">
          <TicketStatus status={data.status} />
          <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>Request reference {data.id}</Typography>
        </Stack>
      </Box>
      {data.deliveries.some(item => ['failed', 'skipped'].includes(item.status)) &&
        <Alert severity="warning">An email alert could not be delivered. The conversation is available here.</Alert>}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(230px, 300px)' },
        gap: 2.5, alignItems: 'start' }}>
        <Paper component="section" aria-labelledby="support-conversation" variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
          <Typography id="support-conversation" variant="h6" component="h2" sx={{ fontWeight: 700, mb: 2 }}>Conversation</Typography>
          <SupportThread thread={data} endpoint={endpoint} refresh={refresh} canReply={canManage}
            page={page} setPage={setPage} showHeading={false} />
        </Paper>
        <Paper component="aside" variant="outlined" sx={{ p: { xs: 2, sm: 2.5 }, borderRadius: 3 }}>
          <Stack spacing={2}>
            <Typography variant="h6" component="h2" sx={{ fontWeight: 700 }}>Request details</Typography>
            {canManage && <>
              <TextField select size="small" label="Status" value={data.status} onChange={e => update({ status: e.target.value })} disabled={busy}>
                {Object.entries(statusLabels).map(([value, label]) => <MenuItem value={value} key={value}>{label}</MenuItem>)}
              </TextField>
              <TextField select size="small" label="Assignee" value={data.assignee_id || ''} onChange={e => update({ assignee: e.target.value || null })}
                disabled={busy || !staff} SelectProps={{ displayEmpty: true }} InputLabelProps={{ shrink: true }}>
                <MenuItem value="">Unassigned</MenuItem>
                {data.assignee_id && !staff?.some(member => member.id === data.assignee_id) &&
                  <MenuItem value={data.assignee_id} disabled>Current assignee unavailable</MenuItem>}
                {staff?.map(member => <MenuItem value={member.id} key={member.id} sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>{member.email}</MenuItem>)}
              </TextField>
              <Divider />
            </>}
            <Box>
              <Typography variant="subtitle2">Customer email</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>{data.email}</Typography>
            </Box>
            {data.order && <Box>
              <Typography variant="subtitle2">Linked order</Typography>
              <MuiLink component={Link} to={`/admin/orders/${data.order.id}`}>Order {data.order.orderNumber}</MuiLink>
              <Typography variant="body2" color="text.secondary">Order status {data.order.status}{data.order.Payment && ` · Payment ${data.order.Payment.status}`}</Typography>
            </Box>}
          </Stack>
        </Paper>
      </Box>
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
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
      <Stack spacing={2}>
        <Typography variant="h6" component="h2">Help page</Typography>
        <TextField label="Help title" required value={form.title} onChange={e => set('title', e.target.value)} inputProps={{ maxLength: 120 }} />
        <TextField label="Help introduction" multiline value={form.intro} onChange={e => set('intro', e.target.value)} inputProps={{ maxLength: 1500 }} />
      </Stack>
    </Paper>
    <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 }, borderRadius: 3 }}>
      <Stack>
        <Typography variant="h6" component="h2" sx={{ mb: 1 }}>Intake and placement</Typography>
        {[
          ['guest', 'Accept verified guest requests'], ['footer', 'Show Support in the footer'],
          ['account', 'Show Help in customer accounts'], ['order', 'Show Get help on order details'],
        ].map(([key, label]) => <FormControlLabel key={key} label={label}
          control={<Switch checked={form[key]} onChange={e => set(key, e.target.checked)} />} />)}
      </Stack>
    </Paper>
    <Divider />
    <Typography variant="h6" component="h2">Request topics</Typography>
    {form.topics.map((topic, index) => <Stack key={topic.id} direction={{ xs: 'column', sm: 'row' }} spacing={1}>
      <TextField label={`Topic ${index + 1}`} required fullWidth value={topic.label}
        onChange={e => updateItem('topics', index, { label: e.target.value })} inputProps={{ maxLength: 120 }} />
      <FormControlLabel label="Active" control={<Switch checked={topic.enabled}
        onChange={e => updateItem('topics', index, { enabled: e.target.checked })} />} />
      <Button disabled={!index} onClick={() => moveTopic(index, -1)}>Up</Button>
      <Button disabled={index === form.topics.length - 1} onClick={() => moveTopic(index, 1)}>Down</Button>
      <Button type="button" color="error" aria-label={`Remove topic ${index + 1}`}
        onClick={() => set('topics', form.topics.filter(({ id }) => id !== topic.id))}>Remove topic</Button>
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
    <Button variant="contained" type="submit" disabled={busy} sx={{ alignSelf: { sm: 'start' } }}>Save support settings</Button>
  </Stack>;
}
