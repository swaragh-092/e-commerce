import { Box } from '@mui/material';
import CloudDownloadOutlinedIcon from '@mui/icons-material/CloudDownloadOutlined';

export default function DigitalProductBadge({ compact = false }) {
  return (
    <Box component="span" sx={{
      display: 'inline-flex', alignItems: 'center', gap: compact ? 0.5 : 0.625, verticalAlign: 'middle',
      width: 'fit-content', maxWidth: '100%', px: compact ? 0.625 : 1.25, py: compact ? 0.375 : 0.625,
      bgcolor: 'text.primary', color: 'background.paper', borderRadius: '5px',
      fontSize: compact ? '0.75rem' : '0.8125rem', lineHeight: 1.35, fontWeight: 700,
    }}>
      <CloudDownloadOutlinedIcon aria-hidden="true" sx={{ fontSize: '1.35em' }} />
      Digital Product
    </Box>
  );
}
