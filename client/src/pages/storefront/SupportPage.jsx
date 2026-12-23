import { useCallback, useContext, useRef, useState } from 'react';
import { Alert, Box, Button, Chip, Container, LinearProgress, Link as MuiLink, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import ArrowForward from '@mui/icons-material/ArrowForward';
import ExpandMore from '@mui/icons-material/ExpandMore';
import MailOutline from '@mui/icons-material/MailOutline';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import PageSEO from '../../components/common/PageSEO';
import SupportThread, { SupportPager } from '../../components/support/SupportThread';
import { statusLabels, support, supportError, supportGet, supportWrite, threadUrl, useSupportResource } from '../../components/support/supportApi';

const panel = { p: { xs: 2.5, sm: 4 }, borderRadius: 3 };

function HelpLink({ to, children }) {
  return <MuiLink component={Link} underline="hover" to={to} color="text.primary"
    sx={{ display: 'flex', alignItems: 'center', gap: 2, justifyContent: 'space-between',
      minHeight: 48, py: 1, borderBottom: 1, borderColor: 'divider', textUnderlineOffset: 3 }}>
    {children}
    <ArrowForward fontSize="small" sx={{ flexShrink: 0, color: 'text.secondary' }} />
  </MuiLink>;
}

function SupportPanel({ title, children }) {
  return <Container maxWidth="sm" sx={{ py: { xs: 4, md: 8 } }}>
    <PageSEO title={title} type="noindex" />
    <MuiLink component={Link} to="/help" sx={{ display: 'inline-block', mb: 2 }}>Back to Help</MuiLink>
    <Paper variant="outlined" sx={panel}>
      <Stack spacing={2.5}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 700 }}>{title}</Typography>
        {children}
      </Stack>
    </Paper>
  </Container>;
}

export function HelpPage() {
  const { user } = useContext(AuthContext);
  const location = useLocation();
  const navigate = useNavigate();
  const token = location.hash.slice(1);
  const load = useCallback(() => supportGet(`${support}/config`), []);
  const { data: config, error: configError } = useSupportResource(load);
  const [topic, setTopic] = useState('');
  const [email, setEmail] = useState('');
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const submission = useRef(null);
  const requestPanel = useRef(null);
  const order = config?.orders && user ? new URLSearchParams(location.search).get('order') : null;
  const target = order ? `/account/orders/${encodeURIComponent(order)}` : '/orders';

  async function request(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    submission.current ??= crypto.randomUUID();
    try {
      const result = await supportWrite('post', `${support}/requests`, {
        id: submission.current, topic, body, ...(order && { order }), ...(!user && { email }),
      });
      if (result.pending) setPending(true);
      else navigate(threadUrl(result.id));
    } catch (err) {
      setError(supportError(err));
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError('');
    try {
      const { id } = await supportWrite('post', `${support}/verify`, { token });
      navigate(threadUrl(id), { replace: true });
    } catch (err) {
      setError(supportError(err));
    } finally {
      setBusy(false);
    }
  }

  if (token) return <SupportPanel title="Open your support request">
    <Typography color="text.secondary">Continue to verify your email and open your conversation.</Typography>
    {error && <Alert severity="error">{error}</Alert>}
    <Button variant="contained" disabled={busy} onClick={verify}>{busy ? 'Opening…' : 'Continue to request'}</Button>
    <MuiLink component={Link} to="/help/access">Request a fresh link</MuiLink>
  </SupportPanel>;

  const existing = user ? '/account/support' : '/help/access';
  return <Container maxWidth="lg" sx={{ py: { xs: 4, md: 8 } }}>
    <PageSEO title="Customer support" type="noindex" />
    <Box component="header" sx={{ borderBottom: 1, borderColor: 'divider', pb: { xs: 3, md: 4 }, mb: { xs: 3, md: 5 } }}>
      <Typography variant="h3" component="h1" sx={{ fontSize: { xs: '2rem', sm: '3rem' }, fontWeight: 750,
        letterSpacing: '-0.03em', overflowWrap: 'anywhere' }}>{config?.title || 'Customer support'}</Typography>
      {config?.intro && <Typography color="text.secondary" sx={{ mt: 1, maxWidth: '65ch', whiteSpace: 'pre-wrap',
        overflowWrap: 'anywhere' }}>{config.intro}</Typography>}
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} alignItems="flex-start" sx={{ mt: 1.5 }}>
        {config?.enabled && !pending && <Button variant="outlined" onClick={() => requestPanel.current?.focus()}
          sx={{ display: { md: 'none' }, minHeight: 44 }}>Start a request</Button>}
        <Button component={Link} to={existing} endIcon={<ArrowForward />} sx={{ px: 0, minHeight: 44 }}>
          Open an existing support request
        </Button>
      </Stack>
    </Box>
    {configError && <Alert severity="error">{configError}</Alert>}
    {!config && !configError && <LinearProgress aria-label="Loading Help" />}
    {config && <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1.35fr)' },
      gap: { xs: 4, md: 7 }, alignItems: 'start' }}>
      <Stack spacing={4}>
        <Box component="nav" aria-labelledby="support-self-service">
          <Typography id="support-self-service" variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1 }}>Find an answer</Typography>
          {config.orders && <HelpLink to={target}>Track an order, request a return, or view an invoice</HelpLink>}
          {config.orders && <HelpLink to="/orders">Find and link a guest purchase</HelpLink>}
          {config.orders && config.downloads && <HelpLink to="/downloads">Access purchased downloads</HelpLink>}
          {config.orders && config.giftCards && <HelpLink to="/gift-cards">Gift card help</HelpLink>}
          {config.enquiry && <HelpLink to="/products">Browse products and make an enquiry</HelpLink>}
          <HelpLink to="/forgot-password">Reset your password</HelpLink>
          {config.policies?.map(policy => <HelpLink key={policy.slug} to={`/p/${encodeURIComponent(policy.slug)}`}>{policy.title}</HelpLink>)}
        </Box>
        {config.faqs.length > 0 && <Box component="section" aria-labelledby="support-faq">
          <Typography id="support-faq" variant="h6" component="h2" sx={{ fontWeight: 700, mb: 1 }}>Frequently asked questions</Typography>
          <Box tabIndex={0} role="region" aria-label="FAQ answers" sx={{
            maxHeight: 'min(18rem, 45vh)', overflowY: 'auto', scrollbarGutter: 'stable', pr: 1,
          }}>
            {config.faqs.map(({ question, answer }, index) => (
              <Box component="details" key={index} sx={{ borderBottom: 1, borderColor: 'divider',
                '&[open] summary svg': { transform: 'rotate(180deg)' } }}>
                <Box component="summary" sx={{ cursor: 'pointer', listStyle: 'none', minHeight: 48, py: 1.25,
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2,
                  overflowWrap: 'anywhere', '&::-webkit-details-marker': { display: 'none' } }}>
                  {question}<ExpandMore fontSize="small" sx={{ flexShrink: 0 }} />
                </Box>
                <Typography color="text.secondary" sx={{ pb: 2, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{answer}</Typography>
              </Box>
            ))}
          </Box>
        </Box>}
      </Stack>
      <Paper component="section" aria-label="Contact support" tabIndex={-1} ref={requestPanel}
        variant="outlined" sx={{ ...panel, scrollMarginTop: 96 }}>
        {pending ? <Stack spacing={2} role="status">
          <MailOutline color="primary" />
          <Typography variant="h5" component="h2" sx={{ fontWeight: 700 }}>Check your email</Typography>
          <Typography sx={{ overflowWrap: 'anywhere' }}>We sent a confirmation link to <strong>{email}</strong>. Open it to send your request to the support team.</Typography>
          <Button onClick={() => { submission.current = null; setPending(false); }} sx={{ alignSelf: 'start', px: 0 }}>Change email address</Button>
        </Stack> : config.enabled && (user || config.guest) ? (
          <Stack component="form" spacing={2.5} onSubmit={request} onChange={() => { submission.current = null; }}>
            <Box>
              <Typography variant="h5" component="h2" sx={{ fontWeight: 700 }}>{order ? 'Get help with this order' : 'Send a support request'}</Typography>
              <Typography color="text.secondary" sx={{ mt: 0.75 }}>{user ? 'View replies in My support requests.' : 'We’ll email you a link to confirm and follow your request.'}</Typography>
            </Box>
            {error && <Alert severity="error">{error}</Alert>}
            <TextField select label="Topic" required value={topic} onChange={e => { submission.current = null; setTopic(e.target.value); }}>
              {config.topics.map(item => <MenuItem key={item.id} value={item.id} sx={{ whiteSpace: 'normal' }}>{item.label}</MenuItem>)}
            </TextField>
            <TextField label="How can we help?" multiline minRows={4} required value={body}
              onChange={e => setBody(e.target.value)} inputProps={{ maxLength: 5000 }}
              helperText="Keep passwords, payment card details, and gift card codes private." />
            {!user && <TextField label="Email address" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} />}
            <Button type="submit" variant="contained" disabled={busy || !topic || !body.trim()} sx={{ minHeight: 46, alignSelf: { sm: 'start' } }}>
              {busy ? 'Sending…' : 'Send request'}
            </Button>
          </Stack>
        ) : <Stack spacing={2}>
          <Typography variant="h5" component="h2" sx={{ fontWeight: 700 }}>{config.enabled ? 'Sign in for support' : 'New requests are paused'}</Typography>
          {config.enabled ? <Button component={Link} to="/login" state={{ from: location }} variant="contained">Sign in to send a request</Button>
            : <Typography color="text.secondary">You can still open and reply to an existing request.</Typography>}
        </Stack>}
      </Paper>
    </Box>}
  </Container>;
}

export function SupportAccessPage({ reference = '' }) {
  const [address, setAddress] = useState('');
  const [id, setId] = useState(reference);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  async function send(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await supportWrite('post', `${support}/links`, { id, address });
      setSent(true);
    } catch (err) {
      setError(supportError(err));
    } finally {
      setBusy(false);
    }
  }

  return <SupportPanel title="Open a support request">
    <Typography color="text.secondary">Enter the reference from your request and the email address you used to contact support.</Typography>
    <Stack component="form" onSubmit={send} spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}
      {sent ? <Alert severity="success">If the details match, we’ll email you a fresh link.</Alert> : <>
        <TextField label="Request reference" required value={id} onChange={e => setId(e.target.value.trim())} />
        <TextField label="Email address" type="email" required value={address} onChange={e => setAddress(e.target.value)} />
        <Button type="submit" variant="contained" disabled={busy}>Email me a link</Button>
      </>}
      <MuiLink component={Link} to="/login" state={{ from: { pathname: reference ? threadUrl(reference) : '/account/support' } }}>Sign in to view account requests</MuiLink>
    </Stack>
  </SupportPanel>;
}

export function CustomerSupportThread() {
  const { id } = useParams();
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const endpoint = `${support}/requests/${id}`;
  const load = useCallback(() => supportGet(endpoint, { page }), [endpoint, page, revision]);
  const { data, error } = useSupportResource(load);
  if (error) return <SupportAccessPage reference={id} />;
  return <Container maxWidth="sm" sx={{ py: 4 }}>
    <PageSEO title="Support request" type="noindex" />
    <MuiLink component={Link} to="/help" sx={{ display: 'inline-block', mb: 2 }}>Back to Help</MuiLink>
    {data ? <SupportThread customerView thread={data} endpoint={endpoint} refresh={() => setRevision(value => value + 1)}
      page={page} setPage={setPage} /> : <Typography>Loading request…</Typography>}
  </Container>;
}

export function CustomerSupportList() {
  const [page, setPage] = useState(0);
  const load = useCallback(() => supportGet(`${support}/requests`, { page }), [page]);
  const { data, error } = useSupportResource(load);
  return <Container maxWidth="sm" sx={{ py: 4 }}>
    <PageSEO title="My support requests" type="noindex" />
    <Stack spacing={2}>
      <Typography variant="h4" component="h1">My support requests</Typography>
      <MuiLink component={Link} to="/help">Help</MuiLink>
      {error && <Alert severity="error">{error}</Alert>}
      {!data && !error && <LinearProgress aria-label="Loading requests" />}
      {data?.length === 0 && <Paper variant="outlined" sx={panel}>
        <Typography sx={{ mb: 2 }}>You haven’t sent any support requests yet.</Typography>
        <Button component={Link} to="/help" variant="outlined">Get help</Button>
      </Paper>}
      {data?.slice(0, 50).map(ticket => <HelpLink key={ticket.id} to={threadUrl(ticket.id)}>
        <Stack spacing={0.75} alignItems="start" sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
          <Typography sx={{ fontWeight: 650 }}>{ticket.topic}</Typography>
          <Chip size="small" label={statusLabels[ticket.status]} />
        </Stack>
      </HelpLink>)}
      <SupportPager page={page} setPage={setPage} more={data?.length > 50} />
    </Stack>
  </Container>;
}
