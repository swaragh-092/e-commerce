import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCart } from '../../../hooks/useCart';
import { addEnquiryLine } from '../../../services/enquiryList';
import { getVariantOptionLabel } from '../../../utils/variantOptions';
import { getVariantUnitPrice } from '../../../utils/variantPricing';
import { getAvailableStock } from './availableStock';
import { getActiveVariants, getDefaultVariant } from './variantSelection';

export function useProductPurchase(product) {
    const location = useLocation();
    const navigate = useNavigate();
    const { addItem } = useCart();
    const [pendingAction, setPendingAction] = useState(null);
    const [cartMsg, setCartMsg] = useState(null);
    const [qty, setQty] = useState(1);
    const hasVariants = product?.type === 'variable';

    const activeVariants = useMemo(
        () => (hasVariants ? getActiveVariants(product) : []),
        [hasVariants, product]
    );
    // Router updates run in a transition. Use the choice immediately for cart,
    // wishlist and checkout until the URL for that choice has been committed.
    const [pendingChoice, setPendingChoice] = useState(null);
    const requestedVariant = pendingChoice?.location === location
        ? pendingChoice.key
        : new URLSearchParams(location.search).get('variant');
    const selectedVariant = activeVariants.find(({ id, sku }) => requestedVariant === String(id) || requestedVariant === String(sku || ''))
        || getDefaultVariant(product, activeVariants);

    useEffect(() => {
        setQty(1);
        setCartMsg(null);
    }, [product?.id, selectedVariant?.id]);

    const maxStock = product?.downloadEnabled
        ? ((selectedVariant || product).unlimitedStock ? 1 : 0)
        : selectedVariant
        ? getAvailableStock(selectedVariant, 'stockQty')
        : product?.type === 'variable'
            ? activeVariants.reduce((total, variant) => total + getAvailableStock(variant, 'stockQty'), 0)
            : getAvailableStock(product, 'quantity');
    const stockAvailable = maxStock > 0 && !(selectedVariant || product)?.deliveryBlocked;

    const handleVariantSelect = (variant) => {
        const variantKey = variant?.sku || variant?.id;
        if (!variantKey) return;
        setPendingChoice({ location, key: String(variantKey) });
        const params = new URLSearchParams(location.search);
        params.set('variant', String(variantKey));
        navigate({ pathname: location.pathname, search: `?${params.toString()}` }, { replace: true, state: location.state });
    };

    const handleAddToCart = async () => {
        if (hasVariants && !selectedVariant) {
            setCartMsg({ type: 'error', text: 'Please select an option before adding to cart.' });
            return;
        }
        if (!stockAvailable) return;
        setPendingAction('cart');
        setCartMsg(null);
        try {
            await addItem(product.id, Math.min(qty, maxStock), selectedVariant?.id || null);
            setCartMsg({ type: 'success', text: 'Added to cart!' });
        } catch (err) {
            setCartMsg({ type: 'error', text: err?.response?.data?.error?.message || err?.response?.data?.message || 'Failed to add to cart' });
            return;
        } finally {
            setPendingAction(null);
        }
    };

    const handleBuyNow = async () => {
        if (!stockAvailable) {
            return;
        }
        if (hasVariants && !selectedVariant) {
            setCartMsg({ type: 'error', text: 'Please select an option before checkout.' });
            return;
        }

        navigate('/checkout', {
            state: {
                fromBuyNow: true,
                buyNowItem: {
                    productId: product.id,
                    variantId: selectedVariant?.id || null,
                    quantity: Math.min(qty, maxStock),
                    requiresShipping: product.requiresShipping,
                    product: {
                        id: product.id,
                        name: product.name,
                        slug: product.slug,
                        price: product.price,
                        salePrice: product.salePrice,
                        effectivePrice: product.effectivePrice,
                        saleStartAt: product.saleStartAt,
                        saleEndAt: product.saleEndAt,
                        unlimitedStock: product.unlimitedStock,
                        downloadEnabled: product.downloadEnabled,
                        downloadFile: product.downloadFile,
                        taxConfig: product.taxConfig,
                        images: product.images,
                        requiresShipping: product.requiresShipping,
                    },
                    variant: selectedVariant
                        ? {
                            ...selectedVariant,
                            unitPrice: getVariantUnitPrice(product, selectedVariant),
                            optionLabel: getVariantOptionLabel(selectedVariant),
                            stockQty: Number(selectedVariant.stockQty || 0),
                        }
                        : null,
                },
            },
        });
    };

    const handleAddToEnquiry = () => {
        try {
            addEnquiryLine(product, selectedVariant, qty);
            setCartMsg({ type: 'success', text: 'Added to your enquiry list.' });
        } catch (error) {
            setCartMsg({ type: 'error', text: error?.name === 'Error' ? error.message : 'This browser could not save the enquiry list.' });
        }
    };

    return {
        activeVariants, selectedVariant, stockAvailable, maxStock, qty, setQty,
        pendingAction, cartMsg, setCartMsg, handleVariantSelect, handleAddToCart,
        handleBuyNow, handleAddToEnquiry,
    };
}
