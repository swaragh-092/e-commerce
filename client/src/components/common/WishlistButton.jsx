import React, { useState, useEffect } from 'react';
import { IconButton, Tooltip, Snackbar, Alert } from '@mui/material';
import FavoriteIcon from '@mui/icons-material/Favorite';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import { wishlistService } from '../../services/wishlistService';
import { useWishlist } from '../../context/WishlistContext';
import { useFeature } from '../../hooks/useSettings';

const WishlistButton = ({ productId, variantId = null, includeProductOnly = false }) => {
  const wishlistEnabled = useFeature('wishlist');
  const { isInWishlist, setWishlistItem, refreshWishlist } = useWishlist();
  const [inWishlist, setInWishlist] = useState(false);
  const [loading, setLoading] = useState(false);
  const [snackbar, setSnackbar] = useState(null);
  const savedVariantId = includeProductOnly && !isInWishlist(productId, variantId) ? null : variantId;

  // Sync with global wishlist context whenever the set changes
  useEffect(() => {
    setInWishlist(isInWishlist(productId, savedVariantId));
  }, [isInWishlist, productId, savedVariantId]);

  if (!wishlistEnabled) return null;

  const toggleWishlist = async () => {
    const nextInWishlist = !inWishlist;
    const itemVariantId = inWishlist ? savedVariantId : variantId;
    setLoading(true);
    setInWishlist(nextInWishlist);
    setWishlistItem(productId, itemVariantId, nextInWishlist);

    try {
      if (inWishlist) {
        await wishlistService.removeItem(productId, itemVariantId);
        setSnackbar({ severity: 'info', message: 'Removed from wishlist' });
      } else {
        await wishlistService.addItem(productId, itemVariantId);
        setSnackbar({ severity: 'success', message: 'Added to wishlist' });
      }
      // Refresh the global set so all other WishlistButton instances update too
      await refreshWishlist();
    } catch (error) {
      setInWishlist(inWishlist);
      setWishlistItem(productId, itemVariantId, inWishlist);
      setSnackbar({
        severity: 'error',
        message: error?.response?.data?.message || 'Wishlist update failed',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Tooltip title={inWishlist ? 'Remove from Wishlist' : 'Add to Wishlist'}>
        <IconButton onClick={toggleWishlist} disabled={loading} color="secondary">
          {inWishlist ? <FavoriteIcon /> : <FavoriteBorderIcon />}
        </IconButton>
      </Tooltip>
      <Snackbar
        open={Boolean(snackbar)}
        autoHideDuration={3000}
        onClose={() => setSnackbar(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert onClose={() => setSnackbar(null)} severity={snackbar?.severity} variant="filled">
          {snackbar?.message}
        </Alert>
      </Snackbar>
    </>
  );
};

export default WishlistButton;
