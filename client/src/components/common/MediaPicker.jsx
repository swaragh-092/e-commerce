import React, { useState, useEffect, useMemo, useRef, useCallback, useId } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Tabs,
  Tab,
  Box,
  Grid,
  Card,
  CardMedia,
  Typography,
  CircularProgress,
  TextField,
  InputAdornment,
  IconButton,
  Paper,
  Divider,
  Fade,
  FormControl,
  Select,
  MenuItem,
  InputLabel,
  ToggleButtonGroup,
  ToggleButton,
  Tooltip,
  Alert,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import PhotoLibraryIcon from '@mui/icons-material/PhotoLibrary';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseIcon from '@mui/icons-material/Close';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import CalendarTodayIcon from '@mui/icons-material/CalendarToday';
import StorageIcon from '@mui/icons-material/Storage';
import CategoryIcon from '@mui/icons-material/Category';
import { mediaService } from '../../services/mediaService';
import MediaUploader from './MediaUploader';
import { getMediaUrl } from '../../utils/media';

const CACHE_TTL = 30000; // 30 seconds

/**
 * A WordPress-style media picker dialog.
 * Allows selecting existing media from the library or uploading new ones.
 *
 * @param {boolean}  open        - Dialog open state
 * @param {function} onClose     - Callback when dialog closes
 * @param {function} onSelect    - Callback when media is selected. Returns an array of media objects.
 * @param {boolean}  multiple    - Allow multiple selection (default: false)
 * @param {string}   title       - Custom dialog title
 */
const MediaPicker = ({ open, onClose, onSelect, multiple = false, title = 'Select Media' }) => {
  const titleId = useId();
  const tabsAction = useRef(null);
  const activeRef = useRef(open);
  const tabChosenRef = useRef(false);
  const [tab, setTab] = useState(0); // 0: Upload, 1: Library
  const [media, setMedia] = useState([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState([]); // Array of media objects
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [sortBy, setSortBy] = useState('date');
  const [sortDir, setSortDir] = useState('desc');
  const observerRef = useRef(null);
  const cacheRef = useRef(new Map());
  const requestIdRef = useRef(0);
  const abortControllerRef = useRef(null);
  const [loadError, setLoadError] = useState('');
  const preserveTab = () => { tabChosenRef.current = true; };

  useEffect(() => {
    tabChosenRef.current = false;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const frame = requestAnimationFrame(() => tabsAction.current?.updateIndicator());
    return () => cancelAnimationFrame(frame);
  }, [open, tab]);

  const cacheKey = `${sortBy}:${sortDir}`;
  const previousSortKeyRef = useRef(cacheKey);

  const fetchMedia = useCallback(async (pageNum = 1, isLoadMore = false, isBackground = false) => {
    const requestId = ++requestIdRef.current;

    if (!isLoadMore) {
      abortControllerRef.current?.abort();
      abortControllerRef.current = new AbortController();
    }

    if (isLoadMore) setLoadingMore(true);
    else if (!isBackground) setLoading(true);

    try {
      const res = await mediaService.list(
        {
          page: pageNum,
          limit: 30,
          sortBy,
          sortDir,
        },
        abortControllerRef.current?.signal
      );

      if (requestId !== requestIdRef.current) return [];

      const newMedia = res.data || [];
      const meta = res.meta || {};

      if (pageNum === 1) {
        setMedia(newMedia);
        cacheRef.current.set(cacheKey, {
          items: newMedia,
          timestamp: Date.now(),
        });
        if (newMedia.length > 0 && !tabChosenRef.current) setTab(1);
      } else {
        setMedia((prev) => [...prev, ...newMedia]);
      }

      setLoadError('');
      setHasMore(newMedia.length > 0 && meta.page < meta.totalPages);
      setPage(pageNum);
      return newMedia;
    } catch (err) {
      if (err?.name !== 'CanceledError' && err?.code !== 'ERR_CANCELED') {
        if (requestId === requestIdRef.current) {
          setLoadError('Failed to load media. Please try again.');
        }
      }
      return [];
    } finally {
      if (requestId === requestIdRef.current) {
        setLoading(false);
        setLoadingMore(false);
      }
    }
  }, [cacheKey, sortBy, sortDir]);

  // Reset state when opening
  useEffect(() => {
    if (open) {
      activeRef.current = true;
      setSelected([]);
      setLoadError('');

      const cached = cacheRef.current.get(cacheKey);
      if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
        setMedia(cached.items);
        if (!tabChosenRef.current) setTab(cached.items.length > 0 ? 1 : 0);
        // Refresh in background silently
        fetchMedia(1, false, true);
      } else {
        fetchMedia(1);
      }
    } else {
      activeRef.current = false;
      requestIdRef.current += 1;
      abortControllerRef.current?.abort();
    }
  }, [cacheKey, fetchMedia, open]);

  // Refresh when sort changes
  useEffect(() => {
    if (open && previousSortKeyRef.current !== cacheKey) {
      previousSortKeyRef.current = cacheKey;
      fetchMedia(1);
    }
  }, [cacheKey, fetchMedia, open]);

  useEffect(() => () => {
    activeRef.current = false;
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
  }, []);

  // Infinite scroll observer
  useEffect(() => {
    if (!open || !hasMore || loading || loadingMore) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting) {
          handleLoadMore();
        }
      },
      { threshold: 0.1 }
    );

    const currentRef = observerRef.current;
    if (currentRef) {
      observer.observe(currentRef);
    }

    return () => {
      if (currentRef) {
        observer.unobserve(currentRef);
      }
      observer.disconnect();
    };
  }, [open, hasMore, loading, loadingMore]);

  const handleLoadMore = () => {
    if (!loading && !loadingMore && hasMore) {
      fetchMedia(page + 1, true);
    }
  };

  const filteredMedia = useMemo(() => {
    if (!search.trim()) return media;
    const s = search.toLowerCase();
    return media.filter(
      (m) =>
        m.originalName?.toLowerCase().includes(s) ||
        m.filename?.toLowerCase().includes(s)
    );
  }, [media, search]);

  const handleToggleSelect = (item) => {
    if (multiple) {
      const isSelected = selected.find((s) => s.id === item.id);
      if (isSelected) {
        setSelected(selected.filter((s) => s.id !== item.id));
      } else {
        setSelected([...selected, item]);
      }
    } else {
      setSelected([item]);
    }
  };

  const handleClose = () => {
    activeRef.current = false;
    requestIdRef.current += 1;
    abortControllerRef.current?.abort();
    onClose();
  };

  const handleConfirm = () => {
    if (!activeRef.current || selected.length === 0) return;
    onSelect(multiple ? selected : (selected[0] ? [selected[0]] : []));
    handleClose();
  };

  const handleUploadSuccess = (newMedia) => {
    if (!activeRef.current) return;
    // If it's a single upload and we are in single mode, auto-select and close
    if (!multiple) {
      onSelect([newMedia]);
      handleClose();
    } else {
      // If multiple, add to selection but don't refresh here (onAllUploadsComplete handles it)
      setSelected((prev) => prev.some((item) => item.id === newMedia.id) ? prev : [...prev, newMedia]);
    }
  };

  const handleAllUploadsComplete = () => {
    if (activeRef.current) {
      fetchMedia(1, false, true); // Refresh only an active picker.
      if (multiple) setTab(1);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={handleClose}
      aria-labelledby={titleId}
      // Portaled clicks still bubble through React parents (including canvas image triggers).
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
      maxWidth="md"
      fullWidth
      TransitionProps={{ onEntered: () => tabsAction.current?.updateIndicator() }}
      PaperProps={{
        sx: {
          borderRadius: '12px',
          m: { xs: 1, sm: 4 },
          width: { xs: 'calc(100% - 16px)', sm: 'calc(100% - 64px)' },
          height: { xs: 'calc(100dvh - 16px)', sm: '80dvh' },
          maxHeight: 'calc(100dvh - 16px)',
          display: 'flex',
          flexDirection: 'column',
        },
      }}
    >
      <DialogTitle id={titleId} component="div" sx={{ p: 2, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <Typography variant="h6" fontWeight={700}>
          {title}
        </Typography>
        <IconButton onClick={handleClose} aria-label="Close media picker" size="small" sx={{ width: 40, height: 40 }}>
          <CloseIcon />
        </IconButton>
      </DialogTitle>

      <Box sx={{ px: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tabs action={tabsAction} value={tab} onChange={(_, value) => {
          preserveTab();
          setTab(value);
        }}>
          <Tab
            value={0}
            icon={<CloudUploadIcon sx={{ mr: 1 }} />}
            iconPosition="start"
            label="Upload Files"
            onClick={preserveTab}
            sx={{ fontWeight: 600 }}
          />
          <Tab
            value={1}
            icon={<PhotoLibraryIcon sx={{ mr: 1 }} />}
            iconPosition="start"
            label="Media Library"
            sx={{ fontWeight: 600 }}
          />
        </Tabs>
      </Box>

      <DialogContent sx={{ p: 0, display: 'flex', flexDirection: 'column', bgcolor: 'grey.50' }}>
        {tab === 0 && open && (
          <Box onFocusCapture={preserveTab} onDragEnter={preserveTab} onChangeCapture={preserveTab}
            sx={{ p: 4, height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <Box sx={{ width: '100%', maxWidth: 500 }}>
              <MediaUploader
                onUploadSuccess={handleUploadSuccess}
                onAllUploadsComplete={handleAllUploadsComplete}
                multiple={multiple}
                autoUpload={false}
              />
            </Box>
          </Box>
        )}

        {tab === 1 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            {loadError && (
              <Alert severity="error" sx={{ m: 2, mb: 0 }}>
                {loadError}
              </Alert>
            )}
            {/* Toolbar */}
            <Box sx={{ p: 2, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider', display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
              <TextField
                sx={{ flex: 1, minWidth: 200 }}
                size="small"
                placeholder="Search media..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                InputProps={{
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" color="action" />
                    </InputAdornment>
                  ),
                }}
              />

              <FormControl size="small" sx={{ minWidth: 120 }}>
                <InputLabel id="media-sort-by-label">Sort by</InputLabel>
                <Select
                  labelId="media-sort-by-label"
                  id="media-sort-by"
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value)}
                  label="Sort by"
                >
                  <MenuItem value="date"><Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CalendarTodayIcon fontSize="small" /> Date</Box></MenuItem>
                  <MenuItem value="size"><Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><StorageIcon fontSize="small" /> Size</Box></MenuItem>
                  <MenuItem value="name"><Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><CategoryIcon fontSize="small" /> Name</Box></MenuItem>
                </Select>
              </FormControl>

              <ToggleButtonGroup
                value={sortDir}
                exclusive
                onChange={(_, v) => v && setSortDir(v)}
                size="small"
              >
                <ToggleButton value="asc" aria-label="ascending">
                  <ArrowUpwardIcon fontSize="small" />
                </ToggleButton>
                <ToggleButton value="desc" aria-label="descending">
                  <ArrowDownwardIcon fontSize="small" />
                </ToggleButton>
              </ToggleButtonGroup>
            </Box>

            {/* Media Grid */}
            <Box sx={{ flex: 1, overflowY: 'auto', p: 2 }}>
              {loading && media.length === 0 ? (
                <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
                  <CircularProgress />
                </Box>
              ) : filteredMedia.length === 0 ? (
                <Box sx={{ textAlign: 'center', py: 8 }}>
                  <PhotoLibraryIcon sx={{ fontSize: 48, color: 'text.disabled', mb: 2 }} />
                  <Typography color="text.secondary">
                    {search ? 'No matches found for your search.' : 'Your media library is empty.'}
                  </Typography>
                </Box>
              ) : (
                <>
                  <Grid container spacing={1.5}>
                    {filteredMedia.map((item) => {
                      const isSelected = selected.some((s) => s.id === item.id);
                      return (
                        <Grid item xs={4} sm={3} md={2.4} key={item.id}>
                          <Card
                            component="button"
                            type="button"
                            aria-label={`Select ${item.alt || item.originalName || item.filename || 'image'}`}
                            aria-pressed={isSelected}
                            elevation={0}
                            onClick={() => handleToggleSelect(item)}
                            sx={{
                              position: 'relative',
                              width: '100%',
                              pt: '100%',
                              cursor: 'pointer',
                              borderRadius: 2,
                              border: '3px solid',
                              borderColor: isSelected ? 'primary.main' : 'transparent',
                              transition: 'all 0.2s',
                              '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: 2 },
                              '&:hover': {
                                transform: 'scale(1.02)',
                                boxShadow: 2,
                              },
                            }}
                          >
                            <CardMedia
                              component="img"
                              image={getMediaUrl(item.url)}
                              alt={item.alt || item.originalName || item.filename || 'media preview'}
                              sx={{
                                position: 'absolute',
                                top: 0,
                                left: 0,
                                width: '100%',
                                height: '100%',
                                objectFit: 'cover',
                              }}
                            />
                            {isSelected && (
                              <Fade in={true}>
                                <Box
                                  sx={{
                                    position: 'absolute',
                                    top: 0,
                                    left: 0,
                                    right: 0,
                                    bottom: 0,
                                    bgcolor: 'rgba(25, 118, 210, 0.2)',
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                  }}
                                >
                                  <CheckCircleIcon color="primary" sx={{ fontSize: 32, bgcolor: 'white', borderRadius: '50%' }} />
                                </Box>
                              </Fade>
                            )}
                          </Card>
                        </Grid>
                      );
                    })}
                  </Grid>
                  {hasMore && (
                    <Box 
                      sx={{ display: 'flex', justifyContent: 'center', mt: 4, mb: 2, py: 2 }}
                      ref={observerRef}
                    >
                      {loadingMore ? (
                        <CircularProgress size={32} />
                      ) : (
                        <Button variant="text" onClick={handleLoadMore} sx={{ opacity: 0.5 }}>
                          Scroll for more
                        </Button>
                      )}
                    </Box>
                  )}
                </>
              )}
            </Box>
          </Box>
        )}
      </DialogContent>

      <Divider />
      <DialogActions sx={{ p: 2, justifyContent: 'space-between' }}>
        <Box>
          {selected.length > 0 && (
            <Typography variant="body2" fontWeight={600} color="primary">
              {selected.length} item{selected.length !== 1 ? 's' : ''} selected
            </Typography>
          )}
        </Box>
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button onClick={handleClose} variant="outlined" color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleConfirm}
            variant="contained"
            disabled={selected.length === 0}
            sx={{ px: 4 }}
          >
            {multiple ? `Select ${selected.length} item${selected.length === 1 ? '' : 's'}` : 'Select'}
          </Button>
        </Box>
      </DialogActions>
    </Dialog>
  );
};

export default MediaPicker;
