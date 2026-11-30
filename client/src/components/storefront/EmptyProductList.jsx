import { Box, Container, Paper, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import { Link } from 'react-router-dom';
import StorefrontButton from './StorefrontButton';

export default function EmptyProductList({ icon: Icon, title, description }) {
  return (
    <Container maxWidth="md" sx={{ py: { xs: 4, sm: 6, md: 8 } }}>
      <Paper variant="outlined" sx={(theme) => ({
        borderRadius: { xs: 2, sm: 3 },
        px: { xs: 2.5, sm: 4 },
        py: { xs: 5, sm: 7 },
        textAlign: 'center',
        backgroundImage: `radial-gradient(ellipse at top, ${alpha(theme.palette.primary.main, 0.1)}, transparent 68%)`,
      })}>
        <Stack alignItems="center" spacing={2.5}>
          <Box aria-hidden="true" sx={(theme) => ({
            display: 'grid',
            placeItems: 'center',
            width: { xs: 64, sm: 76 },
            height: { xs: 64, sm: 76 },
            borderRadius: 2,
            color: 'primary.main',
            bgcolor: alpha(theme.palette.primary.main, 0.09),
            border: '1px solid',
            borderColor: alpha(theme.palette.primary.main, 0.2),
          })}>
            <Icon sx={{ fontSize: { xs: 30, sm: 36 } }} />
          </Box>
          <Box>
            <Typography component="h1" variant="h4" sx={{ fontSize: { xs: '1.65rem', sm: '2.25rem' }, fontWeight: 750, letterSpacing: '-0.035em' }}>
              {title}
            </Typography>
            <Typography color="text.secondary" sx={{ maxWidth: '42ch', mx: 'auto', mt: 1, lineHeight: 1.65 }}>
              {description}
            </Typography>
          </Box>
          <StorefrontButton component={Link} to="/products" endIcon={<ArrowForwardIcon fontSize="small" />}
            sx={{ minHeight: 44, px: 3 }}>
            Browse products
          </StorefrontButton>
        </Stack>
      </Paper>
    </Container>
  );
}
