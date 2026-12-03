import { useEffect, useState } from 'react';
import {
  Accordion, AccordionDetails, AccordionSummary, Alert, Box, Button, Chip,
  Container, Divider, Pagination, Paper, Stack, Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { Link } from 'react-router-dom';
import CenteredLoader from '../../components/common/CenteredLoader';
import PageSEO from '../../components/common/PageSEO';
import { useAuth } from '../../hooks/useAuth';
import { getMyEnquiries } from '../../services/enquiryService';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { storefrontPreviewLink } from '../../utils/previewStorage';

const STATUSES = {
  pending: { label: 'Awaiting reply', color: 'warning' },
  responded: { label: 'Replied', color: 'info' },
  closed: { label: 'Closed', color: 'default' },
};

const PREVIEW_ENQUIRIES = [
  {
    id: 'preview-replied', subject: 'Marigold seeds', status: 'responded', createdAt: '2026-11-26T10:30:00Z',
    message: 'Is the 50 g pack available?',
    replies: [{ id: 'preview-reply', message: 'Yes, we have the 50 g pack in stock.', createdAt: '2026-11-27T09:00:00Z' }],
  },
  {
    id: 'preview-pending', subject: 'Cart enquiry', status: 'pending', createdAt: '2026-11-23T11:15:00Z',
    message: 'Can these items be shipped together?', replies: [],
  },
];

const EnquiryDate = ({ value }) => {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return null;
  return (
    <Typography component="time" dateTime={date.toISOString()} variant="caption" color="text.secondary">
      {date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}
    </Typography>
  );
};

const MyEnquiry = ({ enquiry }) => {
  const status = STATUSES[enquiry.status];
  const headingId = `enquiry-${enquiry.id}-summary`;
  return (
    <Accordion disableGutters elevation={0} slotProps={{ transition: { unmountOnExit: true } }}
      sx={{ border: 1, borderColor: 'divider', borderRadius: 'var(--store-radius)', '&::before': { display: 'none' } }}>
      <AccordionSummary id={headingId} aria-controls={`enquiry-${enquiry.id}-details`} expandIcon={<ExpandMoreIcon />}>
        <Stack direction="row" alignItems="center" justifyContent="space-between" sx={{ width: '100%', minWidth: 0, pr: 1 }} gap={1}>
          <Box sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>
            <Typography fontWeight={600}>{enquiry.subject}</Typography>
            <EnquiryDate value={enquiry.createdAt} />
          </Box>
          {status && <Chip size="small" label={status.label} color={status.color} variant="outlined" />}
        </Stack>
      </AccordionSummary>
      <AccordionDetails>
        <Stack gap={2}>
          <Box>
            <Typography component="h2" variant="subtitle2" gutterBottom>Your message</Typography>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{enquiry.message}</Typography>
          </Box>
          <Divider />
          <Box>
            <Typography component="h2" variant="subtitle2" gutterBottom>Staff replies</Typography>
            {enquiry.replies.length ? (
              <Stack component="ul" gap={1.5} sx={{ listStyle: 'none', m: 0, p: 0 }}>
                {enquiry.replies.map((reply) => (
                  <Box component="li" key={reply.id} sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}>
                    <EnquiryDate value={reply.createdAt} />
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{reply.message}</Typography>
                  </Box>
                ))}
              </Stack>
            ) : (
              <Typography variant="body2" color="text.secondary">No replies yet.</Typography>
            )}
          </Box>
        </Stack>
      </AccordionDetails>
    </Accordion>
  );
};

const EnquiryList = ({ enquiries }) => (
  <Stack component="ul" spacing={1} sx={{ listStyle: 'none', m: 0, p: 0 }}>
    {enquiries.map((enquiry) => <Box component="li" key={enquiry.id}><MyEnquiry enquiry={enquiry} /></Box>)}
  </Stack>
);

const EnquiryHistory = () => {
  const [page, setPage] = useState(1);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    getMyEnquiries(page, controller.signal).then(({ data, meta }) => {
      if (controller.signal.aborted) return;
      const lastPage = Math.max(meta.totalPages, 1);
      if (page > lastPage) {
        setPage(lastPage);
        return;
      }
      setResult({ enquiries: data, totalPages: meta.totalPages });
    }).catch((error) => {
      if (controller.signal.aborted) return;
      setResult({ error: getApiErrorMessage(error, 'Could not load your enquiries.') });
    });
    return () => controller.abort();
  }, [page, attempt]);

  if (!result) return <CenteredLoader message="Loading your enquiries…" minHeight="220px" />;
  if (result.error) {
    return <Alert severity="error" action={
      <Button color="inherit" size="small" onClick={() => { setResult(null); setAttempt((value) => value + 1); }}>Retry</Button>
    }>{result.error}</Alert>;
  }
  if (result.enquiries.length === 0) {
    return (
      <Paper variant="outlined" sx={{ p: { xs: 3, sm: 4 } }}>
        <Typography component="h2" variant="subtitle1" fontWeight={600}>No enquiries yet</Typography>
        <Typography variant="body2" color="text.secondary">Enquiries submitted while signed in will appear here.</Typography>
      </Paper>
    );
  }

  return (
    <Stack spacing={2}>
      <EnquiryList enquiries={result.enquiries} />
      {result.totalPages > 1 && (
        <Pagination count={result.totalPages} page={page} aria-label="Enquiry history pages"
          onChange={(_, nextPage) => { setResult(null); setPage(nextPage); }} />
      )}
    </Stack>
  );
};

export default function MyEnquiriesPage({ preview = false }) {
  const { user } = useAuth();
  return (
    <Container maxWidth="md" sx={{ py: { xs: 3, sm: 4 } }}>
      <PageSEO title="My Enquiries" type="noindex" />
      <Button component={Link} to={storefrontPreviewLink('/account')} startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>
        My Account
      </Button>
      <Typography component="h1" variant="h4" gutterBottom>My Enquiries</Typography>
      {preview ? (
        <Stack spacing={2}>
          <Alert severity="info">Sample enquiry history</Alert>
          <EnquiryList enquiries={PREVIEW_ENQUIRIES} />
        </Stack>
      ) : user?.id && <EnquiryHistory key={user.id} />}
    </Container>
  );
}
