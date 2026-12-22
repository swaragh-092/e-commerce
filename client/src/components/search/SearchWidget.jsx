import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Box,
  TextField,
  InputAdornment,
  Paper,
  Typography,
  List,
  ListItemButton,
  ListItemAvatar,
  ListItemText,
  Avatar,
  Chip,
  CircularProgress,
  Popper,
  ClickAwayListener,
  Divider,
  useTheme,
  alpha,
  IconButton,
  Tooltip,
  Button,
  NativeSelect,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import SearchOffIcon from '@mui/icons-material/SearchOff';
import HistoryIcon from '@mui/icons-material/History';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CloseIcon from '@mui/icons-material/Close';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useLocation, useNavigate } from 'react-router-dom';
import { useDebounce } from '../../hooks/useDebounce';
import useHeroCategories from '../../hooks/useHeroCategories';
import { useCurrency, useFeature, useFeatureVisible } from '../../hooks/useSettings';
import { searchProducts } from '../../services/searchService';
import normalizeSearchQuery, { getSearchQueryLength } from '../../utils/searchQuery';
import { getImageText, getMediaUrl, getProductImageProps, PLACEHOLDER_CATEGORY, PLACEHOLDER_BRAND } from '../../utils/media';

const PRODUCT_LIMIT = 5;
const DEBOUNCE_MS = 300;
const MIN_QUERY_LENGTH = 2;
const MAX_QUERY_LENGTH = 100;
const MAX_RECENT_SEARCHES = 5;
const RECENT_SEARCHES_KEY = 'store_recent_searches';
const controlSx = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  flexShrink: 0, width: 32, height: 32, p: 0,
};

/**
 * SearchWidget - A modular, responsive search component
 * 
 * @param {string} variant - 'header' | 'inline' | 'sidebar' | 'minimal'
 * @param {string} placeholder - Custom placeholder text
 * @param {boolean} showSuggestions - Whether to show autocomplete dropdown
 * @param {function} onSearch - Callback when search is submitted (prevents default navigation if provided)
 * @param {string} initialValue - Initial query value
 * @param {object} sx - Custom MUI system styles
 */
const SearchWidget = ({
  variant = 'default',
  placeholder = 'Search products...',
  showSuggestions = true,
  showSubmit = false,
  inlineResults = false,
  autoFocus = false,
  onSearch,
  initialValue = '',
  sx = {},
  fullWidth = true,
  collapseToIcon = false,
  onExpandedChange,
  headerStyle,
  showCategoryDropdown = false,
  categoryScope = '',
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const theme = useTheme();

  const routeParams = new URLSearchParams(location.search);
  const routeSearchValue = routeParams.get('search') || routeParams.get('q') || '';
  const routeCategory = location.pathname === '/search' ? routeParams.get('category') || '' : '';
  const [selectedCategory, setSelectedCategory] = useState(routeCategory);
  const category = showCategoryDropdown ? selectedCategory : categoryScope;
  useEffect(() => { setSelectedCategory(routeCategory); }, [routeCategory]);
  const [query, setQuery] = useState(initialValue || (variant === 'header' ? routeSearchValue : ''));
  const [results, setResults] = useState(null);
  const [suggestion, setSuggestion] = useState(null);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [allowSuggestions, setAllowSuggestions] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(-1);
  const [isExpanded, setIsExpanded] = useState(variant !== 'header');
  const { categories: searchCategories } = useHeroCategories(showCategoryDropdown && (!collapseToIcon || isExpanded));
  const [recentSearches, setRecentSearches] = useState([]);

  const inputRef = useRef(null);
  const fieldRef = useRef(null);
  const containerRef = useRef(null);
  const debouncedQuery = useDebounce(query, DEBOUNCE_MS);
  const normalizedQuery = normalizeSearchQuery(query);
  const normalizedDebouncedQuery = normalizeSearchQuery(debouncedQuery);

  const [popperWidth, setPopperWidth] = useState(280);
  useEffect(() => {
    const field = fieldRef.current;
    if (!field || inlineResults) return undefined;
    const updateWidth = () => {
      setPopperWidth(Math.min(window.innerWidth - 24, Math.max(field.clientWidth, 280)));
    };
    updateWidth();
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(updateWidth) : null;
    observer?.observe(field);
    window.addEventListener('resize', updateWidth);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updateWidth);
    };
  }, [collapseToIcon, inlineResults, isExpanded]);

  useEffect(() => {
    if (collapseToIcon && isExpanded) {
      const timer = window.setTimeout(() => inputRef.current?.focus(), 0);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [collapseToIcon, isExpanded]);

  useEffect(() => {
    if (typeof onExpandedChange === 'function') {
      onExpandedChange(isExpanded);
    }
  }, [isExpanded, onExpandedChange]);

  // Load and validate recent searches; localStorage can contain stale or malformed values.
  useEffect(() => {
    try {
      const saved = localStorage.getItem(RECENT_SEARCHES_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved);
      const validSearches = Array.isArray(parsed)
        ? parsed
            .filter((item) => typeof item === 'string')
            .map(normalizeSearchQuery)
            .filter((item) => getSearchQueryLength(item) >= MIN_QUERY_LENGTH && getSearchQueryLength(item) <= MAX_QUERY_LENGTH)
            .slice(0, MAX_RECENT_SEARCHES)
        : [];
      setRecentSearches(validSearches);
    } catch (_error) {
      setRecentSearches([]);
    }
  }, []);

  const saveRecentSearch = (term) => {
    const normalized = normalizeSearchQuery(term);
    if (getSearchQueryLength(normalized) < MIN_QUERY_LENGTH || getSearchQueryLength(normalized) > MAX_QUERY_LENGTH) return;

    setRecentSearches((prev) => {
      const filtered = prev.filter((item) => (
        typeof item === 'string' && normalizeSearchQuery(item).toLowerCase() !== normalized.toLowerCase()
      ));
      const updated = [normalized, ...filtered].slice(0, MAX_RECENT_SEARCHES);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
      } catch (_error) {
        // Search remains usable when browser storage is unavailable.
      }
      return updated;
    });
  };

  const removeRecentSearch = (term) => {
    setRecentSearches((prev) => {
      const updated = prev.filter((item) => item !== term);
      try {
        localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(updated));
      } catch (_error) {
        // Ignore storage failures; this only affects persistence.
      }
      return updated;
    });
  };

  const clearAllRecent = () => {
    setRecentSearches([]);
    try {
      localStorage.removeItem(RECENT_SEARCHES_KEY);
    } catch (_error) {
      // Ignore storage failures; this only affects persistence.
    }
  };

  const allItems = buildItemList(results, !normalizedQuery ? recentSearches : []);

  // Sync initial value
  useEffect(() => {
    setQuery(initialValue || (variant === 'header' ? routeSearchValue : ''));
  }, [initialValue, routeSearchValue, variant]);

  // Fetch normalized suggestions and discard responses from obsolete queries.
  useEffect(() => {
    if (
      !showSuggestions
      || !allowSuggestions
      || getSearchQueryLength(normalizedDebouncedQuery) < MIN_QUERY_LENGTH
      || getSearchQueryLength(normalizedDebouncedQuery) > MAX_QUERY_LENGTH
    ) {
      setResults(null);
      setSuggestion(null);
      if (normalizedDebouncedQuery) setOpen(false);
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    const fetchResults = async () => {
      setLoading(true);
      try {
        const res = await searchProducts({ q: normalizedDebouncedQuery, limit: PRODUCT_LIMIT, ...(category && { category }) });
        if (!cancelled) {
          setResults(res.data);
          setSuggestion(res.data?.suggestion || null);
          setOpen(true);
          setSelectedIndex(-1);
        }
      } catch (_err) {
        if (!cancelled) {
          setResults(null);
          setSuggestion(null);
          setOpen(false);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    fetchResults();
    return () => { cancelled = true; };
  }, [normalizedDebouncedQuery, showSuggestions, allowSuggestions, category]);

  const closeDropdown = useCallback(() => {
    setOpen(false);
    setAllowSuggestions(false);
    setSelectedIndex(-1);
  }, []);

  const editQuery = (value) => {
    setQuery(value);
    setResults(null);
    setSuggestion(null);
    closeDropdown();
    setAllowSuggestions(true);
  };

  const executeSearch = (q) => {
    const searchTerm = normalizeSearchQuery(q);
    const length = getSearchQueryLength(searchTerm);
    if (length < MIN_QUERY_LENGTH || length > MAX_QUERY_LENGTH) return;

    if (onSearch) {
      onSearch(searchTerm);
    } else {
      navigate(`/search?q=${encodeURIComponent(searchTerm)}${category ? `&category=${encodeURIComponent(category)}` : ''}`);
    }
    saveRecentSearch(searchTerm);
    closeDropdown();
    if (collapseToIcon) setIsExpanded(false);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && selectedIndex >= 0 && selectedIndex < allItems.length) {
        handleItemClick(allItems[selectedIndex]);
      } else {
        executeSearch(query);
      }
      return;
    }

    if (e.key === 'Escape' && (open || collapseToIcon)) {
      e.stopPropagation();
      closeDropdown();
      if (collapseToIcon) setIsExpanded(false);
      return;
    }
    if (!open || allItems.length === 0) return;

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setSelectedIndex((prev) => (prev < allItems.length - 1 ? prev + 1 : 0));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setSelectedIndex((prev) => (prev > 0 ? prev - 1 : allItems.length - 1));
        break;
    }
  };

  const handleItemClick = (item) => {
    if (item.type === 'recent') {
      setQuery(item.label);
      executeSearch(item.label);
    } else {
      navigate(item.to);
      if (item.type === 'product') saveRecentSearch(item.label);
      closeDropdown();
      if (collapseToIcon) setIsExpanded(false);
    }
  };

  const handleClear = () => {
    editQuery('');
    if (onSearch) onSearch('');
    inputRef.current?.focus();
  };

  // Styles based on variant
  const getStyles = () => {
    const isDarkMode = theme.palette.mode === 'dark';

    if (variant === 'header') {
      if (isDarkMode) {
        return {
          bgcolor: alpha(theme.palette.common.white, 0.15),
          color: '#ffffff',
          borderRadius: 2,
          transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
          '&:hover': { bgcolor: alpha(theme.palette.common.white, 0.22) },
          '&.Mui-focused': { bgcolor: alpha(theme.palette.common.white, 0.28) },
          '& fieldset': { borderColor: 'transparent' },
          '&:hover fieldset': { borderColor: 'transparent' },
          '&.Mui-focused fieldset': { borderColor: alpha('#fff', 0.3) },
          '& .MuiInputBase-input': { color: '#ffffff' },
          '& .MuiInputBase-input::placeholder': { color: alpha('#fff', 0.7), opacity: 1 },
        };
      }

      // Light mode: make the search box clearly visible with black text and clear placeholder
      const isGlass = headerStyle === 'glass' || !headerStyle;
      return {
        bgcolor: isGlass ? 'rgba(0, 0, 0, 0.04)' : '#ffffff',
        color: '#000000',
        borderRadius: 2,
        border: '1px solid',
        borderColor: isGlass ? 'rgba(0, 0, 0, 0.15)' : 'rgba(0, 0, 0, 0.12)',
        transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
        '&:hover': {
          bgcolor: isGlass ? 'rgba(0, 0, 0, 0.07)' : '#ffffff',
          borderColor: isGlass ? 'rgba(0, 0, 0, 0.3)' : 'rgba(0, 0, 0, 0.25)',
        },
        '&.Mui-focused': {
          bgcolor: '#ffffff',
          borderColor: theme.palette.primary.main,
          boxShadow: `0 0 0 2px ${alpha(theme.palette.primary.main, 0.18)}`,
        },
        '& fieldset': { borderColor: 'transparent' },
        '&:hover fieldset': { borderColor: 'transparent' },
        '&.Mui-focused fieldset': { borderColor: 'transparent' },
        '& .MuiInputBase-input': { color: '#000000' },
        '& .MuiInputBase-input::placeholder': { color: 'rgba(0, 0, 0, 0.6)', opacity: 1 },
      };
    }
    
    if (variant === 'inline') {
      return {
        bgcolor: 'background.paper',
        color: isDarkMode ? '#ffffff' : '#000000',
        borderRadius: 1.5,
        '& fieldset': { borderColor: alpha(theme.palette.divider, 0.8) },
        '&:hover fieldset': { borderColor: theme.palette.primary.main },
        '& .MuiInputBase-input': { color: isDarkMode ? '#ffffff' : '#000000' },
        '& .MuiInputBase-input::placeholder': { color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : 'rgba(0, 0, 0, 0.6)', opacity: 1 },
      };
    }

    // Default premium pill look
    return {
      bgcolor: 'background.paper',
      color: isDarkMode ? '#ffffff' : '#000000',
      borderRadius: 50,
      boxShadow: '0 4px 20px rgba(0,0,0,0.05)',
      '& fieldset': { borderColor: 'transparent' },
      '&:hover fieldset': { borderColor: 'transparent' },
      '&.Mui-focused fieldset': { borderColor: theme.palette.primary.main },
      transition: 'all 0.2s',
      '&:hover': { boxShadow: '0 6px 24px rgba(0,0,0,0.08)' },
      '& .MuiInputBase-input': { color: isDarkMode ? '#ffffff' : '#000000' },
      '& .MuiInputBase-input::placeholder': { color: isDarkMode ? 'rgba(255, 255, 255, 0.6)' : 'rgba(0, 0, 0, 0.6)', opacity: 1 },
    };
  };

  const isDarkMode = theme.palette.mode === 'dark';
  const hasRecentSearches = !query && recentSearches.length > 0;
  const hasAnyResults =
    (results?.products?.data?.length || 0) > 0 ||
    (results?.brands?.length || 0) > 0 ||
    (results?.categories?.length || 0) > 0;
  const queryLength = getSearchQueryLength(normalizedQuery);
  const submittedQueryValid = queryLength >= MIN_QUERY_LENGTH && queryLength <= MAX_QUERY_LENGTH;
  const resultMatchesQuery = normalizedQuery === normalizedDebouncedQuery;
  const showResults = showSuggestions && allowSuggestions && open && resultMatchesQuery && !loading;
  const emptyResults = showResults && submittedQueryValid && !hasAnyResults && results;
  const showCollapsedIcon = variant === 'header' && collapseToIcon && !isExpanded;
  const showFloatingMobileSearch = variant === 'header' && collapseToIcon && isExpanded;
  const mergedContainerSx = {
    position: 'relative',
    ...sx,
    width: showCollapsedIcon
      ? 'auto'
      : (sx?.width ?? (fullWidth ? '100%' : 'auto')),
    maxWidth: showCollapsedIcon ? 'none' : sx?.maxWidth,
    ...(showFloatingMobileSearch
      ? {
          position: 'absolute',
          right: 8,
          top: '50%',
          transform: 'translateY(-50%)',
          zIndex: 10,
          width: sx?.width ?? { xs: 'min(200px, calc(100vw - 120px))', sm: 180 },
          maxWidth: 'calc(100vw - 120px)',
        }
      : {}),
  };
  const showResultCount = !showSubmit && query && variant !== 'header' && results?.products?.totalItems !== undefined;
  const resultsContent = (hasAnyResults || (!normalizedQuery && hasRecentSearches)) ? (
    <ResultsList query={query} results={results} recentSearches={recentSearches} selectedIndex={selectedIndex}
      setSelectedIndex={setSelectedIndex} handleItemClick={handleItemClick} removeRecentSearch={removeRecentSearch}
      clearAllRecent={clearAllRecent} handleSeeAll={() => executeSearch(query)} />
  ) : emptyResults ? (
    <Box sx={{ p: 3, textAlign: 'center' }} role="status">
      <SearchOffIcon sx={{ fontSize: 36, color: 'text.disabled', mb: 1 }} />
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        No matching results for <strong>{normalizedDebouncedQuery}</strong>.
      </Typography>
      {suggestion && <Chip label={`Did you mean “${suggestion}”?`} clickable color="primary" variant="outlined"
        onClick={() => { editQuery(suggestion); inputRef.current?.focus(); }} />}
    </Box>
  ) : null;
  const resultsPanel = showResults && resultsContent && (
    <Paper elevation={0} sx={{
      mt: 1, borderRadius: 2, maxHeight: inlineResults ? 'min(48vh, 400px)' : 420, overflowY: 'auto',
      bgcolor: 'background.paper', border: '1px solid', borderColor: 'divider',
      ...(!inlineResults && { boxShadow: '0 14px 40px rgba(15, 23, 42, 0.18)' }),
    }}>
      {resultsContent}
    </Paper>
  );

  return (
    <ClickAwayListener onClickAway={() => {
      closeDropdown();
      if (collapseToIcon) setIsExpanded(false);
    }}>
      <Box ref={containerRef} sx={mergedContainerSx}>
        {showCollapsedIcon ? (
          <IconButton
            color="inherit"
            aria-label="Open search"
            onClick={() => setIsExpanded(true)}
            sx={{
              ...controlSx,
              width: { xs: 36, sm: 40 },
              height: { xs: 36, sm: 40 },
              color: isDarkMode ? 'inherit' : '#000000',
              bgcolor: isDarkMode ? alpha(theme.palette.common.white, 0.15) : 'rgba(0, 0, 0, 0.05)',
              border: isDarkMode ? 'none' : '1px solid rgba(0, 0, 0, 0.12)',
              borderRadius: 2,
              '&:hover': { bgcolor: isDarkMode ? alpha(theme.palette.common.white, 0.22) : 'rgba(0, 0, 0, 0.09)' },
            }}
          >
            <SearchIcon />
          </IconButton>
        ) : (<>
          <TextField
            ref={fieldRef}
            inputRef={inputRef}
            autoFocus={autoFocus}
            size="small"
            fullWidth
            placeholder={placeholder}
            inputProps={{ 'aria-label': placeholder.replace(/[.…]+$/, ''), maxLength: MAX_QUERY_LENGTH }}
            value={query || ''}
            onChange={(e) => {
              const next = e.target.value;
              if (normalizeSearchQuery(next) === normalizedQuery) setQuery(next);
              else editQuery(next);
            }}
            onKeyDown={handleKeyDown}
            onFocus={() => {
              setIsExpanded(true);
              setAllowSuggestions(true);
              if (getSearchQueryLength(normalizedQuery) < MIN_QUERY_LENGTH && recentSearches.length > 0) {
                setOpen(true);
              } else if (results && getSearchQueryLength(normalizedDebouncedQuery) >= MIN_QUERY_LENGTH) {
                setOpen(true);
              }
            }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start" sx={{ ...controlSx, maxHeight: 'none', mr: 0.25 }}>
                  {loading ? (
                    <CircularProgress size={18} color="inherit" />
                  ) : showSubmit ? <SearchIcon fontSize="small" color="action" /> : (
                    <IconButton
                      size="small"
                      aria-label="Search"
                      onClick={() => executeSearch(query)}
                      sx={{ ...controlSx, color: isDarkMode ? 'inherit' : '#000000' }}
                    >
                      <SearchIcon
                        fontSize="small"
                        sx={{ color: isDarkMode ? 'inherit' : '#000000', opacity: 0.85 }}
                      />
                    </IconButton>
                  )}
                </InputAdornment>
              ),
              endAdornment: (query || showSubmit) && (
                <InputAdornment position="end" sx={{ gap: 0.5, maxHeight: 'none', ml: 0.25 }}>
                  {query && (
                    <IconButton size="small" aria-label="Clear search" onClick={handleClear}
                      sx={{ ...controlSx, color: isDarkMode ? 'inherit' : '#000000' }}>
                      <CloseIcon sx={{ fontSize: 16, opacity: isDarkMode ? 0.7 : 0.85 }} />
                    </IconButton>
                  )}
                  {showSubmit ? <Button variant="contained" size="small" disabled={!submittedQueryValid}
                    onClick={() => executeSearch(query)} sx={{ minHeight: 32, minWidth: 0, px: 1, whiteSpace: 'nowrap', flexShrink: 0 }}>Search</Button>
                  : showResultCount && (
                    <Chip
                      label={results.products.totalItems}
                      size="small"
                      color="primary"
                      sx={{ height: 20, fontSize: '0.65rem', fontWeight: 700 }}
                    />
                  )}
                </InputAdornment>
              ),
            }}
            sx={{
              minWidth: 0,
              '& .MuiOutlinedInput-root': { ...getStyles(), minHeight: variant === 'header' ? 36 : 44, px: 0.75 },
              '& .MuiInputBase-input': {
                minWidth: 0,
                py: 0.75,
                fontSize: '0.9rem',
                color: isDarkMode ? '#ffffff' : '#000000',
                caretColor: isDarkMode ? '#ffffff' : '#000000',
                '&::placeholder': {
                  color: isDarkMode ? 'rgba(255, 255, 255, 0.7)' : 'rgba(0, 0, 0, 0.6)',
                  opacity: 1,
                },
              }
            }}
          />
          {showCategoryDropdown && <NativeSelect fullWidth size="small"
            inputProps={{ 'aria-label': 'Search category' }} value={category}
            onChange={(event) => { setSelectedCategory(event.target.value); setResults(null); setSuggestion(null); closeDropdown(); }}
            sx={{ mt: 0.5, fontSize: '0.78rem', bgcolor: 'background.paper', color: 'text.primary', borderRadius: 1, px: 0.75 }}>
            <option value="">All categories</option>
            {category && !searchCategories.some((item) => item.slug === category) && <option value={category}>{category}</option>}
            {searchCategories.map(({ slug, label }) => <option key={slug} value={slug}>{label}</option>)}
          </NativeSelect>}
        </>)}

        {inlineResults ? resultsPanel : resultsPanel && (
          <Popper
            open
            anchorEl={showCategoryDropdown ? containerRef.current : fieldRef.current}
            placement="bottom-start"
            disablePortal
            style={{
              zIndex: 1400,
              width: popperWidth,
            }}
            modifiers={[{ name: 'offset', options: { offset: [0, 4] } }]}
          >
            {resultsPanel}
          </Popper>
        )}
      </Box>
    </ClickAwayListener>
  );
};

const ResultsList = ({ 
  query, 
  results, 
  recentSearches, 
  selectedIndex, 
  setSelectedIndex, 
  handleItemClick, 
  removeRecentSearch, 
  clearAllRecent, 
  handleSeeAll 
}) => {
  const theme = useTheme();
  const pricingVisible = useFeatureVisible('pricing');
  const showPrice = useFeature('showPrice');
  const { formatPrice } = useCurrency();
  let itemCounter = 0;

  // If no query and has recent searches, show them
  if (!query && recentSearches.length > 0) {
    return (
      <Box sx={{ py: 0.75 }}>
        <SectionHeader 
          title="Recent Searches" 
          onAction={clearAllRecent}
          actionLabel="Clear All"
        />
        <List dense disablePadding>
          {recentSearches.map((term) => {
            const currentIdx = itemCounter++;
            return (
              <ListItemButton
                key={term}
                selected={selectedIndex === currentIdx}
                onClick={() => handleItemClick({ type: 'recent', label: term })}
                onMouseEnter={() => setSelectedIndex(currentIdx)}
                sx={{
                  mx: 0.75,
                  my: 0.25,
                  py: 1,
                  px: 1.25,
                  borderRadius: 1.5,
                  '&.Mui-selected, &:hover': { bgcolor: alpha(theme.palette.primary.main, 0.08) },
                }}
              >
                <ListItemAvatar sx={{ minWidth: 44 }}>
                  <Avatar sx={{ width: 34, height: 34, bgcolor: alpha(theme.palette.primary.main, 0.08) }}>
                    <HistoryIcon sx={{ fontSize: 18, color: 'primary.main' }} />
                  </Avatar>
                </ListItemAvatar>
                <ListItemText
                  primary={term}
                  primaryTypographyProps={{ variant: 'body2', fontWeight: 500 }}
                />
                <IconButton 
                  size="small" 
                  onClick={(e) => { e.stopPropagation(); removeRecentSearch(term); }}
                  sx={{ opacity: 0.5, '&:hover': { opacity: 1, color: 'error.main' } }}
                >
                  <DeleteOutlineIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </ListItemButton>
            );
          })}
        </List>
      </Box>
    );
  }

  return (
    <>
      {/* Products Section */}
      {results?.products?.data?.length > 0 && (
        <Box sx={{ py: 0.75 }}>
          <SectionHeader title="Products" count={results.products.totalItems} />
          <List dense disablePadding>
            {results.products.data.map((product) => {
              const currentIdx = itemCounter++;
              const { src, ...imageText } = getProductImageProps(product);
              return (
                <ListItemButton
                  key={product.id}
                  selected={selectedIndex === currentIdx}
                  onClick={() => handleItemClick({ type: 'product', to: `/products/${product.slug}`, label: product.name })}
                  onMouseEnter={() => setSelectedIndex(currentIdx)}
                  sx={{
                    mx: 0.75,
                    my: 0.25,
                    py: 1.1,
                    px: 1.25,
                    borderRadius: 1.5,
                    transition: 'background-color 0.15s, transform 0.15s',
                    '&.Mui-selected, &:hover': {
                      bgcolor: alpha(theme.palette.primary.main, 0.08),
                    },
                  }}
                >
                  <ListItemAvatar sx={{ minWidth: 58 }}>
                    <Avatar
                      variant="rounded"
                      src={src}
                      imgProps={imageText}
                      sx={{ width: 46, height: 46, bgcolor: alpha(theme.palette.primary.main, 0.05), borderRadius: 1.25 }}
                    >
                      <SearchIcon fontSize="small" color="disabled" />
                    </Avatar>
                  </ListItemAvatar>
                  <ListItemText
                    primary={product.name}
                    secondary={pricingVisible && showPrice && (product.effectivePrice ?? product.price) != null
                      ? formatPrice(product.effectivePrice ?? product.price)
                      : null}
                    primaryTypographyProps={{ variant: 'body2', fontWeight: 800, noWrap: true, color: 'text.primary' }}
                    secondaryTypographyProps={{ variant: 'caption', fontWeight: 800, color: 'primary.main' }}
                  />
                  <ArrowForwardIcon sx={{ fontSize: 17, color: 'text.disabled', ml: 1 }} />
                </ListItemButton>
              );
            })}
          </List>
        </Box>
      )}

      {/* Brands Section */}
      {results?.brands?.length > 0 && (
        <Box sx={{ mb: 1 }}>
          {itemCounter > 0 && <Divider sx={{ my: 1 }} />}
          <SectionHeader title="Brands" />
          <List dense disablePadding>
            {results.brands.map((brand) => {
              const currentIdx = itemCounter++;
              return (
                <ListItemButton
                  key={brand.id}
                  selected={selectedIndex === currentIdx}
                  onClick={() => handleItemClick({ type: 'brand', to: `/products?brand=${brand.slug}`, label: brand.name })}
                  onMouseEnter={() => setSelectedIndex(currentIdx)}
                sx={{
                  mx: 0.75,
                  my: 0.25,
                  py: 1,
                  px: 1.25,
                  borderRadius: 1.5,
                  '&.Mui-selected, &:hover': { bgcolor: alpha(theme.palette.primary.main, 0.08) },
                }}
              >
                  <ListItemAvatar sx={{ minWidth: 52 }}>
                    <Avatar
                      variant="rounded"
                      src={getMediaUrl(brand.image) || PLACEHOLDER_BRAND}
                      imgProps={getImageText(brand.imageMedia, brand.name)}
                      sx={{ width: 40, height: 40, bgcolor: 'background.default', borderRadius: 1.5 }}
                    >
                      {brand.name.charAt(0)}
                    </Avatar>
                  </ListItemAvatar>
                  <ListItemText
                    primary={brand.name}
                    primaryTypographyProps={{ variant: 'body2', fontWeight: 600 }}
                  />
                </ListItemButton>
              );
            })}
          </List>
        </Box>
      )}

      {/* Categories Section */}
      {results?.categories?.length > 0 && (
        <Box sx={{ mb: 1 }}>
          {itemCounter > 0 && <Divider sx={{ my: 1 }} />}
          <SectionHeader title="Categories" />
          <List dense disablePadding>
            {results.categories.map((cat) => {
              const currentIdx = itemCounter++;
              return (
                <ListItemButton
                  key={cat.id}
                  selected={selectedIndex === currentIdx}
                  onClick={() => handleItemClick({ type: 'category', to: `/category/${cat.slug}`, label: cat.name })}
                  onMouseEnter={() => setSelectedIndex(currentIdx)}
                sx={{
                  mx: 0.75,
                  my: 0.25,
                  py: 1,
                  px: 1.25,
                  borderRadius: 1.5,
                  '&.Mui-selected, &:hover': { bgcolor: alpha(theme.palette.primary.main, 0.08) },
                }}
              >
                  <ListItemAvatar sx={{ minWidth: 52 }}>
                    <Avatar
                      variant="rounded"
                      src={getMediaUrl(cat.image) || PLACEHOLDER_CATEGORY}
                      imgProps={getImageText(cat.imageMedia, cat.name)}
                      sx={{ width: 40, height: 40, bgcolor: 'background.default', borderRadius: 1.5 }}
                    >
                      {cat.name.charAt(0)}
                    </Avatar>
                  </ListItemAvatar>
                  <ListItemText
                    primary={cat.name}
                    primaryTypographyProps={{ variant: 'body2', fontWeight: 600 }}
                  />
                </ListItemButton>
              );
            })}
          </List>
        </Box>
      )}

      {/* Footer */}
      {results?.products?.totalItems > PRODUCT_LIMIT && (
        <>
          <Divider />
          <ListItemButton 
            onClick={handleSeeAll} 
            sx={{ py: 1.5, justifyContent: 'center', bgcolor: alpha(theme.palette.primary.main, 0.02) }}
          >
            <Typography variant="button" color="primary" sx={{ fontWeight: 700, fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: 1 }}>
              View all {results.products.totalItems} results
              <ArrowForwardIcon sx={{ fontSize: 16 }} />
            </Typography>
          </ListItemButton>
        </>
      )}
    </>
  );
};

const SectionHeader = ({ title, count, onAction, actionLabel }) => (
  <Box sx={{ px: 2, pt: 1.25, pb: 0.75, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
    <Typography variant="caption" sx={{ fontWeight: 900, color: 'text.secondary', textTransform: 'uppercase', letterSpacing: 0.8, fontSize: '0.68rem' }}>
      {title} {count !== undefined && `(${count})`}
    </Typography>
    {onAction && (
      <Button 
        size="small" 
        onClick={onAction} 
        sx={{ 
          minWidth: 0, 
          fontSize: '0.65rem', 
          fontWeight: 700, 
          textTransform: 'none',
          p: '2px 8px',
          color: 'text.secondary',
          '&:hover': { color: 'primary.main', bgcolor: 'transparent' }
        }}
      >
        {actionLabel}
      </Button>
    )}
  </Box>
);

const buildItemList = (results, recentSearches = []) => {
  const items = [];
  if (recentSearches.length > 0) {
    recentSearches.forEach(term => items.push({ type: 'recent', label: term }));
    return items;
  }
  if (!results) return [];
  (results.products?.data || []).forEach((p) => items.push({ to: `/products/${p.slug}`, type: 'product', label: p.name }));
  (results.brands || []).forEach((b) => items.push({ to: `/products?brand=${b.slug}`, type: 'brand', label: b.name }));
  (results.categories || []).forEach((c) => items.push({ to: `/category/${c.slug}`, type: 'category', label: c.name }));
  return items;
};

export default SearchWidget;
