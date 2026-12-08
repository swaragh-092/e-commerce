import { useEffect, useId, useState } from 'react';
import { Box, Dialog, DialogContent, DialogTitle, IconButton, Typography } from '@mui/material';
import SearchOutlinedIcon from '@mui/icons-material/SearchOutlined';
import CloseIcon from '@mui/icons-material/Close';
import { useLocation } from 'react-router-dom';
import SearchWidget from './SearchWidget';

export default function StorefrontSearchDialog({ showCategoryDropdown }) {
  const titleId = useId();
  const { key } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [key]);

  return (
    <>
      <IconButton aria-label="Open search" aria-haspopup="dialog" aria-expanded={open}
        color="inherit" onClick={() => setOpen(true)} sx={{ p: { xs: 0.75, sm: 1 } }}>
        <SearchOutlinedIcon />
      </IconButton>
      <Dialog open={open} onClose={() => setOpen(false)} aria-labelledby={titleId} fullWidth maxWidth="sm"
        PaperProps={{ sx: { m: { xs: 1.5, sm: 3 }, width: { xs: 'calc(100% - 24px)', sm: '100%' } } }}>
        <DialogTitle id={titleId} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
          Search the catalogue
          <IconButton aria-label="Close search" edge="end" onClick={() => setOpen(false)}><CloseIcon /></IconButton>
        </DialogTitle>
        <DialogContent sx={{ pb: 3 }}>
          <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>
            Find products, varieties and categories.
          </Typography>
          <Box>
            <SearchWidget variant="inline" placeholder="Search by product, SKU or category" autoFocus showSubmit inlineResults
              showCategoryDropdown={showCategoryDropdown} />
          </Box>
        </DialogContent>
      </Dialog>
    </>
  );
}
