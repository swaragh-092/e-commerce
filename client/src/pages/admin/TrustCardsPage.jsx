import { useEffect, useState } from 'react';
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, Paper, Stack, TextField, Typography } from '@mui/material';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../../services/api';
import { getCategoryTree } from '../../services/categoryService';
import { getProducts } from '../../services/productService';

const base = '/trust-cards';
const newCard = { policy_group: '', icon: 'shield', title: '', details: '', link: '', active: true };
const read = async (path, params) => (await api.get(base + path, { params })).data.data;
const flatten = (categories, depth = 0) => categories.flatMap(category => [
    { ...category, label: `${'– '.repeat(depth)}${category.name}` },
    ...flatten(category.children || [], depth + 1),
]);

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
            <TextField select label="Add a trust card" value="" onChange={event => setValue([...value, event.target.value])}>
                <MenuItem value="" disabled>Select a card</MenuItem>
                {cards.filter(card => card.active && !value.some(selected => cards.find(item => item.id === selected)?.policy_group === card.policy_group))
                    .map(card => <MenuItem key={card.id} value={card.id}>{card.title}</MenuItem>)}
            </TextField>
        </> : <>
            <TextField select label="Primary category" value={value.primaryCategoryId}
                onChange={event => setValue({ ...value, primaryCategoryId: event.target.value })}>
                <MenuItem value="">Needs review</MenuItem>
                {value.links.map(link => <MenuItem key={link.id} value={link.id}>{link.name}</MenuItem>)}
            </TextField>
            {value.primaryCategoryId && <Typography variant="body2">
                Inherited cards: {value.defaults.filter(card => card.category_id === value.primaryCategoryId)
                    .map(card => card.title).join(', ') || 'None'}
            </Typography>}
            {groups.map(group => {
                const override = value.overrides.find(row => row.policy_group === group);
                return <TextField key={group} select label={group} value={override ? override.card_id ?? 'hide' : ''}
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
    const [categories, setCategories] = useState([]);
    const [review, setReview] = useState([]);
    const [offset, setOffset] = useState(0);
    const [products, setProducts] = useState([]);
    const [search, setSearch] = useState('');
    const [draft, setDraft] = useState(null);
    const [message, setMessage] = useState(null);
    const [saving, setSaving] = useState(false);
    const product = params.get('product');
    const category = params.get('category');
    const [report] = useState(() => (error) => setMessage({ severity: 'error', text: error.response?.data?.message || 'The request failed. Please retry.' }));

    useEffect(() => {
        read('/library').then(setCards).catch(report);

        getCategoryTree().then(data => setCategories(flatten(data.data || []))).catch(report);
    }, [report]);

    useEffect(() => {
        let live = true;
        read('/review', { offset }).then(rows => { if (live) setReview(rows); })
            .catch(error => { if (live) report(error); });
        return () => { live = false; };
    }, [offset, report]);

    const saveCard = async (event) => {
        event.preventDefault();
        const { id = crypto.randomUUID(), usage, ...body } = draft;
        setSaving(true);
        try {
            await api.put(`${base}/library/${id}`, body);
            setCards(await read('/library'));
            setDraft(null);
            setMessage({ severity: 'success', text: 'Trust card saved.' });
        } catch (error) {
            report(error);
        } finally {
            setSaving(false);
        }
    };

    return <Stack spacing={3}>
        <Typography variant="h4">Trust cards</Typography>
        {message && <Alert severity={message.severity} onClose={() => setMessage(null)}>{message.text}</Alert>}
        <Paper sx={{ p: 2 }}>
            <Stack spacing={2}>
                <Typography variant="h6">Library</Typography>
                <Box><Button variant="contained" onClick={() => setDraft({ ...newCard })}>Create card</Button></Box>
                {cards.map(card => <Box key={card.id}>
                    <Button onClick={() => setDraft(card)}>{card.title}</Button>
                    <Typography component="span" variant="body2">{card.usage} assignments{card.active ? '' : ' · Archived'}</Typography>
                </Box>)}
                {draft && <Stack component="form" spacing={2} onSubmit={saveCard}>
                    {['title', 'policy_group', 'details', 'link'].map(field => (
                        <TextField key={field} label={{ title: 'Title', policy_group: 'Policy group', details: 'Details', link: 'Policy link' }[field]}
                            helperText={field === 'policy_group' ? 'Use the same key for alternatives, such as returns.' : undefined}
                            value={draft[field] || ''} required={field !== 'link'} disabled={field === 'policy_group' && Boolean(draft.id)}
                            multiline={field === 'details'} onChange={event => setDraft({ ...draft, [field]: event.target.value })} />
                    ))}
                    <TextField select label="Icon" value={draft.icon} onChange={event => setDraft({ ...draft, icon: event.target.value })}>
                        {['return', 'shield', 'delivery', 'support', 'payment'].map(icon => <MenuItem key={icon} value={icon}>{icon}</MenuItem>)}
                    </TextField>
                    <FormControlLabel label="Active" control={<Checkbox checked={draft.active} onChange={event => setDraft({ ...draft, active: event.target.checked })} />} />
                    {Boolean(Number(draft.usage)) && <Alert severity="info">Saving updates {draft.usage} existing assignments.</Alert>}
                    <Stack direction="row" spacing={1}>
                        <Button variant="contained" type="submit" disabled={saving}>Save card</Button>
                        <Button onClick={() => setDraft(null)}>Cancel</Button>
                    </Stack>
                </Stack>}
            </Stack>
        </Paper>
        <Paper sx={{ p: 2 }}>
            <Stack spacing={2}>
                <Typography variant="h6">Category defaults</Typography>
                <TextField select label="Category" value={categories.some(row => row.id === category) ? category : ''}
                    onChange={event => setParams({ category: event.target.value })}>
                    <MenuItem value="">Select a category</MenuItem>
                    {categories.map(row => <MenuItem key={row.id} value={row.id}>{row.label}</MenuItem>)}
                </TextField>
                {category && <Assignment key={category} scope="category" id={category} cards={cards} report={report}
                    onSaved={() => setMessage({ severity: 'success', text: 'Category assignments saved.' })} />}
            </Stack>
        </Paper>
        <Paper sx={{ p: 2 }}>
            <Stack spacing={2}>
                <Typography variant="h6">Product overrides</Typography>
                <Stack direction="row" component="form" spacing={1} onSubmit={async event => {
                    event.preventDefault();
                    try {
                        const data = await getProducts({ search, limit: 25 });
                        setProducts(Array.isArray(data.data) ? data.data : data.data?.products || []);
                    } catch (error) { report(error); }
                }}>
                    <TextField label="Search products" value={search} onChange={event => setSearch(event.target.value)} />
                    <Button type="submit">Search</Button>
                </Stack>
                {products.map(row => <Button key={row.id} component={Link} to={`?product=${row.id}`}>{row.name}</Button>)}
                <Typography variant="subtitle1">Needs primary category</Typography>
                {review.length === 0 && <Typography variant="body2">No products to review.</Typography>}
                {review.slice(0, 100).map(row => <Button key={row.id} component={Link} to={`?product=${row.id}`}>{row.name}</Button>)}
                <Stack direction="row">
                    <Button disabled={!offset} onClick={() => setOffset(offset - 100)}>Previous</Button>
                    <Button disabled={review.length <= 100} onClick={() => setOffset(offset + 100)}>Next</Button>
                </Stack>
                {product && <>
                    <Button component={Link} to={`/admin/products/${product}/edit`}>Open product editor</Button>
                    <Assignment key={product} scope="product" id={product} cards={cards} report={report}
                        onSaved={async () => {
                            setReview(await read('/review', { offset }));
                            setMessage({ severity: 'success', text: 'Product assignments saved.' });
                        }} />
                </>}
            </Stack>
        </Paper>
    </Stack>;
}
