import React, { useState, useEffect } from 'react';
import { Box, Typography, Container, Grid, Card, CardMedia, CardContent, CardActions, Button, IconButton, Chip, Stack, Alert } from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import { wishlistService } from '../../services/wishlistService';
import { Link } from 'react-router-dom';
import { getProductImageProps, onImageError, PLACEHOLDER_PRODUCT } from '../../utils/media';
import { useFeature, useFeatureVisible, useFeaturesResolved, useCurrency } from '../../hooks/useSettings';
import { useWishlist } from '../../context/WishlistContext';
import { useCart } from '../../hooks/useCart';
import { useNotification } from '../../context/NotificationContext';
import { getVariantDiscountPercent, getVariantRegularPrice, getVariantUnitPrice } from '../../utils/variantPricing';
import CenteredLoader from '../../components/common/CenteredLoader';
import EmptyProductList from '../../components/storefront/EmptyProductList';
import DigitalProductBadge from '../../components/product/DigitalProductBadge';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { getVariantOptionLabel } from '../../utils/variantOptions';
import { variantLabelChipSx } from '../../utils/componentStyles';

const WishlistPage = () => {
    const wishlistEnabled = useFeature('wishlist');
    const featuresResolved = useFeaturesResolved();
    const cartEnabled    = useFeatureVisible('cart', 'storefront');
    const pricingEnabled = useFeatureVisible('pricing', 'storefront');
    const showPrice      = useFeature('showPrice');
    const { formatPrice } = useCurrency();
    const { refreshWishlist } = useWishlist();
    const { fetchCart } = useCart();
    const { notify } = useNotification();
    const [items, setItems] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const displayItems = items.filter((item) => item?.Product?.id);
    const filteredCount = displayItems.length;
    const unavailableCount = Math.max(items.length - filteredCount, 0);

    const fetchWishlist = async () => {
        try {
            setError(null);
            const response = await refreshWishlist();
            setItems(response.items || []);
        } catch (error) {
            console.error("Failed to load wishlist", error);
            setError(getApiErrorMessage(error, 'Failed to load wishlist.'));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchWishlist();
    }, []);

    const handleRemove = async (productId, variantId = null) => {
        if (!productId) {
            setError('Wishlist item is invalid and cannot be removed.');
            return;
        }

        try {
            await wishlistService.removeItem(productId, variantId);
            setItems((prev) => prev.filter((item) => !(item.productId === productId && (item.variantId || item.variant?.id || null) === (variantId || null))));
            await refreshWishlist();
            notify('Item removed from wishlist.', 'info');
        } catch (err) {
            setError(getApiErrorMessage(err, 'Failed to remove item from wishlist.'));
        }
    };

    const handleMoveToCart = async (wishlistItem) => {
        const productId = wishlistItem?.productId || wishlistItem?.Product?.id;

        if (!productId) {
            setError('Wishlist item is invalid and cannot be moved to cart.');
            return;
        }

        try {
            const variantId = wishlistItem.variantId || wishlistItem.variant?.id || null;
            await wishlistService.moveToCart(productId, variantId);
            setItems((prev) => prev.filter((item) => item.id !== wishlistItem.id));
            await Promise.all([refreshWishlist(), fetchCart()]);
            notify('Item moved to cart.', 'success');
        } catch (err) {
            setError(getApiErrorMessage(err, 'Failed to move item to cart.'));
        }
    };

    const handleMoveAllToCart = async () => {
        try {
            const result = await wishlistService.moveAllToCart();
            await Promise.all([fetchWishlist(), fetchCart()]);
            notify(`${result?.movedCount || 0} wishlist item${result?.movedCount === 1 ? '' : 's'} moved to cart.`, 'success');
        } catch (err) {
            setError(getApiErrorMessage(err, 'Failed to move wishlist items to cart.'));
        }
    };

    const handleClearWishlist = async () => {
        try {
            const result = await wishlistService.clearWishlist();
            await fetchWishlist();
            notify(`${result?.removedCount || 0} wishlist item${result?.removedCount === 1 ? '' : 's'} removed.`, 'info');
        } catch (err) {
            setError(getApiErrorMessage(err, 'Failed to clear wishlist.'));
        }
    };

    if (!featuresResolved) return null;

    if (!wishlistEnabled) {
        return (
            <Container maxWidth="sm" sx={{ py: 10, textAlign: 'center' }}>
                <Typography variant="h5" gutterBottom>Wishlist Unavailable</Typography>
                <Typography color="text.secondary">The wishlist feature is currently disabled.</Typography>
                <Button variant="contained" href="/products" sx={{ mt: 3 }}>Browse Products</Button>
            </Container>
        );
    }

    if (loading) return <CenteredLoader message="Loading your wishlist..." minHeight="45vh" />;

    if (!filteredCount && !error) {
        return (
            <EmptyProductList
                icon={FavoriteBorderIcon}
                title={unavailableCount ? 'No available wishlist items' : 'Your wishlist is empty'}
                description={unavailableCount
                    ? `${unavailableCount} saved product${unavailableCount === 1 ? ' is' : 's are'} currently unavailable.`
                    : 'Save products with the heart icon so you can find them again later.'}
            />
        );
    }

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 2, mb: 2, flexWrap: 'wrap' }}>
                <Typography variant="h4" component="h1">My Wishlist ({filteredCount})</Typography>
                {filteredCount > 0 && (
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
                        {cartEnabled && (
                            <Button variant="outlined" startIcon={<ShoppingCartIcon />} onClick={handleMoveAllToCart}>
                                Move All to Cart
                            </Button>
                        )}
                        <Button variant="text" color="error" onClick={handleClearWishlist}>
                            Clear Wishlist
                        </Button>
                    </Stack>
                )}
            </Box>
            {error && (
                <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>
            )}
            {unavailableCount > 0 && (
                <Alert severity="info" sx={{ mb: 2 }}>
                    {unavailableCount} wishlist item{unavailableCount === 1 ? ' is' : 's are'} currently unavailable and hidden from this view.
                </Alert>
            )}

            {filteredCount > 0 && (
                <Grid container spacing={3}>
                    {displayItems.map((item) => {
                        const product = item.Product;
                        const variant = item.variant;
                        const optionLabel = variant && getVariantOptionLabel(variant);
                        const itemPrice = variant?.unitPrice ?? getVariantUnitPrice(product, variant);
                        const regularPrice = getVariantRegularPrice(product, variant);
                        const discountPercent = getVariantDiscountPercent(product, variant);
                        const inStock = item.availability?.inStock === true;

                        return (
                            <Grid item xs={12} sm={6} md={4} key={item.id}>
                                <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
                                    <CardMedia
                                        component="img"
                                        height="200"
                                        {...getProductImageProps(product, variant)}
                                        onError={onImageError(PLACEHOLDER_PRODUCT)}
                                        sx={{ objectFit: product.downloadEnabled ? 'contain' : 'cover' }}
                                    />
                                    <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1, flexGrow: 1 }}>
                                        <Typography variant="h6" component={Link} to={`/products/${product.slug}`} sx={{ textDecoration: 'none', color: 'inherit', overflowWrap: 'anywhere' }}>
                                            {product.name}
                                        </Typography>
                                        <Stack direction="row" spacing={1} useFlexGap flexWrap="wrap" alignItems="center">
                                            {product.downloadEnabled ? <>
                                                <DigitalProductBadge compact />
                                                {!inStock && <Chip size="small" label="Download unavailable" />}
                                            </> : <Chip size="small" label={inStock ? 'In Stock' : 'Out of Stock'} color={inStock ? 'success' : 'default'} />}
                                            {pricingEnabled && showPrice && product?.isSaleActive && discountPercent > 0 && <Chip size="small" label={`${discountPercent}% OFF`} color="error" variant="outlined" />}
                                            {optionLabel && <Chip size="small" label={optionLabel} variant="outlined" sx={variantLabelChipSx} />}
                                        </Stack>
                                        {pricingEnabled && showPrice && (
                                            <Typography color="text.secondary" sx={{ mt: 'auto' }}>
                                                {formatPrice(itemPrice)}
                                                {!product.downloadEnabled && product?.unit && (
                                                    <Box component="span" sx={{ fontSize: '0.8rem', color: 'text.secondary', ml: 0.5 }}>
                                                        / {String(product.unit).trim()}
                                                    </Box>
                                                )}
                                                {product?.isSaleActive && regularPrice > 0 && itemPrice < regularPrice && (
                                                    <Box component="span" sx={{ ml: 1, textDecoration: 'line-through', color: 'text.disabled' }}>
                                                        {formatPrice(regularPrice)}
                                                    </Box>
                                                )}
                                            </Typography>
                                        )}

                                    </CardContent>
                                    <CardActions sx={{ justifyContent: 'space-between' }}>
                                        {cartEnabled && (
                                            <Button size="small" startIcon={<ShoppingCartIcon />} onClick={() => handleMoveToCart(item)} disabled={!inStock}>
                                                Move to Cart
                                            </Button>
                                        )}
                                        <IconButton color="error" size="small" onClick={() => handleRemove(product?.id, variant?.id || null)}>
                                            <DeleteIcon />
                                        </IconButton>
                                    </CardActions>
                                </Card>
                            </Grid>
                        );
                    })}
                </Grid>
            )}
        </Container>
    );
};

export default WishlistPage;
