import React, { useState, useContext, useEffect, useCallback } from 'react';
import {
    Box, Typography, Tabs, Tab, Paper, Container, TextField, Button, Alert,
    List, ListItem, ListItemText, ListItemSecondaryAction, IconButton, Chip,
    Dialog, DialogTitle, DialogContent, DialogActions, Divider, CircularProgress,
    Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, InputAdornment, Autocomplete, Switch, FormControlLabel
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import StarIcon from '@mui/icons-material/Star';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import AddIcon from '@mui/icons-material/Add';
import { AuthContext } from '../../context/AuthContext';
import { userService } from '../../services/userService';
import AvatarUploader from '../../components/common/AvatarUploader';
import PageSEO from '../../components/common/PageSEO';
import { Link } from 'react-router-dom';
import { useSettings } from '../../hooks/useSettings';
import CenteredLoader from '../../components/common/CenteredLoader';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { useNotification } from '../../context/NotificationContext';
import { Visibility, VisibilityOff } from '@mui/icons-material';
import { getPasswordChecks } from '../../utils/authValidation';
import TabPanel from '../../components/common/TabPanel';
import TwoFactorSetup from '../../components/storefront/TwoFactorSetup';
import DeleteAccount from '../../components/storefront/DeleteAccount';
import ActiveSessions from '../../components/storefront/ActiveSessions';
import AccountDownloads from '../../components/storefront/AccountDownloads';
import { INDIAN_STATES } from '../../utils/indianStates';
import newsletterService from '../../services/newsletterService';
import { PERMISSIONS } from '../../utils/permissions';
import { isReadOnlyStorefrontPreview, storefrontPreviewLink } from '../../utils/previewStorage';

import SupportLink from '../../components/support/SupportLink';

const AccountPage = () => {
    const { user, updateProfile, refreshUser, hasPermission } = useContext(AuthContext);
    const { confirm } = useNotification();
    const { settings, features } = useSettings();
    const [tab, setTab] = useState(0);
    const accountPage = settings?.accountPage || {};
    const layout = accountPage.layout || 'tabs';
    const useSidebarLayout = layout === 'sidebar';
    const showSupportInfo = accountPage.showSupportInfo === true;

    if (!user) return null;
    const isCustomer = user.role === 'customer' && !(user.roles || []).some((role) => {
        const slug = typeof role === 'string' ? role : role?.slug || role?.name || role?.role;
        return slug && slug !== 'customer';
    });

    return (
        <Container maxWidth="md" sx={{ py: 4 }}>
            <PageSEO title="My Account" type="noindex" />
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 2 }}>
                <Typography variant="h4" component="h1">My Account</Typography>
                {(isReadOnlyStorefrontPreview || hasPermission(PERMISSIONS.ACCOUNT_SELF)) && (
                    <Button component={Link} to={storefrontPreviewLink('/account/enquiries')} variant="outlined">My Enquiries</Button>
                )}
            </Box>
            <Paper sx={{ width: '100%', display: useSidebarLayout ? { xs: 'block', md: 'grid' } : 'block', gridTemplateColumns: useSidebarLayout ? '220px minmax(0, 1fr)' : undefined }}>
                <Box sx={{ borderBottom: useSidebarLayout ? { xs: 1, md: 0 } : 1, borderRight: useSidebarLayout ? { md: 1 } : 0, borderColor: 'divider' }}>
                    <Tabs
                        value={tab}
                        onChange={(_, v) => setTab(v)}
                        variant="scrollable"
                        scrollButtons="auto"
                        orientation={useSidebarLayout ? 'vertical' : 'horizontal'}
                        sx={{ minHeight: useSidebarLayout ? { md: 360 } : undefined }}
                    >
                        <Tab label="Profile" />
                        <Tab label="Addresses" />
                        <Tab label="Password" />
                        <Tab label="Security" />
                        <Tab label="Email Preferences" />
                    </Tabs>
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <TabPanel value={tab} index={0} sx={{ p: 3 }}>
                        <ProfileTab user={user} updateProfile={updateProfile} />
                    </TabPanel>
                    <TabPanel value={tab} index={1} sx={{ p: 3 }}>
                        <AddressesTab />
                    </TabPanel>
                    <TabPanel value={tab} index={2} sx={{ p: 3 }}>
                        <PasswordTab />
                    </TabPanel>
                    <TabPanel value={tab} index={3} sx={{ p: { xs: 2, sm: 3 } }}>
                        <TwoFactorSetup user={user} onUpdate={refreshUser} />
                        <ActiveSessions />
                        {(user.scheduledDeletionAt || (isCustomer && features?.accountDeletion === true)) && (
                            <DeleteAccount user={user} onUpdate={refreshUser} />
                        )}
                    </TabPanel>
                    <TabPanel value={tab} index={4} sx={{ p: 3 }}>
                        <EmailPreferencesTab />
                    </TabPanel>
                </Box>
            </Paper>
            <AccountDownloads key={user.id} />
            {!isReadOnlyStorefrontPreview && <Box sx={{ mt: 2, display: 'flex', gap: 2, alignItems: 'center' }}>
                <Button component={Link} to="/account/support">My support requests</Button>
                <SupportLink placement="account" />
            </Box>}
            {showSupportInfo && (
                <Paper sx={{ mt: 3, p: 3, border: '1px solid', borderColor: 'divider' }} elevation={0}>
                    <Typography variant="subtitle1" fontWeight={700} gutterBottom>Need help?</Typography>
                    <Typography variant="body2" color="text.secondary">
                        Contact support from your order details page or reach out with your registered email for faster help.
                    </Typography>
                </Paper>
            )}
        </Container>
    );
};

const EmailPreferencesTab = () => {
    const { features } = useSettings();
    const newsletterEnabled = features?.newsletter === true;
    const [subscribed, setSubscribed] = useState(false);
    const [pending, setPending] = useState(false);
    // True when the subscription is pending but no confirm email was queued
    // for the CURRENT session (server reports confirmationQueued). Suppresses
    // the "check your inbox" notice so it cannot contradict reality after a
    // reload following a failed send.
    const [confirmEmailFailed, setConfirmEmailFailed] = useState(false);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [status, setStatus] = useState(null);

    useEffect(() => {
        let active = true;
        newsletterService.getMyStatus()
            .then((result) => {
                if (!active) return;
                setSubscribed(result.subscribed);
                setPending(Boolean(result.pending));
                setConfirmEmailFailed(Boolean(result.pending) && result?.confirmationQueued === false);
            })
            .catch((error) => { if (active) setStatus({ type: 'error', message: getApiErrorMessage(error, 'Could not load email preferences.') }); })
            .finally(() => { if (active) setLoading(false); });
        return () => { active = false; };
    }, []);

    const handleChange = async (event) => {
        const nextValue = event.target.checked;
        if (nextValue && !newsletterEnabled) return;
        const previousValue = subscribed;
        const previousPending = pending;
        const previousConfirmEmailFailed = confirmEmailFailed;
        setSubscribed(nextValue);
        setSaving(true);
        setStatus(null);
        try {
            const result = await newsletterService.updateMyStatus(nextValue);
            if (nextValue && result?.pending) {
                setSubscribed(false);
                setPending(true);
                if (result?.confirmationQueued === false) {
                    setConfirmEmailFailed(true);
                    setStatus({ type: 'error', message: 'Subscription saved, but the confirmation email could not be sent. Please try again in a few minutes.' });
                } else {
                    setConfirmEmailFailed(false);
                    setStatus({ type: 'info', message: 'Almost done — check your email to confirm your subscription.' });
                }
            } else {
                setPending(false);
                setConfirmEmailFailed(false);
                setStatus({ type: 'success', message: nextValue ? 'You are subscribed to store updates.' : 'You have unsubscribed from store updates.' });
            }
        } catch (error) {
            setSubscribed(previousValue);
            setPending(previousPending);
            setConfirmEmailFailed(previousConfirmEmailFailed);
            setStatus({ type: 'error', message: getApiErrorMessage(error, 'Could not save your email preference.') });
        } finally {
            setSaving(false);
        }
    };

    return (
        <Box>
            <Typography variant="h6" gutterBottom>Email preferences</Typography>
            <Typography color="text.secondary" variant="body2" sx={{ mb: 2 }}>
                Choose whether you receive promotional emails. Order and account security emails are always sent when needed.
            </Typography>
            {!newsletterEnabled && <Alert severity="info" sx={{ mb: 2 }}>New newsletter subscriptions are paused. You can still unsubscribe.</Alert>}
            {pending && !subscribed && !confirmEmailFailed && <Alert severity="info" sx={{ mb: 2 }}>Your subscription is awaiting email confirmation. Check your inbox for the confirm link.</Alert>}
            {status && <Alert severity={status.type} sx={{ mb: 2 }}>{status.message}</Alert>}
            <FormControlLabel
                control={<Switch checked={subscribed} onChange={handleChange} disabled={loading || saving || (!newsletterEnabled && !subscribed)} />}
                label="Offers, new products, and store updates"
            />
            {loading && <CircularProgress size={18} sx={{ ml: 1, verticalAlign: 'middle' }} />}
        </Box>
    );
};

/* ─── Profile Tab ─────────────────────────────────────────────────────── */
const ProfileTab = ({ user, updateProfile }) => {
    const [formData, setFormData] = useState({
        firstName: user?.firstName || '',
        lastName: user?.lastName || '',
        phone: user?.profile?.phone || '',
    });
    const [status, setStatus] = useState(null);
    const [validationErrors, setValidationErrors] = useState({});

    const handleSubmit = async (e) => {
        e.preventDefault();
        setValidationErrors({});
        setStatus(null);

        // Simple frontend validation
        if (formData.phone && !/^\d{10,12}$/.test(formData.phone)) {
            setValidationErrors({ phone: 'Phone number must be between 10 and 12 digits and contain only numbers' });
            return;
        }

        try {
            await updateProfile(formData);
            setStatus({ type: 'success', message: 'Profile updated successfully' });
        } catch (error) {
            const errData = error?.response?.data?.error;
            if (errData?.code === 'VALIDATION_ERROR' && errData?.details) {
                const errors = {};
                errData.details.forEach(d => { errors[d.field] = d.message; });
                setValidationErrors(errors);
            } else {
                setStatus({ type: 'error', message: getApiErrorMessage(error, 'Update failed') });
            }
        }
    };

    return (
        <Box component="form" onSubmit={handleSubmit} sx={{ maxWidth: 400 }}>
            <AvatarUploader />
            {status && <Alert severity={status.type} sx={{ mb: 2 }}>{status.message}</Alert>}
            <TextField fullWidth label="First Name" name="firstName" value={formData.firstName}
                onChange={(e) => setFormData({ ...formData, firstName: e.target.value })} margin="normal" required />
            <TextField fullWidth label="Last Name" name="lastName" value={formData.lastName}
                onChange={(e) => setFormData({ ...formData, lastName: e.target.value })} margin="normal" required />
            <TextField fullWidth label="Phone" name="phone" value={formData.phone}
                onChange={(e) => setFormData({ ...formData, phone: e.target.value })} margin="normal"
                error={!!validationErrors.phone} helperText={validationErrors.phone} />
            <Button type="submit" variant="contained" color="primary" sx={{ mt: 2 }}>Save Changes</Button>
        </Box>
    );
};

/* ─── Addresses Tab ───────────────────────────────────────────────────── */
const emptyAddr = { label: '', fullName: '', phone: '', addressLine1: '', addressLine2: '', city: '', state: '', postalCode: '', country: '', gstin: '' };
const addressFieldRow = {
    display: 'grid',
    gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
    gap: 2,
    alignItems: 'start',
};

const AddressesTab = () => {
    const [addresses, setAddresses] = useState([]);
    const [loading, setLoading] = useState(true);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(emptyAddr);
    const [saving, setSaving] = useState(false);
    const [alert, setAlert] = useState(null);
    const [validationErrors, setValidationErrors] = useState({});

    const fetchAddresses = useCallback(async () => {
        setLoading(true);
        try {
            const data = await userService.getAddresses();
            setAddresses(Array.isArray(data) ? data : data?.rows || []);
        } catch (err) {
            setAlert({ type: 'error', message: 'Failed to load addresses.' });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { fetchAddresses(); }, [fetchAddresses]);

    const openCreate = () => { setEditing(null); setForm(emptyAddr); setValidationErrors({}); setDialogOpen(true); };
    const openEdit = (addr) => { setEditing(addr); setForm({ ...addr, phone: addr.phone ?? '' }); setValidationErrors({}); setDialogOpen(true); };

    const handleSave = async () => {
        if (!form.phone.trim()) {
            setValidationErrors((errors) => ({ ...errors, phone: 'Phone number is required' }));
            return;
        }

        setSaving(true);
        setValidationErrors({});
        try {
            if (editing) await userService.updateAddress(editing.id, form);
            else await userService.createAddress(form);
            setDialogOpen(false);
            fetchAddresses();
        } catch (err) {
            const errData = err?.response?.data?.error;
            if (errData?.code === 'VALIDATION_ERROR' && errData?.details) {
                const errors = {};
                errData.details.forEach(detail => { errors[detail.field] = detail.message; });
                setValidationErrors(errors);
            } else {
                setAlert({ type: 'error', message: getApiErrorMessage(err, 'Failed to save address.') });
            }
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id) => {
        const confirmed = await confirm(
            'Delete Address',
            'Are you sure you want to delete this address?',
            'error'
        );
        if (!confirmed) return;
        try {
            await userService.deleteAddress(id);
            setAddresses((prev) => prev.filter((a) => a.id !== id));
        } catch (err) {
            setAlert({ type: 'error', message: getApiErrorMessage(err, 'Failed to delete address.') });
        }
    };

    const handleSetDefault = async (id) => {
        try {
            await userService.setDefaultAddress(id);
            setAddresses((prev) => prev.map((a) => ({ ...a, isDefault: a.id === id })));
        } catch (err) {
            setAlert({ type: 'error', message: getApiErrorMessage(err, 'Failed to set default address.') });
        }
    };

    const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));

    if (loading) return <CenteredLoader message="Loading your addresses..." minHeight="220px" />;

    return (
        <Box>
            {alert && <Alert severity={alert.type} onClose={() => setAlert(null)} sx={{ mb: 2 }}>{alert.message}</Alert>}
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
                <Typography variant="h6">Saved Addresses</Typography>
                <Button startIcon={<AddIcon />} variant="outlined" size="small" onClick={openCreate}>Add Address</Button>
            </Box>

            {addresses.length === 0 ? (
                <Typography color="text.secondary">No addresses saved yet.</Typography>
            ) : (
                <List disablePadding>
                    {addresses.map((addr, i) => (
                        <React.Fragment key={addr.id}>
                            {i > 0 && <Divider />}
                            <ListItem alignItems="flex-start" sx={{ pr: 12 }}>
                                <ListItemText
                                    primary={
                                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                            <Typography variant="body1" fontWeight={600}>{addr.label || 'Address'}</Typography>
                                            {addr.isDefault && <Chip label="Default" size="small" color="primary" />}
                                        </Box>
                                    }
                                    primaryTypographyProps={{ component: 'div' }}
                                    secondary={
                                        <Box component="span">
                                            <Typography variant="body2" component="span" sx={{ display: 'block' }}>{addr.fullName}</Typography>
                                            <Typography variant="body2" component="span" sx={{ display: 'block' }}>{addr.addressLine1}{addr.addressLine2 ? `, ${addr.addressLine2}` : ''}</Typography>
                                            <Typography variant="body2" component="span" sx={{ display: 'block' }}>{addr.city}, {addr.state} {addr.postalCode}, {addr.country}</Typography>
                                            {addr.phone && <Typography variant="body2" component="span" sx={{ display: 'block' }}>{addr.phone}</Typography>}
                                            {addr.gstin && <Typography variant="body2" component="span" sx={{ display: 'block' }}>GSTIN: {addr.gstin}</Typography>}
                                        </Box>
                                    }
                                    secondaryTypographyProps={{ component: 'div' }}
                                />
                                <ListItemSecondaryAction>
                                    <Tooltip title="Edit">
                                        <IconButton size="small" onClick={() => openEdit(addr)}><EditIcon fontSize="small" /></IconButton>
                                    </Tooltip>
                                    {!addr.isDefault ? (
                                        <Tooltip title="Set as Default">
                                            <IconButton size="small" onClick={() => handleSetDefault(addr.id)}><StarBorderIcon fontSize="small" /></IconButton>
                                        </Tooltip>
                                    ) : (
                                        <Tooltip title="Default Address">
                                            <span>
                                                <IconButton size="small" disabled><StarIcon fontSize="small" color="primary" /></IconButton>
                                            </span>
                                        </Tooltip>
                                    )}
                                    <Tooltip title="Delete">
                                        <IconButton size="small" color="error" onClick={() => handleDelete(addr.id)}><DeleteIcon fontSize="small" /></IconButton>
                                    </Tooltip>
                                </ListItemSecondaryAction>
                            </ListItem>
                        </React.Fragment>
                    ))}
                </List>
            )}

            <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="sm" fullWidth>
                <DialogTitle>{editing ? 'Edit Address' : 'Add Address'}</DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 2 }}>
                    <TextField size="small" label="Label (e.g. Home, Work)" value={form.label} onChange={(e) => set('label', e.target.value)} error={!!validationErrors.label} helperText={validationErrors.label} />
                    <TextField size="small" label="Full Name" value={form.fullName} onChange={(e) => set('fullName', e.target.value)} required error={!!validationErrors.fullName} helperText={validationErrors.fullName} />
                    <TextField size="small" label="Phone" type="tel" autoComplete="tel" required value={form.phone} onChange={(e) => set('phone', e.target.value)} error={!!validationErrors.phone} helperText={validationErrors.phone} />
                    <TextField size="small" label="Address Line 1" value={form.addressLine1} onChange={(e) => set('addressLine1', e.target.value)} required error={!!validationErrors.addressLine1} helperText={validationErrors.addressLine1} />
                    <TextField size="small" label="Address Line 2 (optional)" value={form.addressLine2} onChange={(e) => set('addressLine2', e.target.value)} error={!!validationErrors.addressLine2} helperText={validationErrors.addressLine2} />
                    <Box sx={addressFieldRow}>
                        <TextField size="small" label="City" value={form.city} onChange={(e) => set('city', e.target.value)} required fullWidth error={!!validationErrors.city} helperText={validationErrors.city} />
                        <Autocomplete options={INDIAN_STATES} value={form.state || null} onChange={(_, v) => set('state', v || '')} fullWidth freeSolo size="small" renderInput={(params) => <TextField {...params} label="State/Province" error={!!validationErrors.state} helperText={validationErrors.state} />} />
                    </Box>
                    <Box sx={addressFieldRow}>
                        <TextField size="small" label="Postal Code" value={form.postalCode} onChange={(e) => set('postalCode', e.target.value)} required fullWidth error={!!validationErrors.postalCode} helperText={validationErrors.postalCode} />
                        <TextField size="small" label="Country" value={form.country} onChange={(e) => set('country', e.target.value)} required fullWidth error={!!validationErrors.country} helperText={validationErrors.country} />
                    </Box>
                    <TextField size="small" label="GSTIN (for B2B)" value={form.gstin} onChange={(e) => set('gstin', e.target.value.toUpperCase())}
                        placeholder="e.g. 22AAAAA0000A1Z5" error={!!validationErrors.gstin} helperText={validationErrors.gstin}
                        InputProps={{ sx: { fontFamily: 'monospace', letterSpacing: 1 } }} />
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
                    <Button variant="contained" onClick={handleSave} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
};

/* ─── Password Tab ────────────────────────────────────────────────────── */
const PasswordTab = () => {
    const [passwords, setPasswords] = useState({ currentPassword: '', newPassword: '', confirmPassword: ''});
    const [status, setStatus] = useState(null);
    const [validationErrors, setValidationErrors] = useState({});
    const [showPassword, setShowPassword] = useState({
        currentPassword: false,
        newPassword: false,
        confirmPassword: false
    });

    const PasswordChecklist = ({ password }) => {
        const checks = getPasswordChecks(password);

        const missingRules = [
            !checks.length && 'At least 8 characters',
            !checks.uppercase && '1 uppercase letter',
            !checks.lowercase && '1 lowercase letter',
            !checks.number && '1 number',
            !checks.symbol && '1 special character',
        ].filter(Boolean);

        return (
            <Typography component="div" sx={{ mt: 1 }}>
                {missingRules.map((rule, index) => (
                    <Typography
                        key={index}
                        variant="caption"
                        sx={{ display: 'block', color: 'error.main' }}
                    >
                        {rule}
                    </Typography>
                ))}
            </Typography>
        );
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        setValidationErrors({});
        setStatus(null);
        try {
            await userService.changePassword(passwords);
            setStatus({ type: 'success', message: 'Password changed successfully' });
            setPasswords({ currentPassword: '', newPassword: '', confirmPassword: '' });
        } catch (error) {
            const errData = error?.response?.data?.error;
            if (errData?.code === 'VALIDATION_ERROR' && errData?.details) {
                const errors = {};
                errData.details.forEach(d => { errors[d.field] = d.message; });
                setValidationErrors(errors);
            } else {
                setStatus({ type: 'error', message: getApiErrorMessage(error, 'Password change failed') });
            }
        }
    };

    const handleToggle = (field) => {
        setShowPassword(prev => ({
            ...prev,
            [field]: !prev[field]
        }));
    };

    const renderPasswordField = (name, label) => {
        const isNewPassword = name === 'newPassword';

        return (
            <TextField
                fullWidth
                type={showPassword[name] ? 'text' : 'password'}
                label={label}
                name={name}
                value={passwords[name]}
                onChange={(e) => setPasswords({ ...passwords, [name]: e.target.value })}
                margin="normal"
                error={!!validationErrors[name]}
                helperText={
                    isNewPassword ? (
                        validationErrors[name] ? (
                            // 🔴 Show backend error ONLY
                            <Typography variant="caption" color="error">
                                {validationErrors[name]}
                            </Typography>
                        ) : (
                            // 🟢 Show checklist ONLY if no backend error
                            <PasswordChecklist password={passwords.newPassword} />
                        )
                    ) : (
                        validationErrors[name]
                    )
                }
                InputProps={{
                    endAdornment: (
                        <InputAdornment position="end">
                            <IconButton
                                onClick={() => handleToggle(name)}
                                onMouseDown={(e) => e.preventDefault()}
                                edge="end"
                            >
                                {showPassword[name] ? <VisibilityOff /> : <Visibility />}
                            </IconButton>
                        </InputAdornment>
                    )
                }}
            />
        );
    };

    return (
        <Box component="form" onSubmit={handleSubmit} sx={{ maxWidth: 400 }}>
            {status && <Alert severity={status.type} sx={{ mb: 2 }}>{status.message}</Alert>}
            {renderPasswordField('currentPassword', 'Current Password')}
            {renderPasswordField('newPassword', 'New Password')}
            {renderPasswordField('confirmPassword', 'Confirm Password')}
            <Button type="submit" variant="contained" color="secondary" sx={{ mt: 2 }}>Update Password</Button>
        </Box>
    );
};

export default AccountPage;
