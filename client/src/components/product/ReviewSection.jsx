import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Box, Typography, Button, Rating, TextField, Divider, Avatar, List, ListItem, ListItemAvatar, ListItemText, Alert, CircularProgress, Tooltip, Chip, Paper, Stack } from '@mui/material';
import { Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions } from '@mui/material';
import RateReviewIcon from '@mui/icons-material/RateReview';
import { Link as RouterLink } from 'react-router-dom';
import { reviewService } from '../../services/reviewService';
import { useAuth } from '../../hooks/useAuth';
import { useFeature, useSettings } from '../../hooks/useSettings';
import { PERMISSIONS } from '../../utils/permissions';
import { getApiErrorMessage } from '../../utils/apiErrors';
import ReviewImageGallery from './ReviewImageGallery';
import ReviewImageUploader from './ReviewImageUploader';

const ReviewSection = ({ slug, section, preview, onVisibleReviewsChange, onRatingChange }) => {
    const reviewsEnabled = useFeature('reviews');
    const requirePurchase = useFeature('requirePurchaseForReview');
    const { settings } = useSettings();
    const imagePolicy = settings?.reviewMedia;
    const imageUploadsEnabled = imagePolicy?.enabled === true;
    const showImages = imageUploadsEnabled && section?.reviewShowImages !== false;
    const layout = section?.reviewGalleryLayout;

    const [reviews, setReviews] = useState([]);
    const [showForm, setShowForm] = useState(false);
    const [formData, setFormData] = useState({ rating: 0, title: '', body: '' });
    const { isAuthenticated, user, hasPermission } = useAuth();
    const canCreate = !preview && isAuthenticated && hasPermission(PERMISSIONS.REVIEWS_CREATE);
    const [uploads, setUploads] = useState([]);
    const [uploadBusy, setUploadBusy] = useState(false);
    const [uploadList, setUploadList] = useState('idle');
    const uploadSession = useRef(null);
    const [submitStatus, setSubmitStatus] = useState(null);
    const [hasPurchased, setHasPurchased] = useState(false);
    const [purchaseLoading, setPurchaseLoading] = useState(false);
    const [myReview, setMyReview] = useState(null); // user's existing review (any status)
    const [myReviewLoading, setMyReviewLoading] = useState(false);
    const [confirmDelete, setConfirmDelete] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const deleteRequest = useRef(null);
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [page, setPage] = useState(1);
    const [hasMore, setHasMore] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [error, setError] = useState(null);
    const [purchaseCheckError, setPurchaseCheckError] = useState(false);
    const dismissTimer = useRef(null);
    // Used to detect stale responses when slug changes rapidly
    const fetchSlugRef = useRef(null);

    // User can write if: authenticated, no existing review (or rejected), and purchase requirement met
    const hasReviewed = myReview && myReview.status !== 'rejected';
    const canWriteReview = canCreate && !hasReviewed && !myReviewLoading && !purchaseLoading && (!requirePurchase || hasPurchased);

    const fetchReviews = useCallback(async (pageNum = 1) => {
        // Capture the slug at call-time; ignore response if slug has since changed
        const calledForSlug = slug;
        fetchSlugRef.current = calledForSlug;

        if (pageNum === 1) {
            setLoading(true);
            setError(null);
        } else {
            setLoadingMore(true);
        }
        try {
            const res = await reviewService.list(calledForSlug, { page: pageNum, limit: 10 });
            // Discard stale response if slug changed while awaiting
            if (fetchSlugRef.current !== calledForSlug) return;

            const rawData = res.data || [];
            const newReviews = Array.isArray(rawData) ? rawData : (rawData.rows || []);

            if (pageNum === 1) {
                setReviews(newReviews);
            } else {
                setReviews(prev => [...prev, ...newReviews]);
            }
            const totalPages = res.meta?.totalPages || 1;
            setHasMore(pageNum < totalPages);
            setPage(pageNum);
        } catch (e) {
            if (fetchSlugRef.current !== calledForSlug) return;
            console.error('Failed to load reviews', e);
            if (pageNum === 1) setError('Failed to load reviews. Please try again later.');
        } finally {
            if (fetchSlugRef.current !== calledForSlug) return;
            if (pageNum === 1) setLoading(false);
            else setLoadingMore(false);
        }
    }, [slug]);

    useEffect(() => {
        if (!reviewsEnabled) return;
        fetchReviews(1);
        return () => { fetchSlugRef.current = null; };
    }, [reviewsEnabled, fetchReviews]);

    useEffect(() => {
        setConfirmDelete(false);
        setDeleting(false);
        setSubmitStatus(null);
        setShowForm(false);
        setFormData({ rating: 0, title: '', body: '' });
        setMyReview(null);
        setMyReviewLoading(false);
        setHasPurchased(false);
        setPurchaseLoading(false);
        setPurchaseCheckError(false);
        if (preview || !reviewsEnabled || !isAuthenticated || !slug) return;
        let active = true;
        setMyReviewLoading(true);
        reviewService.getMyReview(slug).then((review) => {
            if (active) setMyReview(review);
        }).catch(() => {}).finally(() => {
            if (active) setMyReviewLoading(false);
        });
        if (canCreate) {
            setPurchaseLoading(true);
            reviewService.getEligibility(slug).then((result) => {
                if (active) setHasPurchased(result.isVerifiedPurchase);
            }).catch(() => {
                if (active) setPurchaseCheckError(true);
            }).finally(() => {
                if (active) setPurchaseLoading(false);
            });
        }
        return () => {
            active = false;
            deleteRequest.current?.abort();
            deleteRequest.current = null;
        };
    }, [reviewsEnabled, isAuthenticated, canCreate, user?.id, slug, preview]);

    useEffect(() => {
        setUploads([]);
        setUploadList('idle');
        setUploadBusy(false);
        if (!showForm || !imageUploadsEnabled || !canCreate) return;
        const controller = new AbortController();
        setUploadList('loading');
        uploadSession.current = controller;
        reviewService.listUploads(slug, { signal: controller.signal }).then((items) => {
            if (controller.signal.aborted) return;
            setUploads(items);
            setUploadList('ready');
        }).catch((error) => {
            if (controller.signal.aborted) return;
            setUploadList('error');
            setSubmitStatus({ type: 'error', message: getApiErrorMessage(error, 'Could not load saved review attachments. Reopen the form to retry.') });
        });
        return () => {
            controller.abort();
            uploadSession.current = null;
        };
    }, [showForm, imageUploadsEnabled, canCreate, user?.id, slug]);

    const uploadImages = async (items) => {
        const signal = uploadSession.current?.signal;
        if (!signal || uploadBusy) return;
        const byId = new Map(items.map((item) => [item.id, { ...item, status: 'uploading', error: null }]));
        setUploadBusy(true);
        setUploads((current) => [
            ...current.map((item) => byId.get(item.id) || item),
            ...items.filter((item) => !current.some((row) => row.id === item.id)).map((item) => byId.get(item.id)),
        ]);
        for (const item of items) {
            if (signal.aborted) break;
            let result;
            try {
                result = await reviewService.uploadImage(slug, item.id, item.file, { signal });
            } catch (error) {
                result = { status: 'failed', error: getApiErrorMessage(error, 'Upload failed. Try again.') };
            }
            if (!signal.aborted) setUploads((current) => current.map((row) => row.id === item.id ? { ...row, ...result } : row));
        }
        if (!signal.aborted) setUploadBusy(false);
    };

    const addImages = (files) => {
        if (!files.length) return;
        const selections = files.map((file) => ({
            file, kind: file.type.startsWith('video/') ? 'video' : 'image',
        }));
        const videos = [...uploads, ...selections].filter((item) => item.kind === 'video').length;
        const photos = uploads.length + selections.length - videos;
        if (photos > imagePolicy.maxImages || videos > (imagePolicy.maxVideos || 0)
            || selections.some(({ file, kind }) => kind === 'video'
                ? !imagePolicy.videosEnabled || !imagePolicy.videoFormats?.includes(file.type) || file.size > imagePolicy.maxVideoMb * 1024 * 1024
                : !imagePolicy.formats.includes(file.type) || file.size > imagePolicy.maxImageMb * 1024 * 1024)) {
            setSubmitStatus({ type: 'error', message: 'Select files that fit the formats, sizes, and counts shown below.' });
            return;
        }
        setSubmitStatus(null);
        uploadImages(selections.map((selection) => ({ ...selection, id: crypto.randomUUID() })));
    };

    const removeImage = async (upload) => {
        const signal = uploadSession.current?.signal;
        if (!signal || uploadBusy) return;
        setUploadBusy(true);
        try {
            await reviewService.discardImage(slug, upload.id, { signal });
            if (!signal.aborted) setUploads((current) => current.filter((item) => item.id !== upload.id));
        } catch (error) {
            if (!signal.aborted) setSubmitStatus({ type: 'error', message: getApiErrorMessage(error, 'Could not remove the attachment.') });
        } finally {
            if (!signal.aborted) setUploadBusy(false);
        }
    };

    // Auto-dismiss success message
    useEffect(() => {
        if (submitStatus?.type === 'success') {
            dismissTimer.current = setTimeout(() => setSubmitStatus(null), 5000);
        }
        return () => { if (dismissTimer.current) clearTimeout(dismissTimer.current); };
    }, [submitStatus]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (submitting || uploadList === 'loading' || uploadBusy || uploads.some((item) => item.status !== 'staged')) return;

        if (!formData.title?.trim() && !formData.body?.trim()) {
            setSubmitStatus({ type: 'error', message: 'Please provide either a title or a review body.' });
            return;
        }

        setSubmitStatus(null);
        setSubmitting(true);
        try {
            await reviewService.create(slug, { ...formData, imageIds: uploads.map((item) => item.id) });
            setSubmitStatus({ type: 'success', message: 'Thank you! Your review has been submitted and is awaiting approval.' });
            setFormData(prev => ({ ...prev, rating: 0, title: '', body: '' }));
            setShowForm(false);
            // Refresh user's review status
            const updated = await reviewService.getMyReview(slug).catch(() => null);
            setMyReview(updated);
            fetchReviews(1);
        } catch (error) {
            const msg = error?.response?.data?.error?.message || error?.response?.data?.message || 'Review submission failed. Please try again.';
            setSubmitStatus({ type: 'error', message: msg });
        } finally {
            setSubmitting(false);
        }
    };

    const handleDelete = async () => {
        if (preview || !isAuthenticated || !myReview || deleteRequest.current) return;
        const reviewId = myReview.id;
        const controller = new AbortController();
        deleteRequest.current = controller;
        setConfirmDelete(false);
        setDeleting(true);
        setSubmitStatus(null);
        try {
            const rating = await reviewService.removeMine(slug, reviewId, { signal: controller.signal });
            if (controller.signal.aborted) return;
            setReviews((rows) => rows.filter((row) => row.id !== reviewId));
            setMyReview(null);
            if (rating) onRatingChange?.(rating);
            setSubmitStatus({ type: 'success', message: 'Your review was deleted.' });
            void fetchReviews(1);
        } catch (error) {
            if (!controller.signal.aborted) {
                setSubmitStatus({ type: 'error', message: getApiErrorMessage(error, 'Could not delete your review. Try again.') });
            }
        } finally {
            if (!controller.signal.aborted) {
                deleteRequest.current = null;
                setDeleting(false);
            }
        }
    };

    // Render user's own review card (shown at top, with status badge)
    const renderMyReview = () => {
        if (!myReview || myReviewLoading) return null;
        const statusColor = myReview.status === 'approved' ? 'success' : myReview.status === 'rejected' ? 'error' : 'warning';
        const statusLabel = myReview.status === 'approved' ? 'Approved' : myReview.status === 'rejected' ? 'Rejected' : 'Pending Approval';

        return (
            <Paper variant="outlined" sx={{ p: 2, mb: 2, borderRadius: 2, borderColor: `${statusColor}.main`, bgcolor: `${statusColor}.50` }}>
                <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1 }}>
                    <Typography variant="subtitle2" fontWeight={700}>Your Review</Typography>
                    <Chip label={statusLabel} size="small" color={statusColor} sx={{ fontWeight: 700, fontSize: '0.7rem' }} />
                </Stack>
                <Rating value={myReview.rating} readOnly size="small" sx={{ mb: 0.5 }} />
                {myReview.title && <Typography variant="body2" fontWeight={600}>{myReview.title}</Typography>}
                {myReview.body && <Typography variant="body2" color="text.secondary">{myReview.body}</Typography>}
                {showImages && myReview.status !== 'rejected' && (
                    <ReviewImageGallery
                        images={canCreate ? myReview.images : myReview.images?.filter((image) => myReview.status === 'approved' && image.status === 'approved')}
                        slug={slug} audience={canCreate ? 'owner' : 'public'} layout={layout}
                    />
                )}
                {myReview.status === 'rejected' && (
                    <Alert severity="info" sx={{ mt: 1 }} variant="outlined">
                        Your review was not approved. You can submit a new one.
                    </Alert>
                )}
                {!preview && isAuthenticated && (
                    <Button color="error" size="small" sx={{ mt: 1 }} disabled={deleting || submitting || loading || loadingMore}
                        onClick={() => setConfirmDelete(true)}>
                        {deleting ? 'Deleting…' : 'Delete review'}
                    </Button>
                )}
            </Paper>
        );
    };

    useEffect(() => {
        if (typeof onVisibleReviewsChange !== 'function') return;
        onVisibleReviewsChange(reviewsEnabled ? reviews.filter((row) => row.status === 'approved') : []);
    }, [reviews, reviewsEnabled, onVisibleReviewsChange]);

    // All hooks above must run on every render regardless of this flag —
    // bailing out earlier breaks the Rules of Hooks because `reviewsEnabled`
    // is false while settings load, then flips to its resolved value.
    if (!reviewsEnabled) return null;

    return (
        <Box sx={{ mt: 4 }}>
            <Typography variant="h5" component="h2" gutterBottom>{section?.title || 'Customer Reviews'}</Typography>

            {/* User's own review at top */}
            {renderMyReview()}
            <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)}
                aria-labelledby="delete-review-title" aria-describedby="delete-review-description">
                <DialogTitle id="delete-review-title">Delete your review?</DialogTitle>
                <DialogContent>
                    <DialogContentText id="delete-review-description">
                        This removes your rating, review, and any attachments.
                    </DialogContentText>
                </DialogContent>
                <DialogActions>
                    <Button onClick={() => setConfirmDelete(false)} autoFocus>Cancel</Button>
                    <Button color="error" onClick={handleDelete}>Confirm deletion</Button>
                </DialogActions>
            </Dialog>

            {/* Action area */}
            {preview ? null : isAuthenticated ? (
                <>
                    {purchaseCheckError && !hasReviewed && canCreate && (
                        <Alert severity="warning" sx={{ mb: 2 }}>
                            {requirePurchase ? 'We could not verify your purchase history. Try refreshing the page.' : 'We could not check your purchase history. You can still write a review.'}
                        </Alert>
                    )}
                    {purchaseLoading && requirePurchase && !hasReviewed && (
                        <Box display="flex" alignItems="center" gap={1} mb={2}>
                            <CircularProgress size={16} />
                            <Typography variant="body2" color="text.secondary">Checking purchase history...</Typography>
                        </Box>
                    )}
                    {hasReviewed && myReview?.status !== 'rejected' ? null : canWriteReview ? (
                        <Button variant="outlined" onClick={() => setShowForm(!showForm)} disabled={submitting}>
                            {showForm ? 'Cancel' : myReview?.status === 'rejected' ? 'Rewrite Review' : 'Write a Review'}
                        </Button>
                    ) : canCreate && requirePurchase && !hasPurchased && !purchaseLoading && !purchaseCheckError ? (
                        <Typography variant="body2" color="text.secondary">
                            You need to purchase and receive this product before writing a review.
                        </Typography>
                    ) : null}
                </>
            ) : (
                <Button component={RouterLink} to="/login" variant="outlined" color="primary">
                    Login to Write a Review
                </Button>
            )}

            {submitStatus && (
                <Alert severity={submitStatus.type} sx={{ mt: 2 }} onClose={() => setSubmitStatus(null)}>
                    {submitStatus.message}
                </Alert>
            )}

            {showForm && canWriteReview && (
                <Box component="form" onSubmit={handleSubmit} sx={{ mt: 2, p: 3, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}>
                    {hasPurchased && (
                        <Alert severity="info" sx={{ mb: 2 }}>Verified purchase found — your review will be marked as verified.</Alert>
                    )}
                    <Typography component="legend" color="text.primary" fontWeight="medium">Rating (Required)</Typography>
                    <Rating
                        name="rating"
                        value={formData.rating}
                        onChange={(event, newValue) => setFormData({ ...formData, rating: newValue })}
                    />
                    <TextField
                        fullWidth
                        margin="normal"
                        label="Review Title"
                        value={formData.title}
                        onChange={e => setFormData({ ...formData, title: e.target.value })}
                        inputProps={{ maxLength: 255 }}
                        helperText={`${formData.title?.length || 0}/255`}
                    />
                    <TextField
                        fullWidth
                        margin="normal"
                        label="Your Review"
                        multiline
                        rows={4}
                        value={formData.body}
                        onChange={e => setFormData({ ...formData, body: e.target.value })}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSubmit(e);
                        }}
                        inputProps={{ maxLength: 5000 }}
                        helperText={`${formData.body?.length || 0}/5000`}
                    />
                    {imageUploadsEnabled && (
                        <ReviewImageUploader slug={slug} policy={imagePolicy} uploads={uploads} busy={uploadBusy}
                            disabled={submitting || uploadList !== 'ready'} onAdd={addImages} onRetry={(item) => uploadImages([item])} onRemove={removeImage}
                        />
                    )}
                    <Tooltip title={!formData.rating ? "Please select a rating to submit your review" : ""} placement="top">
                        <span>
                            <Button
                                type="submit"
                                variant="contained"
                                color="primary"
                                sx={{ mt: 2 }}
                                disabled={!formData.rating || submitting || uploadList === 'loading' || uploadBusy || uploads.some((item) => item.status !== 'staged')}
                            >
                                {submitting ? 'Submitting...' : 'Submit Review'}
                            </Button>
                        </span>
                    </Tooltip>
                </Box>
            )}

            {loading ? (
                <Box display="flex" justifyContent="center" py={4}><CircularProgress size={32} /></Box>
            ) : error ? (
                <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>
            ) : reviews.length === 0 ? (
                <Box textAlign="center" py={4} sx={{ opacity: 0.8 }}>
                    <RateReviewIcon sx={{ fontSize: 48, color: 'text.disabled', mb: 1 }} />
                    <Typography color="text.secondary">
                        {canWriteReview
                            ? "No reviews yet. Be the first to review this product."
                            : "No reviews yet."}
                    </Typography>
                </Box>
            ) : (
                <List sx={{ mt: 2 }}>
                    {reviews.filter(r => !myReview || r.id !== myReview.id).map((r) => (
                        <React.Fragment key={r.id}>
                            <ListItem alignItems="flex-start">
                                <ListItemAvatar>
                                    <Avatar>{r.User?.firstName?.charAt(0) || 'U'}</Avatar>
                                </ListItemAvatar>
                                <ListItemText
                                    primary={
                                        <Box display="flex" alignItems="center" gap={1} flexWrap="wrap">
                                            <Typography variant="subtitle2">{r.User?.firstName || 'Anonymous'}</Typography>
                                            <Typography variant="caption" color="text.secondary">
                                                {new Date(r.createdAt).toLocaleDateString()}
                                            </Typography>
                                            <Rating value={r.rating} readOnly size="small" />
                                            {r.isVerifiedPurchase && (
                                                <Typography variant="caption" sx={{ color: 'success.main', fontWeight: 600 }}>✓ Verified Purchase</Typography>
                                            )}
                                        </Box>
                                    }
                                    primaryTypographyProps={{ component: 'div' }}
                                    secondary={
                                        <Box mt={1}>
                                            {r.title && <Typography variant="subtitle1" fontWeight="bold">{r.title}</Typography>}
                                            <Typography variant="body2" color="text.primary">{r.body}</Typography>
                                            {showImages && <ReviewImageGallery images={r.images} slug={slug} layout={layout} />}
                                        </Box>
                                    }
                                    secondaryTypographyProps={{ component: 'div' }}
                                />
                            </ListItem>
                            <Divider component="li" />
                        </React.Fragment>
                    ))}
                </List>
            )}

            {hasMore && (
                <Box display="flex" justifyContent="center" mt={2}>
                    <Button
                        variant="outlined"
                        onClick={() => fetchReviews(page + 1)}
                        disabled={loadingMore || deleting}
                    >
                        {loadingMore ? <CircularProgress size={24} /> : 'Load More'}
                    </Button>
                </Box>
            )}
        </Box>
    );
};

export default ReviewSection;
