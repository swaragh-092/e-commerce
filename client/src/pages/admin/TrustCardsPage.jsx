import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Checkbox, Chip, Dialog, DialogTitle, DialogContent, DialogActions, Divider, Tab, Tabs, FormControlLabel, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import { getCategoryTree } from '../../services/categoryService';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { getProducts } from '../../services/productService';
import { useSettings } from '../../hooks/useSettings';
import { findAssignedPageTemplate, getProductTrustVisibility } from '../../utils/designerSections';

const base = '/trust-cards';
const linkHint = 'Optional. Enter a full URL starting with https:// or http://.';
const validPolicyLink = (link) => {
    if (!link) return true;
    if (!/^https?:\/\//i.test(link) || /\s/.test(link) || link.length > 1000) return false;
    try {
        return Boolean(new URL(link).hostname);
    } catch {
        return false;
    }
};
const newCard = { policy_group: '', icon: 'shield', title: '', details: '', link: '', active: true };
const read = async (path, params) => (await api.get(base + path, { params })).data.data;
const flatten = (categories, depth = 0) => categories.flatMap(category => [
    { ...category, label: `${'– '.repeat(depth)}${category.name}` },
    ...flatten(category.children || [], depth + 1),
]);

function ProductVisibility({ product, storefrontEnabled }) {
    const { settings } = useSettings();
    const template = findAssignedPageTemplate(settings, 'product', product.slug);
    const { desktop, mobile } = getProductTrustVisibility(template?.settings || settings?.productPage);
    const published = product.status === 'published' && product.isEnabled;
    const storefront = (import.meta.env.VITE_APP_URL || window.location.origin).replace(/\/+$/, '');
    return <>
        <Stack direction="row" alignItems="center" justifyContent="space-between" gap={1} flexWrap="wrap">
            <Typography fontWeight={600}>{product.name}</Typography>
            {published && <Button href={`${storefront}/products/${encodeURIComponent(product.slug)}`}
                target="_blank" rel="noopener noreferrer">View on storefront</Button>}
        </Stack>
        {!published && <Alert severity="info">Shoppers can see this product’s cards once it is published and enabled.</Alert>}
        {storefrontEnabled === false ? <Alert severity="warning">Trust cards are disabled on the storefront server.</Alert>
            : (!desktop || !mobile) && <Alert severity="warning">
                This product template hides trust cards on {!desktop && !mobile ? 'all devices' : desktop ? 'mobile' : 'desktop'}.
                {' '}Check “Show trust badges” and the section visibility in Store Designer.
            </Alert>}
    </>;
}

function Assignment({ scope, id, cards, onSaved, report }) {
    const [value, setValue] = useState(null);
    const [saving, setSaving] = useState(false);
    const endpoint = scope === 'category' ? `/category/${id}` : `/assignment/${id}`;
    useEffect(() => {
        let live = true;
        read(endpoint).then(data => {
            if (live) setValue(scope === 'category' ? data.map(row => row.card_id) : {
                ...data, primaryCategoryId: data.links.find(link => link.is_primary)?.id || '',
            });
        }).catch(error => { if (live) report(error); });
        return () => { live = false; };
    }, [endpoint, scope, report]);

    if (!value) return null;
    const defaults = scope === 'product' ? value.defaults.filter(card => card.category_id === value.primaryCategoryId) : [];
    const previewGroups = [...new Set([...defaults, ...(value.overrides || [])].map(row => row.policy_group))];
    const groups = [...new Set([...cards.map(card => card.policy_group), ...(value.overrides || []).map(row => row.policy_group)])];
    const save = async (event) => {
        event.preventDefault();
        setSaving(true);
        try {
            const body = scope === 'category' ? { cardIds: value } : {
                primaryCategoryId: value.primaryCategoryId || null, overrides: value.overrides,
            };
            await api.put(base + endpoint, body);
            await onSaved();
        } catch (error) {
            report(error);
        } finally {
            setSaving(false);
        }
    };

    return <Stack component="form" spacing={2} onSubmit={save}>
        {scope === 'category' ? <>
            {value.map((cardId, index) => (
                <Stack key={cardId} direction="row" alignItems="center" spacing={1}>
                    <Typography sx={{ flexGrow: 1 }}>{cards.find(card => card.id === cardId)?.title || 'Unavailable card'}</Typography>
                    <Button disabled={index === 0} onClick={() => {
                        setValue(current => {
                            const next = [...current];
                            [next[index - 1], next[index]] = [next[index], next[index - 1]];
                            return next;
                        });
                    }}>Move up</Button>
                    <Button onClick={() => setValue(current => current.filter(item => item !== cardId))}>Remove</Button>
                </Stack>
            ))}
            <TextField select id="trust-add-card" label="Add a trust card" value="" onChange={event => setValue([...value, event.target.value])}>
                <MenuItem value="" disabled>Select a card</MenuItem>
                {cards.filter(card => card.active && !value.some(selected => cards.find(item => item.id === selected)?.policy_group === card.policy_group))
                    .map(card => <MenuItem key={card.id} value={card.id}>{card.title}</MenuItem>)}
            </TextField>
        </> : <>
            {value.product && <ProductVisibility product={value.product} storefrontEnabled={value.storefrontEnabled} />}
            <TextField select id="trust-primary-category" label="Primary category" value={value.primaryCategoryId}
                disabled={value.links.length === 1}
                helperText={value.links.length === 1 ? 'A product with one category automatically uses its defaults.'
                    : !value.primaryCategoryId ? 'Only product overrides appear until a primary category is selected.' : undefined}
                onChange={event => setValue({ ...value, primaryCategoryId: event.target.value })}>
                <MenuItem value="">Needs review</MenuItem>
                {value.links.map(link => <MenuItem key={link.id} value={link.id}>{link.name}</MenuItem>)}
            </TextField>
            <Box sx={{ p: 2, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                <Typography variant="subtitle2" gutterBottom>Shopper preview</Typography>
                {previewGroups.length === 0 && <Typography color="text.secondary" variant="body2">No policy cards to show.</Typography>}
                <Stack direction="row" useFlexGap flexWrap="wrap" gap={1}>
                    {previewGroups.map(group => {
                        const inherited = defaults.find(card => card.policy_group === group);
                        const override = value.overrides.find(row => row.policy_group === group);
                        const card = override ? cards.find(item => item.id === override.card_id && item.active) : inherited;
                        if (!card) return <Chip key={group} label={`${inherited?.title || group} · Hidden`} variant="outlined" />;
                        const source = override ? (inherited ? 'Replaced' : 'Added') : 'Inherited';
                        return <Chip key={group} label={`${card.title} · ${source}`} variant="outlined" />;
                    })}
                </Stack>
            </Box>
            {groups.map(group => {
                const override = value.overrides.find(row => row.policy_group === group);
                return <TextField key={group} select id={`trust-override-${group}`} label={group} value={override ? override.card_id ?? 'hide' : ''}
                    onChange={event => {
                        const choice = event.target.value;
                        const overrides = value.overrides.filter(row => row.policy_group !== group);
                        if (choice) overrides.push({ policy_group: group, card_id: choice === 'hide' ? null : choice });
                        setValue({ ...value, overrides });
                    }}>
                    <MenuItem value="">Use category default</MenuItem>
                    <MenuItem value="hide">Hide</MenuItem>
                    {cards.filter(card => card.policy_group === group && (card.active || card.id === override?.card_id))
                        .map(card => <MenuItem key={card.id} value={card.id}>{card.title}{card.active ? '' : ' (archived)'}</MenuItem>)}
                </TextField>;
            })}
        </>}
        <Button type="submit" variant="contained" disabled={saving}>Save assignments</Button>
    </Stack>;
}

export default function TrustCardsPage() {
    const [params, setParams] = useSearchParams();
    const [cards, setCards] = useState([]);
    const [libraryStatus, setLibraryStatus] = useState('loading');
    const [reviewStatus, setReviewStatus] = useState('loading');
    const [searchStatus, setSearchStatus] = useState('idle');
    const [productTotal, setProductTotal] = useState(0);
    const [productPage, setProductPage] = useState(1);
    const [submittedSearch, setSubmittedSearch] = useState('');
    const [categories, setCategories] = useState([]);
    const [review, setReview] = useState([]);
    const [offset, setOffset] = useState(0);
    const [products, setProducts] = useState([]);
    const [search, setSearch] = useState('');
    const [draft, setDraft] = useState(null);
    const [linkError, setLinkError] = useState('');
    const openDraft = (card) => {
        setLinkError('');
        setMessage(null);
        setDraft({ ...card, id: card.id || crypto.randomUUID(), isNew: !card.id });
    };
    const [message, setMessage] = useState(null);
    const [saving, setSaving] = useState(false);
    const product = params.get('product');
    const category = params.get('category');
    const tab = product || params.get('view') === 'products' ? 'products'
        : category || params.get('view') === 'categories' ? 'categories' : 'library';
    const [report] = useState(() => (error) => setMessage({ severity: 'error', text: getApiErrorMessage(error, 'The request failed. Please retry.') }));

    const loadLibrary = useCallback(async () => {
        setLibraryStatus('loading');
        try {
            setCards(await read('/library'));
            setLibraryStatus('ready');
        } catch {
            setLibraryStatus('error');
        }
    }, []);

    useEffect(() => {
        void loadLibrary();
        getCategoryTree().then(data => setCategories(flatten(data.data || []))).catch(report);
    }, [loadLibrary, report]);

    const loadReview = useCallback(async (isCurrent = () => true) => {
        setReviewStatus('loading');
        try {
            const rows = await read('/review', { offset });
            if (isCurrent()) { setReview(rows); setReviewStatus('ready'); }
        } catch {
            if (isCurrent()) setReviewStatus('error');
        }
    }, [offset]);

    useEffect(() => {
        let live = true;
        void loadReview(() => live);
        return () => { live = false; };
    }, [loadReview]);

    const searchProducts = async (term, page = 1) => {
        setSubmittedSearch(term);
        setSearchStatus('loading');
        try {
            const data = await getProducts({ search: term, page, limit: 25 });
            const rows = Array.isArray(data.data) ? data.data : data.data?.products || [];
            setProducts(current => page === 1 ? rows : [...current, ...rows]);
            setProductTotal(Number(data.meta?.total ?? rows.length));
            setProductPage(page);
            setSearchStatus('ready');
        } catch {
            setSearchStatus('error');
        }
    };

    const saveCard = async (event) => {
        event.preventDefault();
        const link = (draft.link || '').trim();
        if (!validPolicyLink(link)) {
            setLinkError('Enter a full HTTP or HTTPS URL, or leave this field blank.');
            document.getElementById('trust-card-policy-link')?.focus();
            return;
        }
        setLinkError('');
        setMessage(null);
        const { id, isNew, usage, ...body } = draft;
        if (isNew) body.policy_group = body.policy_group.trim().toLowerCase().replace(/\s+/g, '-');
        if (!/^[a-z][a-z0-9-]{0,59}$/.test(body.policy_group)) {
            setMessage({ severity: 'error', text: 'Policy group must start with a letter and use up to 60 English letters, digits or hyphens.' });
            return;
        }
        setSaving(true);
        try {
            const { data } = await api.put(`${base}/library/${id}`, { ...body, link: link || null });
            const saved = { ...data.data, usage: usage ?? 0 };
            setCards(current => [...current.filter(card => card.id !== id), saved]
                .sort((left, right) => left.title.localeCompare(right.title)));
            setDraft(null);
            setMessage({ severity: 'success', text: 'Trust card saved.' });
        } catch (error) {
            const detail = error.response?.data?.error?.details?.find(item => item.field === 'link');
            if (detail) setLinkError(detail.message);
            else if (error.response?.data?.error?.details?.[0]?.message) {
                setMessage({ severity: 'error', text: error.response.data.error.details[0].message });
            } else report(error);
        } finally {
            setSaving(false);
        }
    };

    return <Stack spacing={2.5} sx={{ maxWidth: 1100, mx: 'auto' }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} justifyContent="space-between" alignItems={{ sm: 'center' }} gap={2}>
            <Box>
                <Typography variant="h4" component="h1">Trust cards</Typography>
                <Typography color="text.secondary">Assign active cards to a product or its primary category to show them on the product page.</Typography>
            </Box>
            {tab === 'library' && <Button variant="contained" onClick={() => openDraft({ ...newCard })}>Create card</Button>}
        </Stack>
        <Tabs value={tab} aria-label="Trust card settings" variant="scrollable" onChange={(_, view) => setParams({ view })}>
            <Tab label="Card library" value="library" />
            <Tab label="Category defaults" value="categories" />
            <Tab label="Product overrides" value="products" />
        </Tabs>
        {message && !draft && <Alert severity={message.severity} onClose={() => setMessage(null)}>{message.text}</Alert>}
        {tab === 'library' && <Paper variant="outlined">
            {libraryStatus === 'loading' && <Typography role="status" sx={{ p: 2 }}>Loading trust cards…</Typography>}
            {libraryStatus === 'error' && <Alert severity="error" action={<Button onClick={loadLibrary}>Retry</Button>}>Couldn’t load trust cards.</Alert>}
            {libraryStatus === 'ready' && cards.length === 0 && <Stack spacing={0.5} sx={{ p: 3 }}>
                <Typography variant="h6">No trust cards yet</Typography>
                <Typography color="text.secondary">Create a card for a policy you want to reuse across products.</Typography>
            </Stack>}
            {cards.map((card, index) => <Box key={card.id}>
                {index > 0 && <Divider />}
                <Stack direction={{ xs: 'column', sm: 'row' }} alignItems={{ sm: 'center' }} gap={1.5} sx={{ p: 2 }}>
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                        <Typography fontWeight={600} sx={{ overflowWrap: 'anywhere' }}>{card.title}</Typography>
                        <Typography variant="body2" color="text.secondary">{card.policy_group} · {card.usage} {Number(card.usage) === 1 ? 'assignment' : 'assignments'}</Typography>
                    </Box>
                    <Chip size="small" label={card.active ? 'Active' : 'Archived'} color={card.active ? 'success' : 'default'} variant="outlined" />
                    <Button onClick={() => openDraft(card)} aria-label={`Edit ${card.title}`}>Edit</Button>
                </Stack>
            </Box>)}
        </Paper>}
        <Dialog open={Boolean(draft)} onClose={() => { if (!saving) setDraft(null); }} fullWidth maxWidth="sm" aria-labelledby="trust-card-editor-title">
            {draft && <Box component="form" onSubmit={saveCard}>
                <DialogTitle id="trust-card-editor-title">{draft.isNew ? 'Create trust card' : 'Edit trust card'}</DialogTitle>
                <DialogContent dividers>
                    <Stack spacing={2}>
                    {message?.severity === 'error' && <Alert severity="error">{message.text}</Alert>}
                    {['title', 'policy_group', 'details', 'link'].map(field => (
                        <TextField key={field} label={{ title: 'Title', policy_group: 'Policy group', details: 'Details', link: 'Policy link' }[field]}
                            id={field === 'link' ? 'trust-card-policy-link' : undefined}
                            autoComplete={field === 'link' ? 'off' : undefined}
                            error={field === 'link' && Boolean(linkError)}
                            helperText={field === 'link' ? linkError || linkHint : field === 'policy_group' ? 'Use the same group for alternatives. For example, Free Returns becomes free-returns.' : undefined}
                            value={draft[field] || ''} required={field !== 'link'} disabled={field === 'policy_group' && !draft.isNew}
                            maxRows={field === 'details' ? 6 : undefined} multiline={field === 'details'} minRows={field === 'details' ? 3 : undefined} onChange={event => {
                                if (field === 'link') setLinkError('');
                                setDraft({ ...draft, [field]: event.target.value });
                            }} />
                    ))}
                    <TextField select label="Icon" value={draft.icon} onChange={event => setDraft({ ...draft, icon: event.target.value })}>
                        {['return', 'shield', 'delivery', 'support', 'payment'].map(icon => <MenuItem key={icon} value={icon}>{icon}</MenuItem>)}
                    </TextField>
                    <FormControlLabel label="Active" control={<Checkbox checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} />} />
                    {Boolean(Number(draft.usage)) && <Alert severity="info">Saving updates {draft.usage} existing assignments.</Alert>}
                    </Stack>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDraft(null)} disabled={saving}>Cancel</Button>
                    <Button variant="contained" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save card'}</Button>
                </DialogActions>
            </Box>}
        </Dialog>
        {tab === 'categories' && <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack spacing={2}>
                <Typography variant="h6">Category defaults</Typography>
                <TextField select id="trust-category" label="Category" value={categories.some(row => row.id === category) ? category : ''}
                    onChange={event => setParams({ category: event.target.value })}>
                    <MenuItem value="">Select a category</MenuItem>
                    {categories.map(row => <MenuItem key={row.id} value={row.id}>{row.label}</MenuItem>)}
                </TextField>
                {category && <Assignment key={category} scope="category" id={category} cards={cards} report={report}
                    onSaved={() => {
                        void loadLibrary();
                        setMessage({ severity: 'success', text: 'Category assignments saved.' });
                    }} />}
            </Stack>
        </Paper>}
        {tab === 'products' && <Paper variant="outlined" sx={{ p: { xs: 2, sm: 3 } }}>
            <Stack spacing={2}>
                <Typography variant="h6">Product overrides</Typography>
                <Stack direction={{ xs: 'column', sm: 'row' }} component="form" spacing={1} onSubmit={event => {
                    event.preventDefault();
                    void searchProducts(search.trim());
                }}>
                    <TextField label="Search products" value={search} onChange={event => setSearch(event.target.value)} />
                    <Button type="submit" disabled={searchStatus === 'loading'}>Search</Button>
                </Stack>
                {searchStatus === 'loading' && <Typography role="status">Searching products…</Typography>}
                {searchStatus === 'error' && <Alert severity="error" action={<Button onClick={() => searchProducts(submittedSearch)}>Retry</Button>}>Couldn’t load product results.</Alert>}
                {searchStatus === 'ready' && <Typography role="status">{productTotal ? `Showing ${products.length} of ${productTotal} products` : 'No matching products.'}</Typography>}
                {products.length > 0 && <Stack direction="row" useFlexGap flexWrap="wrap">
                    {products.map(row => <Button key={row.id} component={Link} to={`?product=${row.id}`}>{row.name}</Button>)}
                </Stack>}
                {searchStatus === 'ready' && products.length < productTotal && <Box>
                    <Button onClick={() => searchProducts(submittedSearch, productPage + 1)}>Load more products</Button>
                </Box>}
                <details>
                <Typography component="summary" variant="subtitle1" sx={{ cursor: 'pointer', py: 1 }}>Needs primary category</Typography>
                {reviewStatus === 'loading' && <Typography role="status">Loading products for review…</Typography>}
                {reviewStatus === 'error' && <Alert severity="error" action={<Button onClick={() => loadReview()}>Retry</Button>}>Couldn’t load products for review.</Alert>}
                {reviewStatus === 'ready' && review.length === 0 && <Typography variant="body2">No products to review.</Typography>}
                {review.slice(0, 100).map(row => <Button key={row.id} component={Link} to={`?product=${row.id}`}>{row.name}</Button>)}
                <Stack direction="row">
                    <Button disabled={reviewStatus !== 'ready' || !offset} onClick={() => setOffset(offset - 100)}>Previous</Button>
                    <Button disabled={reviewStatus !== 'ready' || review.length <= 100} onClick={() => setOffset(offset + 100)}>Next</Button>
                </Stack>
                </details>
                {product && <>
                    <Button component={Link} to={`/admin/products/${product}/edit`}>Open product editor</Button>
                    <Assignment key={product} scope="product" id={product} cards={cards} report={report}
                        onSaved={async () => {
                            void loadLibrary();
                            void loadReview();
                            setMessage({ severity: 'success', text: 'Product assignments saved.' });
                        }} />
                </>}
            </Stack>
        </Paper>}
    </Stack>;
}
