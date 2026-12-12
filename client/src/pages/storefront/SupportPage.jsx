import { useCallback, useContext, useRef, useState } from 'react';
import { Alert, Button, Container, Link as MuiLink, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { AuthContext } from '../../context/AuthContext';
import PageSEO from '../../components/common/PageSEO';
import SupportThread, { SupportPager } from '../../components/support/SupportThread';
import { statusLabels, support, supportError, supportGet, supportWrite, threadUrl, useSupportResource } from '../../components/support/supportApi';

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

  return <Container maxWidth="sm" sx={{ py: 5 }}>
    <PageSEO title="Customer support" type="noindex" />
    <Stack spacing={2}>
      {token ? <>
        <Typography variant="h4" component="h1">Open your support request</Typography>
        {error && <Alert severity="error">{error}</Alert>}
        <Button variant="contained" disabled={busy} onClick={verify}>Continue to request</Button>
        <Button component={Link} to="/help/access">Request a fresh link</Button>
      </> : <>
        <Typography variant="h4" component="h1">{config?.title || 'Customer support'}</Typography>
        {(error || configError) && <Alert severity="error">{error || configError}</Alert>}
        {config?.intro && <Typography>{config.intro}</Typography>}
        <Stack component="nav" aria-label="Self-service help" spacing={0.75}>
          <MuiLink component={Link} to="/forgot-password">Reset your password</MuiLink>
          {config?.orders && <>
            <MuiLink component={Link} to={target}>Track an order, request a return, or find your invoice</MuiLink>
            <MuiLink component={Link} to="/orders">Find and link a guest purchase</MuiLink>
            {config.downloads && <MuiLink component={Link} to="/downloads">Access purchased downloads</MuiLink>}
            {config.giftCards && <MuiLink component={Link} to="/gift-cards">Gift card help</MuiLink>}
          </>}
          {config?.enquiry && <MuiLink component={Link} to="/products">Browse products and make an enquiry from the product page</MuiLink>}
          {config?.policies?.map(policy => <MuiLink key={policy.slug} component={Link} to={`/p/${encodeURIComponent(policy.slug)}`}>
            {policy.title}
          </MuiLink>)}
          <MuiLink component={Link} to={user ? '/account/support' : '/help/access'}>Open an existing support request</MuiLink>
        </Stack>
        {config?.faqs.map(({ question, answer }, index) => <details key={index}>
          <summary>{question}</summary><Typography sx={{ mt: 1, whiteSpace: 'pre-wrap' }}>{answer}</Typography>
        </details>)}
        {pending ? <Alert severity="success">Check your email and confirm your request.</Alert> : config?.enabled && (user || config.guest) ? (
          <Stack component="form" spacing={2} onSubmit={request} onChange={() => { submission.current = null; }}>
            <Typography variant="h6" component="h2">{order ? 'Get help with this order' : 'Send a support request'}</Typography>
            {!user && <TextField label="Email address" type="email" required value={email} onChange={e => setEmail(e.target.value)} />}
            <TextField select label="Topic" required value={topic} onChange={e => { submission.current = null; setTopic(e.target.value); }}>
              {config.topics.map(item => <MenuItem key={item.id} value={item.id}>{item.label}</MenuItem>)}
            </TextField>
            <TextField label="How can we help?" multiline minRows={4} required value={body}
              onChange={e => setBody(e.target.value)} inputProps={{ maxLength: 5000 }}
              helperText="Keep passwords, payment card details, and gift card codes private." />
            <Button type="submit" variant="contained" disabled={busy || !topic}>Send request</Button>
          </Stack>
        ) : config?.enabled && <Button component={Link} to="/login" state={{ from: location }}>Sign in to send a request</Button>}
      </>}
    </Stack>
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

  return <Container maxWidth="sm" sx={{ py: 4 }}>
    <PageSEO title="Open a support request" type="noindex" />
    <Stack component="form" onSubmit={send} spacing={2}>
      <Typography variant="h4" component="h1">Open a support request</Typography>
      {error && <Alert severity="error">{error}</Alert>}
      {sent ? <Alert severity="success">If the details match, we’ll email you a fresh link.</Alert> : <>
        <TextField label="Request reference" required value={id} onChange={e => setId(e.target.value.trim())} />
        <TextField label="Email address" type="email" required value={address} onChange={e => setAddress(e.target.value)} />
        <Button type="submit" variant="contained" disabled={busy}>Email me a link</Button>
      </>}
      <MuiLink component={Link} to="/login" state={{ from: { pathname: reference ? threadUrl(reference) : '/account/support' } }}>Sign in to view account requests</MuiLink>
    </Stack>
  </Container>;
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
    {data ? <SupportThread thread={data} endpoint={endpoint} refresh={() => setRevision(value => value + 1)}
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
      {data?.length === 0 && <Typography>No support requests.</Typography>}
      {data?.slice(0, 50).map(ticket => <MuiLink key={ticket.id} component={Link} to={threadUrl(ticket.id)}>
        {ticket.topic} · {statusLabels[ticket.status]}
      </MuiLink>)}
      <SupportPager page={page} setPage={setPage} more={data?.length > 50} />
    </Stack>
  </Container>;
}
