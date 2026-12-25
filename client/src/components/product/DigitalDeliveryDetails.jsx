import { Box, Typography } from '@mui/material';
import CheckCircleOutlineRoundedIcon from '@mui/icons-material/CheckCircleOutlineRounded';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import ErrorOutlineRoundedIcon from '@mui/icons-material/ErrorOutlineRounded';
import { formatDownloadFile } from '../../utils/formatFileSize';

export default function DigitalDeliveryDetails({ file, available }) {
  return (
    <Box component="dl" aria-live="polite" aria-atomic="true" sx={{
      display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)',
      columnGap: 'clamp(12px, 2vw, 28px)', rowGap: 1.25,
      m: 0, mt: 2, py: 2, borderTop: '1px solid', borderColor: 'divider',
      typography: 'body2', color: 'text.primary',
      '& dt': { color: 'text.secondary', fontWeight: 600 },
      '& dd': { m: 0, display: 'flex', alignItems: 'flex-start', gap: 0.875, fontWeight: 700 },
      '& svg': { fontSize: '1.3em', mt: '0.08em' },
    }}>
      {available && file && <>
        <dt>Format</dt>
        <dd><DescriptionOutlinedIcon aria-hidden="true" />{formatDownloadFile(file)}</dd>
      </>}
      <dt>Delivery</dt>
      <dd>
        {available ? <>
          <CheckCircleOutlineRoundedIcon aria-hidden="true" color="success" />
          <Box>
            Download after payment
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
              No physical item will be shipped.
            </Typography>
          </Box>
        </> : <>
          <ErrorOutlineRoundedIcon aria-hidden="true" color="warning" />
          This download is currently unavailable.
        </>}
      </dd>
    </Box>
  );
}
