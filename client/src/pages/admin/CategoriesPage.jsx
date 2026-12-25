import { Link as RouterLink } from 'react-router-dom';
import { getProducts } from '../../services/productService';
import React, { useState, useEffect, useMemo } from 'react';
import {
  Box, Typography, Button, Paper, CircularProgress, IconButton,
  Dialog, DialogTitle, DialogContent, DialogActions, TextField,
  Chip, Tooltip, Divider, Stack, MenuItem, CardMedia, Grid,
  List, ListItemButton, ListItemText, ListItemIcon, Collapse,
  Breadcrumbs, Link, ToggleButtonGroup, ToggleButton,
  Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TablePagination,
  Popover, InputAdornment
} from '@mui/material';
import {
  Add as AddIcon, Edit as EditIcon, Delete as DeleteIcon,
  FolderOpen as FolderOpenIcon, Folder as FolderIcon,
  Close as CloseIcon, ChevronRight as ChevronRightIcon,
  ExpandMore as ExpandMoreIcon, ViewList as ViewListIcon,
  AccountTree as AccountTreeIcon, NavigateNext as NavigateNextIcon,
  SubdirectoryArrowRight as SubdirectoryArrowRightIcon,
  ArrowUpward as ArrowUpwardIcon,
  ArrowDownward as ArrowDownwardIcon,
  Search as SearchIcon,
  DragIndicator as DragIndicatorIcon,
  AddCircleOutline as AddCircleOutlineIcon,
  Settings as SettingsIcon,
} from '@mui/icons-material';

import {
  getCategoryTree, createCategory, updateCategory, deleteCategory, reorderCategory, moveCategory,
} from '../../services/categoryService';
import { useNotification } from '../../context/NotificationContext';
import { useAuth } from '../../hooks/useAuth';
import { PERMISSIONS } from '../../utils/permissions';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { validateSchemaOverride } from '../../utils/seo/schemaOverride';
import SchemaOverrideField from '../../components/admin/SchemaOverrideField';
import MediaPicker from '../../components/common/MediaPicker';
import { getMediaUrl, onImageError, PLACEHOLDER_CATEGORY } from '../../utils/media';
import { useSettings, useFeature } from '../../hooks/useSettings';
import CategoryAttributesDialog from '../../components/admin/CategoryAttributesDialog';
import CategoryIcon from '../../components/common/CategoryIcon';
import CategoryIconPicker from '../../components/admin/CategoryIconPicker';

// --- Helpers ---
const flattenTree = (nodes, result = [], level = 0, path = []) => {
  nodes.forEach((n) => {
    const currentPath = [...path, { id: n.id, name: n.name }];
    result.push({ ...n, level, path: currentPath });
    if (n.children?.length) flattenTree(n.children, result, level + 1, currentPath);
  });
  return result;
};

const getBreadcrumbPath = (nodes, targetId, path = []) => {
    for (const node of nodes) {
        if (node.id === targetId) return [...path, { id: node.id, name: node.name }];
        if (node.children) {
            const found = getBreadcrumbPath(node.children, targetId, [...path, { id: node.id, name: node.name }]);
            if (found) return found;
        }
    }
    return null;
};

// Check if node or any of its descendants match the search query
const nodeMatchesSearch = (node, query) => {
  const lowerName = node.name.toLowerCase();
  const lowerDesc = (node.description || '').toLowerCase();
  if (lowerName.includes(query) || lowerDesc.includes(query)) return true;
  if (node.children) {
    for (const child of node.children) {
      if (nodeMatchesSearch(child, query)) return true;
    }
  }
  return false;
};

// --- CategoryTreeItem Component (Left Panel Node) ---
const CategoryTreeItem = ({ node, level, expandedIds, toggleNode, selectedId, onSelect, onReorder, onContextMenu, canManageCategories, searchQuery, reorderingId, draggedCategory, setDraggedCategory, onDropCategory }) => {
    const isExpanded = expandedIds.includes(node.id);
    const isSelected = selectedId === node.id;
    const hasChildren = node.children && node.children.length > 0;
    const hasMatches = searchQuery ? nodeMatchesSearch(node, searchQuery) : true;
    const [hovered, setHovered] = useState(false);
    const canDrag = canManageCategories && !searchQuery && !reorderingId;
    const canDrop = canDrag && draggedCategory && draggedCategory.id !== node.id
        && (draggedCategory.parentId ?? null) === (node.parentId ?? null);
    const [dropEdge, setDropEdge] = useState(null);


    // If searching, show only nodes that match or have matching descendants
    if (searchQuery && !hasMatches) return null;

    // While searching, force expand everything so results are visible
    const displayExpanded = searchQuery ? true : isExpanded;

    const handleRowClick = () => {
        onSelect(node.id);
        if (!displayExpanded && hasChildren) {
            toggleNode(node.id);
        }
    };

    return (
        <React.Fragment>
            <ListItemButton
                onClick={handleRowClick}
                onDragOver={(event) => {
                    if (!canDrop) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                    const bounds = event.currentTarget.getBoundingClientRect();
                    setDropEdge(event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after');
                }}
                onDragLeave={(event) => {
                    if (!event.currentTarget.contains(event.relatedTarget)) setDropEdge(null);
                }}
                onDrop={(event) => {
                    setDropEdge(null);
                    if (!canDrop) return;
                    event.preventDefault();
                    const bounds = event.currentTarget.getBoundingClientRect();
                    onDropCategory(draggedCategory, node, event.clientY >= bounds.top + bounds.height / 2);
                    setDraggedCategory(null);
                }}
                onContextMenu={(e) => onContextMenu && onContextMenu(e, node)}
                onMouseEnter={() => setHovered(true)}
                onMouseLeave={() => setHovered(false)}
                sx={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    boxShadow: canDrop && dropEdge ? (theme) => `inset 0 ${dropEdge === 'before' ? 2 : -2}px 0 ${theme.palette.primary.main}` : undefined,
                    pl: 2 + level * 2,
                    py: 1,
                    pr: 2,
                    bgcolor: isSelected ? 'action.selected' : 'transparent',
                    borderLeft: isSelected ? '3px solid' : '3px solid transparent',
                    borderColor: 'primary.main',
                    '&:hover': {
                        bgcolor: isSelected ? 'action.selected' : 'action.hover'
                    }
                }}
            >
                <ListItemIcon sx={{ minWidth: 28 }}>
                    {hasChildren ? (
                        <IconButton size="small" onClick={(e) => { e.stopPropagation(); toggleNode(node.id); }}
                            sx={{ p: 0.2, mr: 0.5 }}>
                            {isExpanded ? <ExpandMoreIcon fontSize="small" /> : <ChevronRightIcon fontSize="small" />}
                        </IconButton>
                    ) : (
                        <Box sx={{ width: 24, height: 24, mr: 0.5 }} />
                    )}
                </ListItemIcon>
                <ListItemIcon sx={{ minWidth: 32 }}>
                    {node.icon ? <CategoryIcon value={node.icon} size={20} color={isSelected ? 'primary.main' : 'text.secondary'} /> : (isSelected || isExpanded ? <FolderOpenIcon color={isSelected ? "primary" : "action"} fontSize="small" /> : <FolderIcon color="action" fontSize="small" />)}
                </ListItemIcon>
                    <ListItemText
                    sx={{ minWidth: 0, flex: '1 1 auto' }}
                    primary={node.name} 
                    primaryTypographyProps={{ 
                        variant: 'body2', 
                        fontWeight: isSelected ? 600 : 400,
                        color: isSelected ? 'text.primary' : 'text.secondary',
                        sx: { overflowWrap: 'anywhere' }
                    }} 
                />
                {hasChildren && (
                    <Chip label={node.children.length} size="small" sx={{ height: 16, fontSize: '0.65rem', mr: 1 }} />
                )}
                {canDrag && (
                    <Tooltip title="Drag to reorder within this level">
                        <Box component="span" draggable
                            onClick={(event) => event.stopPropagation()}
                            onDragStart={(event) => {
                                event.dataTransfer.effectAllowed = 'move';
                                event.dataTransfer.setData('text/plain', node.name);
                                setDraggedCategory(node);
                            }}
                            onDragEnd={() => setDraggedCategory(null)}
                            sx={{ display: 'inline-flex', cursor: 'grab', color: 'text.secondary' }}
                        >
                            <DragIndicatorIcon fontSize="small" />
                        </Box>
                    </Tooltip>
                )}
                {/* Up/Down reorder controls */}
                {canManageCategories && !searchQuery && (
                    <Box sx={{ display: 'flex', flexBasis: '100%', justifyContent: 'flex-end', ml: 0.5, mt: -0.5, height: hovered ? 'auto' : 0, overflow: hovered ? 'visible' : 'hidden', opacity: hovered ? 1 : 0, '&:focus-within': { opacity: 1, height: 'auto', overflow: 'visible' }, '@media (hover: none)': { opacity: 1, height: 'auto', overflow: 'visible' } }}>
                        <Tooltip title="Move Up">
                            <IconButton
                                size="small"
                                onClick={(e) => { e.stopPropagation(); onReorder(node.id, 'up'); }}
                                sx={{ p: 0.3 }}
                                disabled={Boolean(reorderingId)}
                            >
                                {reorderingId === node.id ? <CircularProgress size={16} /> : <ArrowUpwardIcon sx={{ fontSize: 16 }} />}
                            </IconButton>
                        </Tooltip>
                        <Tooltip title="Move Down">
                            <IconButton
                                size="small"
                                onClick={(e) => { e.stopPropagation(); onReorder(node.id, 'down'); }}
                                sx={{ p: 0.3 }}
                                disabled={Boolean(reorderingId)}
                            >
                                {reorderingId === node.id ? <CircularProgress size={16} /> : <ArrowDownwardIcon sx={{ fontSize: 16 }} />}
                            </IconButton>
                        </Tooltip>
                    </Box>
                )}
            </ListItemButton>
            <Collapse in={displayExpanded} timeout="auto" unmountOnExit>
                <List component="div" disablePadding>
                    {node.children?.map(child => (
                        <CategoryTreeItem 
                            key={child.id} 
                            node={child} 
                            level={level + 1}
                            expandedIds={expandedIds} 
                            toggleNode={toggleNode}
                            selectedId={selectedId} 
                            onSelect={onSelect}
                            onReorder={onReorder}
                            onContextMenu={onContextMenu}
                            canManageCategories={canManageCategories}
                            searchQuery={searchQuery}
                            reorderingId={reorderingId}
                            draggedCategory={draggedCategory}
                            setDraggedCategory={setDraggedCategory}
                            onDropCategory={onDropCategory}
                        />
                    ))}
                </List>
            </Collapse>
        </React.Fragment>
    );
};

// --- CategoryDetailsPanel Component (Right Panel) ---
const CategoryProductsLink = ({ categoryId, showCount = false }) => {
    const { hasPermission } = useAuth();
    const canReadProducts = hasPermission(PERMISSIONS.PRODUCTS_READ);
    const [result, setResult] = useState(null);

    useEffect(() => {
        if (!showCount || !canReadProducts) return;
        let active = true;
        getProducts({ categoryId, page: 1, limit: 1 })
            .then(response => {
                if (active) setResult({ categoryId, count: response?.meta?.total });
            })
            .catch(() => {
                if (active) setResult(null);
            });
        return () => { active = false; };
    }, [categoryId, canReadProducts, showCount]);

    if (!canReadProducts) return null;
    const count = result?.categoryId === categoryId ? result.count : undefined;
    return (
        <Button component={RouterLink} to={`/admin/products?category=${encodeURIComponent(categoryId)}`}
            size="small" variant="outlined">
            {count == null ? 'View products' : `View products (${count})`}
        </Button>
    );
};

const CategoryDetailsPanel = ({ categoryId, categories, onEdit, onDelete, onAddChild, onNavigateNode, onManageAttributes, canManageCategories, canManageAttributes, canManageTrustCards }) => {
    const selectedPath = useMemo(() => getBreadcrumbPath(categories, categoryId) || [], [categories, categoryId]);
    const selectedCatNode = useMemo(() => {
        let found = null;
        const findNode = (nodes, id) => {
            for(const n of nodes) {
                if(n.id === id) { found = n; return; }
                else if(n.children) findNode(n.children, id);
            }
        };
        findNode(categories, categoryId);
        return found;
    }, [categories, categoryId]);

    if (!selectedCatNode) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', height: '100%', py: 12, color: 'text.secondary' }}>
                <AccountTreeIcon sx={{ fontSize: 64, mb: 2, opacity: 0.2 }} />
                <Typography variant="h6">Select a Category</Typography>
                <Typography variant="body2">Click on a category in the tree to view its details.</Typography>
            </Box>
        );
    }

    return (
        <Box sx={{ p: { xs: 2, md: 3 } }}>
            <Breadcrumbs separator={<NavigateNextIcon fontSize="small" />} sx={{ mb: 3 }}>
                {selectedPath.map((crumb, idx) => (
                    idx === selectedPath.length - 1 ? (
                        <Typography key={crumb.id} color="text.primary" fontWeight={600}>
                            {crumb.name}
                        </Typography>
                    ) : (
                        <Link 
                            key={crumb.id} 
                            component="button" 
                            variant="body1" 
                            underline="hover" 
                            color="inherit" 
                            onClick={() => onNavigateNode(crumb.id)}>
                            {crumb.name}
                        </Link>
                    )
                ))}
            </Breadcrumbs>

            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', mb: 2, gap: 2 }}>
                <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap', '& > :last-child': { flex: '1 1 240px' } }}>
                    <Box sx={{ width: 80, height: 80, borderRadius: 2, overflow: 'hidden', flexShrink: 0, border: '1px solid', borderColor: 'divider' }}>
                        <img
                            src={selectedCatNode.image ? getMediaUrl(selectedCatNode.image) : PLACEHOLDER_CATEGORY}
                            onError={onImageError(PLACEHOLDER_CATEGORY)}
                            alt={selectedCatNode.name}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                    </Box>
                    {selectedCatNode.icon && (
                        <Box sx={{ width: 40, height: 40, borderRadius: 1.5, display: 'grid', placeItems: 'center', flexShrink: 0, border: '1px solid', borderColor: 'divider', ml: -1.5, mt: 4, zIndex: 1, bgcolor: 'background.paper' }}>
                            <CategoryIcon value={selectedCatNode.icon} size={26} color="primary.main" />
                        </Box>
                    )}
                    <Box sx={{ minWidth: 0 }}>
                        <Typography variant="h4" fontWeight={700} gutterBottom sx={{ overflowWrap: 'anywhere' }}>{selectedCatNode.name}</Typography>
                        {selectedCatNode.description && (
                            <Typography variant="body1" color="text.secondary" tabIndex={0} sx={{ maxHeight: 120, overflowY: 'auto', overflowWrap: 'anywhere' }}>
                                {selectedCatNode.description}
                            </Typography>
                        )}
                    </Box>
                </Box>
                <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', '& .MuiButton-root': { whiteSpace: 'nowrap' } }}>
                    <Button variant="outlined" startIcon={<SettingsIcon />} onClick={() => onManageAttributes(selectedCatNode)} disabled={!canManageAttributes}>Attributes</Button>
                    <CategoryProductsLink key={selectedCatNode.id} categoryId={selectedCatNode.id} showCount />
                    <Button variant="outlined" startIcon={<EditIcon />} onClick={() => onEdit(selectedCatNode)} disabled={!canManageCategories}>Edit</Button>
                    {canManageTrustCards && <Button component={RouterLink} to={`/admin/trust-cards?category=${selectedCatNode.id}`}>Trust cards</Button>}
                    <Button variant="outlined" color="error" startIcon={<DeleteIcon />} onClick={() => onDelete(selectedCatNode.id)} disabled={!canManageCategories}>Delete</Button>
                </Stack>
            </Box>

            <Divider sx={{ mb: 4 }} />

            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 1, mb: 2 }}>
                <Typography variant="h6" fontWeight={600}>Subcategories ({selectedCatNode.children?.length || 0})</Typography>
                <Button variant="contained" size="small" startIcon={<AddIcon />} onClick={() => onAddChild(selectedCatNode)} disabled={!canManageCategories}>
                    Add Subcategory
                </Button>
            </Box>

            <Box sx={{ minWidth: 0 }}>
                {!selectedCatNode.children || selectedCatNode.children.length === 0 ? (
                    <Paper variant="outlined" sx={{ p: 6, textAlign: 'center', color: 'text.secondary', bgcolor: 'background.default' }}>
                        <SubdirectoryArrowRightIcon sx={{ fontSize: 48, mb: 2, opacity: 0.3 }} />
                        <Typography variant="h6" fontWeight={500} gutterBottom>No subcategories</Typography>
                        <Typography variant="body2">This category has no direct subcategories.</Typography>
                        <Button variant="outlined" size="small" startIcon={<AddIcon />} sx={{ mt: 2 }} onClick={() => onAddChild(selectedCatNode)} disabled={!canManageCategories}>
                            Create One
                        </Button>
                    </Paper>
                ) : (
                    <TableContainer component={Paper} variant="outlined">
                        <Table size="medium">
                            <TableHead sx={{ bgcolor: 'action.hover' }}>
                                <TableRow>
                                    <TableCell>Name</TableCell>
                                    <TableCell align="center">Subcategories</TableCell>
                                    <TableCell align="right">Actions</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {selectedCatNode.children.map(child => (
                                    <TableRow key={child.id} hover>
                                        <TableCell>
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, cursor: 'pointer' }} onClick={() => onNavigateNode(child.id)}>
                                                <Box sx={{ width: 40, height: 40, borderRadius: 1.5, overflow: 'hidden', flexShrink: 0, border: '1px solid', borderColor: 'divider' }}>
                                                    <img
                                                        src={child.image ? getMediaUrl(child.image) : PLACEHOLDER_CATEGORY}
                                                        onError={onImageError(PLACEHOLDER_CATEGORY)}
                                                        alt=""
                                                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                                    />
                                                </Box>
                                                <Typography variant="body1" fontWeight={500} color="primary.main" sx={{ '&:hover': { textDecoration: 'underline' } }}>{child.name}</Typography>
                                            </Box>
                                        </TableCell>
                                        <TableCell align="center">
                                            <Chip label={child.children?.length || 0} size="small" variant="outlined" />
                                        </TableCell>
                                        <TableCell align="right">
                                            <Stack direction="row" spacing={1} justifyContent="flex-end" alignItems="center" useFlexGap flexWrap="wrap">
                                                <CategoryProductsLink categoryId={child.id} />
                                                <Tooltip title="View Subcategory">
                                                    <IconButton size="small" onClick={() => onNavigateNode(child.id)}>
                                                        <ChevronRightIcon fontSize="small" />
                                                    </IconButton>
                                                </Tooltip>
                                                <Tooltip title="Edit">
                                                    <IconButton size="small" onClick={() => onEdit(child)} disabled={!canManageCategories}>
                                                        <EditIcon fontSize="small" />
                                                    </IconButton>
                                                </Tooltip>
                                                <Tooltip title="Delete">
                                                    <IconButton size="small" color="error" onClick={() => onDelete(child.id)} disabled={!canManageCategories}>
                                                        <DeleteIcon fontSize="small" />
                                                    </IconButton>
                                                </Tooltip>
                                            </Stack>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </TableContainer>
                )}
            </Box>
        </Box>
    );
};

// --- CategoryFlatView Component ---
const CategoryFlatView = ({ flatCategories, onEdit, onDelete, onAddChild, canManageCategories }) => {
    const [query, setQuery] = useState('');
    const [page, setPage] = useState(0);
    const [limit, setLimit] = useState(10);
    const term = query.trim().toLowerCase();
    const matches = flatCategories.filter(cat => cat.path.map(p => p.name).join(' > ').toLowerCase().includes(term));
    const current = Math.min(page, Math.max(0, Math.ceil(matches.length / limit) - 1));
    const start = current * limit;

    return (
      <Stack spacing={2} sx={{ height: '100%' }}>
        <TextField size="small" label="Search categories by name or path" value={query}
            onChange={event => { setQuery(event.target.value); setPage(0); }} />
        <TableContainer component={Paper} sx={{ minHeight: 0, flex: 1 }} variant="outlined">
            <Table>
                <TableHead sx={{ bgcolor: 'action.hover' }}>
                    <TableRow>
                        <TableCell>Category</TableCell>
                        <TableCell>Hierarchy Path</TableCell>
                        <TableCell align="right">Actions</TableCell>
                    </TableRow>
                </TableHead>
                <TableBody>
                    {matches.length === 0 && (
                        <TableRow>
                            <TableCell colSpan={3} align="center" sx={{ py: 6, color: 'text.secondary' }}>
                                <FolderOpenIcon sx={{ fontSize: 48, mb: 1, opacity: 0.3 }} />
                                <Typography>{term ? 'No matching categories.' : 'No categories yet.'}</Typography>
                            </TableCell>
                        </TableRow>
                    )}
                    {matches.slice(start, start + limit).map(cat => {
                        const pathStr = cat.path.map(p => p.name).join(' > ');
                        return (
                            <TableRow key={cat.id} hover>
                                <TableCell>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                                        <Box sx={{ width: 40, height: 40, borderRadius: 1.5, overflow: 'hidden', flexShrink: 0, border: '1px solid', borderColor: 'divider' }}>
                                            <img
                                                src={cat.image ? getMediaUrl(cat.image) : PLACEHOLDER_CATEGORY}
                                                onError={onImageError(PLACEHOLDER_CATEGORY)}
                                                alt=""
                                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                            />
                                        </Box>
                                        <Box>
                                            <Typography variant="body2" fontWeight={600}>{cat.name}</Typography>
                                            {cat.children && cat.children.length > 0 && (
                                                <Typography variant="caption" color="text.secondary">{cat.children.length} subcategories</Typography>
                                            )}
                                        </Box>
                                    </Box>
                                </TableCell>
                                <TableCell>
                                    <Typography variant="body2" color="text.secondary">{pathStr}</Typography>
                                </TableCell>
                                <TableCell align="right">
                                    <Stack direction="row" spacing={0.5} justifyContent="flex-end" alignItems="center" useFlexGap flexWrap="wrap">
                                        <CategoryProductsLink categoryId={cat.id} />
                                        <Tooltip title="Add Subcategory">
                                            <IconButton size="small" onClick={() => onAddChild(cat)} disabled={!canManageCategories}>
                                                <AddIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                        <Tooltip title="Edit">
                                            <IconButton size="small" onClick={() => onEdit(cat)} disabled={!canManageCategories}>
                                                <EditIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                        <Tooltip title="Delete">
                                            <IconButton size="small" color="error" onClick={() => onDelete(cat.id)} disabled={!canManageCategories}>
                                                <DeleteIcon fontSize="small" />
                                            </IconButton>
                                        </Tooltip>
                                    </Stack>
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
        </TableContainer>
        <TablePagination component="div" count={matches.length} page={current} rowsPerPage={limit}
            rowsPerPageOptions={[10, 25, 50]} onPageChange={(_, next) => setPage(next)}
            onRowsPerPageChange={event => { setLimit(Number(event.target.value)); setPage(0); }}
            sx={{ flexShrink: 0, '& .MuiToolbar-root': { flexWrap: 'wrap' } }} />
      </Stack>
    );
};

// --- Main Page Component ---
const CategoriesPage = () => {
    const [categories, setCategories] = useState([]);
    const [loading, setLoading] = useState(true);
    
    // View state
    const [viewMode, setViewMode] = useState('tree'); // 'tree' or 'flat'
    const [selectedCategoryId, setSelectedCategoryId] = useState(null);
    const [expandedNodeIds, setExpandedNodeIds] = useState([]);
    const [searchQuery, setSearchQuery] = useState('');
    const [contextMenuAnchorEl, setContextMenuAnchorEl] = useState(null);
    const [contextMenuCat, setContextMenuCat] = useState(null);
    const [reorderingId, setReorderingId] = useState(null);
    const [draggedCategory, setDraggedCategory] = useState(null);

    // Dialog state
    const [openDialog, setOpenDialog] = useState(false);
    const [saving, setSaving] = useState(false);
    const [editingCat, setEditingCat] = useState(null);
    const [formData, setFormData] = useState({ 
        name: '', 
        description: '', 
        parentId: '', 
        image: '',
        icon: '',
        metaTitle: '',
        metaDescription: '',
        metaKeywords: '',
        schemaOverride: '',
        ogImage: '',
        bannerImage: '',
        customHeading: '',
    });
    const [attrDialogOpen, setAttrDialogOpen] = useState(false);
    const [attrCategory, setAttrCategory] = useState(null);
    const [formErrors, setFormErrors] = useState({});
    const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
    const [iconPickerOpen, setIconPickerOpen] = useState(false);
    const [iconMediaPickerOpen, setIconMediaPickerOpen] = useState(false);
    const [ogPickerOpen, setOgPickerOpen] = useState(false);
    const [bannerPickerOpen, setBannerPickerOpen] = useState(false);

    const { notify, confirm } = useNotification();
    const { hasPermission } = useAuth();
    const { settings } = useSettings();
    const seoEnabled = useFeature('seo');
    const canManageCategories = hasPermission(PERMISSIONS.CATEGORIES_MANAGE);
    const canManageAttributes = hasPermission(PERMISSIONS.ATTRIBUTES_MANAGE);
    const canManageCategoryAttributes = canManageCategories && canManageAttributes;

    const fetchCategories = async ({ showLoading = true } = {}) => {
        try {
            if (showLoading) setLoading(true);
            const res = await getCategoryTree();
            const data = res?.data || [];
            setCategories(data);
            
            // Auto expand root items on first load if not expanded yet
            if (expandedNodeIds.length === 0 && data.length > 0) {
                setExpandedNodeIds(data.map(c => c.id));
            }
            
            // Auto-select first root category on first load
            if (data.length > 0 && !selectedCategoryId) {
                setSelectedCategoryId(data[0].id);
            }
        } catch {
            notify('Failed to load categories.', 'error');
        } finally {
            if (showLoading) setLoading(false);
        }
    };

    useEffect(() => {
        fetchCategories();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Tree interactions
    const toggleNode = (id) => {
        setExpandedNodeIds(prev => 
            prev.includes(id) ? prev.filter(n => n !== id) : [...prev, id]
        );
    };

    const handleNavigateNode = (id) => {
        setSelectedCategoryId(id);
        
        // Ensure path to node is expanded
        const path = getBreadcrumbPath(categories, id) || [];
        const idsToExpand = path.map(p => p.id);
        setExpandedNodeIds(prev => {
            const newExpanded = new Set([...prev, ...idsToExpand]);
            return Array.from(newExpanded);
        });
    };

    // Context menu handler
    const handleContextMenu = (event, cat) => {
        event.preventDefault();
        setContextMenuCat(cat);
        setContextMenuAnchorEl(event.currentTarget);
    };

    const handleDropCategory = async (source, target, after) => {
        if (!canManageCategories || reorderingId || (source.parentId ?? null) !== (target.parentId ?? null)) return;
        const siblings = flattenTree(categories).filter(node => (node.parentId ?? null) === (source.parentId ?? null));
        const current = siblings.findIndex(node => node.id === source.id);
        const targetIndex = siblings.filter(node => node.id !== source.id).findIndex(node => node.id === target.id);
        if (current < 0 || targetIndex < 0) return;
        const position = targetIndex + (after ? 1 : 0);
        if (position === current) return;
        setReorderingId(source.id);
        try {
            await moveCategory(source.id, { parentId: source.parentId ?? null, position });
            await fetchCategories({ showLoading: false });
            notify('Category reordered.', 'success');
        } catch (error) {
            notify(getApiErrorMessage(error), 'error');
        } finally {
            setReorderingId(null);
        }
    };

    // Reorder handler
    const handleReorder = async (id, direction) => {
        if (!canManageCategories) {
            notify('You do not have permission to reorder categories.', 'error');
            return;
        }
        setReorderingId(id);
        try {
            await reorderCategory(id, direction);
            notify(`Category ${direction === 'up' ? 'moved up' : 'moved down'}`, 'success');
            await fetchCategories({ showLoading: false });
        } catch (err) {
            notify(getApiErrorMessage(err), 'error');
        } finally {
            setReorderingId(null);
        }
    };

    // Dialog actions
    const openCreate = (parent = null) => {
        if (!canManageCategories) {
            notify('You do not have permission to manage categories.', 'error');
            return;
        }
        setEditingCat(null);
        setFormData({ 
            name: '', 
            description: '', 
            parentId: parent?.id || '', 
            image: '',
            icon: '',
            metaTitle: '',
            metaDescription: '',
            metaKeywords: '',
            schemaOverride: '',
            ogImage: '',
            bannerImage: '',
            customHeading: '',
        });
        setFormErrors({});
        setOpenDialog(true);
    };

    const openEdit = (cat) => {
        if (!canManageCategories) {
            notify('You do not have permission to manage categories.', 'error');
            return;
        }
        setEditingCat(cat);
        setFormData({
            name: cat.name,
            description: cat.description || '',
            parentId: cat.parentId || '',
            image: cat.image || '',
            icon: cat.icon || '',
            metaTitle: cat.metaTitle || '',
            metaDescription: cat.metaDescription || '',
            metaKeywords: cat.metaKeywords || '',
            schemaOverride: cat.schemaOverride || '',
            ogImage: cat.ogImage || '',
            bannerImage: cat.bannerImage || '',
            customHeading: cat.customHeading || '',
        });
        setFormErrors({});
        setOpenDialog(true);
    };

    const handleCloseDialog = () => {
        setOpenDialog(false);
        setEditingCat(null);
    };

    const handleSaveDialog = async () => {
        if (!canManageCategories) {
            notify('You do not have permission to manage categories.', 'error');
            return;
        }

        const errs = {};
        if (!formData.name.trim()) errs.name = 'Name is required.';
        const schemaError = seoEnabled && validateSchemaOverride(formData.schemaOverride, 'category');
        if (schemaError) errs.schemaOverride = schemaError;
        if (Object.keys(errs).length) {
            setFormErrors(errs);
            return;
        }

        setSaving(true);
        try {
            const data = { ...formData, parentId: formData.parentId || null };
            if (!data.image) data.image = null;
            if (!data.icon) data.icon = null;
            if (!data.ogImage) data.ogImage = null;
            if (!data.metaTitle) data.metaTitle = null;
            if (!data.metaDescription) data.metaDescription = null;
            if (!data.metaKeywords) data.metaKeywords = null;
            if (seoEnabled) data.schemaOverride = formData.schemaOverride.trim() || null;
            else delete data.schemaOverride;
            if (!data.bannerImage) data.bannerImage = null;
            if (!data.customHeading) data.customHeading = null;

            if (editingCat) {
                await updateCategory(editingCat.id, data);
                notify('Category updated successfully.', 'success');
            } else {
                const res = await createCategory(data);
                notify('Category created successfully.', 'success');
                // Auto-select newly created category if applicable
                if (res?.data?.id) setSelectedCategoryId(res.data.id);
                // Ensure parent is expanded
                if (data.parentId) {
                   setExpandedNodeIds(prev => prev.includes(data.parentId) ? prev : [...prev, data.parentId]);
                }
            }
            handleCloseDialog();
            fetchCategories();
        } catch (err) {
            notify(getApiErrorMessage(err), 'error');
        } finally {
            setSaving(false);
        }
    };

    const handleMediaSelect = (media) => {
        if (!media || !media.length) return;
        const selected = media[0];
        setFormData((f) => ({ ...f, image: selected.url }));
        setMediaPickerOpen(false);
    };

    const handleDelete = async (id) => {
        if (!canManageCategories) {
            notify('You do not have permission to manage categories.', 'error');
            return;
        }

        if (!(await confirm('Delete Category', 'Delete this category? Sub-categories may also be affected.', 'danger'))) return;
        try {
            await deleteCategory(id);
            notify('Category deleted successfully.', 'success');
            if (selectedCategoryId === id) setSelectedCategoryId(null);
            fetchCategories();
        } catch (err) {
            notify(`Cannot delete: ${getApiErrorMessage(err)}`, 'error');
        }
    };

    const handleOpenAttributes = (cat) => {
        setAttrCategory(cat);
        setAttrDialogOpen(true);
    };

    const flatCategories = useMemo(() => flattenTree(categories), [categories]);
    const totalCount = flatCategories.length;

    const visibleNodes = useMemo(() => {
        if (!searchQuery) return categories;
        const query = searchQuery.toLowerCase();
        return categories.filter(node => nodeMatchesSearch(node, query));
    }, [categories, searchQuery]);

    return (
        <Box sx={{ height: 'calc(100vh - 120px)', display: 'flex', flexDirection: 'column' }}>
            {/* Page Header */}
            <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 3, flexWrap: 'wrap', gap: 2, flexShrink: 0 }}>
                <Box>
                    <Typography variant="h4" component="h1" fontWeight={700} gutterBottom>
                        Categories Management
                    </Typography>
                    {!loading && (
                        <Typography variant="body1" color="text.secondary">
                            {totalCount} {totalCount === 1 ? 'category' : 'categories'} organized hierarchically
                        </Typography>
                    )}
                </Box>
                <Box sx={{ display: 'flex', gap: 2, alignItems: 'center' }}>
                    <ToggleButtonGroup
                        value={viewMode}
                        exclusive
                        onChange={(_, val) => val && setViewMode(val)}
                        size="small"
                        color="primary"
                    >
                        <ToggleButton value="tree">
                            <AccountTreeIcon sx={{ mr: 1, fontSize: 20 }} /> Tree View
                        </ToggleButton>
                        <ToggleButton value="flat">
                            <ViewListIcon sx={{ mr: 1, fontSize: 20 }} /> Flat View
                        </ToggleButton>
                    </ToggleButtonGroup>

                    {canManageCategories && (
                        <Button variant="contained" startIcon={<AddIcon />} onClick={() => openCreate()}>
                            Add Root Category
                        </Button>
                    )}
                </Box>
            </Box>

            {/* Main Content Area */}
            {loading ? (
                <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', flexGrow: 1, py: 12 }}>
                    <CircularProgress />
                </Box>
            ) : viewMode === 'flat' ? (
                <Box sx={{ flexGrow: 1, overflow: 'auto' }}>
                    <CategoryFlatView 
                        flatCategories={flatCategories} 
                        onEdit={openEdit} 
                        onDelete={handleDelete} 
                        onAddChild={openCreate} 
                        canManageCategories={canManageCategories} 
                    />
                </Box>
            ) : (
                <Grid container spacing={3} sx={{ flexGrow: 1, minHeight: 0 }}>
                    {/* Left Pane: Tree Navigation */}
                    <Grid item xs={12} md={4} lg={3} sx={{ height: '100%' }}>
                        <Paper variant="outlined" sx={{ height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column', borderRadius: 2 }}>
                            <Box sx={{ p: 2, bgcolor: 'action.hover', borderBottom: '1px solid', borderColor: 'divider' }}>
                                <Typography variant="subtitle2" fontWeight={600} color="text.secondary" sx={{ mb: 1.5 }}>CATEGORY HIERARCHY</Typography>
                                {/* Search Box */}
                                <TextField
                                    size="small"
                                    fullWidth
                                    placeholder="Search categories..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    InputProps={{
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchIcon fontSize="small" color="action" />
                                            </InputAdornment>
                                        ),
                                        endAdornment: searchQuery ? (
                                            <InputAdornment position="end">
                                                <IconButton size="small" onClick={() => setSearchQuery('')}>
                                                    <CloseIcon fontSize="small" />
                                                </IconButton>
                                            </InputAdornment>
                                        ) : null,
                                    }}
                                />
                            </Box>
                            <Box sx={{ flexGrow: 1, overflowY: 'auto', p: 1 }}>
                                {categories.length === 0 ? (
                                    <Box sx={{ textAlign: 'center', py: 4, color: 'text.secondary' }}>
                                        <Typography variant="body2">No categories found.</Typography>
                                    </Box>
                                ) : visibleNodes.length === 0 ? (
                                    <Box sx={{ textAlign: 'center', py: 4, color: 'text.secondary', px: 2 }}>
                                        <SearchIcon sx={{ fontSize: 40, mb: 1, opacity: 0.2 }} />
                                        <Typography variant="body2">No categories match "{searchQuery}"</Typography>
                                        <Button size="small" onClick={() => setSearchQuery('')} sx={{ mt: 1 }}>Clear Search</Button>
                                    </Box>
                                ) : (
                                    <List component="nav" disablePadding>
                                        {visibleNodes.map(cat => (
                                            <CategoryTreeItem 
                                                key={cat.id} 
                                                node={cat} 
                                                level={0}
                                                expandedIds={expandedNodeIds}
                                                toggleNode={toggleNode}
                                                selectedId={selectedCategoryId}
                                                onSelect={setSelectedCategoryId}
                                                onReorder={handleReorder}
                                                onContextMenu={handleContextMenu}
                                                canManageCategories={canManageCategories}
                                                searchQuery={searchQuery.toLowerCase()}
                                                reorderingId={reorderingId}
                                                draggedCategory={draggedCategory}
                                                setDraggedCategory={setDraggedCategory}
                                                onDropCategory={handleDropCategory}
                                            />
                                        ))}
                                    </List>
                                )}
                            </Box>
                        </Paper>
                    </Grid>

                    {/* Right Pane: Details & Actions */}
                    <Grid item xs={12} md={8} lg={9} sx={{ height: '100%' }}>
                        <Paper key={selectedCategoryId} variant="outlined" sx={{ height: '100%', overflow: 'auto', borderRadius: 2 }}>
                            <CategoryDetailsPanel 
                                categoryId={selectedCategoryId}
                                categories={categories}
                                onEdit={openEdit}
                                onDelete={handleDelete}
                                onAddChild={openCreate}
                                onNavigateNode={handleNavigateNode}
                                onManageAttributes={handleOpenAttributes}
                                canManageCategories={canManageCategories}
                                canManageAttributes={canManageCategoryAttributes}
                                canManageTrustCards={canManageCategories && hasPermission(PERMISSIONS.PRODUCTS_UPDATE)}
                            />
                        </Paper>
                        
                        {/* Context Menu / Right Click */}
                        <Popover
                            open={Boolean(contextMenuAnchorEl)}
                            anchorEl={contextMenuAnchorEl}
                            onClose={() => { setContextMenuAnchorEl(null); setContextMenuCat(null); }}
                            anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
                            transformOrigin={{ vertical: 'top', horizontal: 'left' }}
                            PaperProps={{ sx: { width: 200, overflow: 'hidden' } }}
                        >
                            {contextMenuCat && (
                                <>  
                                    <MenuItem onClick={() => { openEdit(contextMenuCat); setContextMenuAnchorEl(null); setContextMenuCat(null); }}>
                                        <ListItemIcon><EditIcon fontSize="small" /></ListItemIcon>
                                        Edit
                                    </MenuItem>
                                    <MenuItem onClick={() => { openCreate(contextMenuCat); setContextMenuAnchorEl(null); setContextMenuCat(null); }}>
                                        <ListItemIcon><AddCircleOutlineIcon fontSize="small" /></ListItemIcon>
                                        Add Subcategory
                                    </MenuItem>
                                    <Divider />
                                    <MenuItem onClick={() => { handleDelete(contextMenuCat.id); setContextMenuAnchorEl(null); setContextMenuCat(null); }} sx={{ color: 'error.main' }}>
                                        <ListItemIcon><DeleteIcon fontSize="small" color="error" /></ListItemIcon>
                                        Delete
                                    </MenuItem>
                                </>
                            )}
                        </Popover>
                    </Grid>
                </Grid>
            )}

            {/* Category Form Dialog */}
            <Dialog open={openDialog} onClose={handleCloseDialog} maxWidth="sm" fullWidth>
                <DialogTitle sx={{ pb: 1, fontWeight: 700 }}>{editingCat ? 'Edit Category' : 'New Category'}</DialogTitle>
                <Divider />
                <DialogContent sx={{ pt: 3, display: 'flex', flexDirection: 'column', gap: 3 }}>
                    <Box>
                        <Typography variant="subtitle2" sx={{ mb: 1.5, fontWeight: 600 }}>Category Image</Typography>
                        {formData.image ? (
                            <Box sx={{ position: 'relative', width: '100%', height: 180, borderRadius: 2, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}>
                                <CardMedia
                                    component="img"
                                    image={getMediaUrl(formData.image)}
                                    sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                />
                                <IconButton 
                                    size="small" 
                                    onClick={() => setFormData(f => ({ ...f, image: '' }))}
                                    sx={{ position: 'absolute', top: 8, right: 8, bgcolor: 'background.paper', '&:hover': { bgcolor: 'error.main', color: 'white' } }}
                                >
                                    <CloseIcon fontSize="small" />
                                </IconButton>
                            </Box>
                        ) : (
                            <Box>
                                <Button
                                    variant="outlined"
                                    fullWidth
                                    onClick={() => setMediaPickerOpen(true)}
                                    sx={{
                                        py: 3,
                                        borderStyle: 'dashed',
                                        borderWidth: 2,
                                        '&:hover': { borderStyle: 'dashed', borderWidth: 2 }
                                    }}
                                >
                                    Select or Upload Category Image
                                </Button>
                                <MediaPicker
                                    open={mediaPickerOpen}
                                    onClose={() => setMediaPickerOpen(false)}
                                    onSelect={handleMediaSelect}
                                    multiple={false}
                                    title="Select Category Image"
                                />
                            </Box>
                        )}
                    </Box>
            
            <Box>
                <Typography variant="subtitle2" sx={{ mb: 0.75, fontWeight: 600 }}>Category Icon</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
                    Choose a built-in icon or use an image from your media library.
                </Typography>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                    <Paper variant="outlined" sx={{ width: 64, height: 64, display: 'grid', placeItems: 'center', borderRadius: 2, bgcolor: 'background.default' }}>
                        {formData.icon ? <CategoryIcon value={formData.icon} size={34} color="primary.main" /> : <CategoryIcon value="mui:category" size={30} />}
                    </Paper>
                    <Button variant="outlined" onClick={() => setIconPickerOpen(true)}>
                        {formData.icon ? 'Change icon' : 'Choose icon'}
                    </Button>
                    {formData.icon && (
                        <Button color="inherit" onClick={() => setFormData((f) => ({ ...f, icon: '' }))}>
                            Remove icon
                        </Button>
                    )}
                </Box>
                <CategoryIconPicker
                    open={iconPickerOpen}
                    onClose={() => setIconPickerOpen(false)}
                    onSelect={(icon) => setFormData((f) => ({ ...f, icon }))}
                    onBrowseMedia={() => setIconMediaPickerOpen(true)}
                />
                <MediaPicker
                    open={iconMediaPickerOpen}
                    onClose={() => setIconMediaPickerOpen(false)}
                    onSelect={(selected) => {
                        const media = Array.isArray(selected) ? selected[0] : selected;
                        if (media?.url) setFormData((f) => ({ ...f, icon: media.url }));
                        setIconMediaPickerOpen(false);
                    }}
                    multiple={false}
                    title="Choose Category Icon Image"
                />
            </Box>

                    <TextField
                        autoFocus
                        label="Name *"
                        fullWidth
                        value={formData.name}
                        error={!!formErrors.name}
                        helperText={formErrors.name}
                        onChange={(e) => {
                            setFormData((f) => ({ ...f, name: e.target.value }));
                            if (formErrors.name) setFormErrors((f) => ({ ...f, name: undefined }));
                        }}
                    />
                    <TextField
                        label="Description"
                        fullWidth
                        multiline
                        rows={3}
                        value={formData.description}
                        onChange={(e) => setFormData((f) => ({ ...f, description: e.target.value }))}
                    />
                    <TextField
                        select
                        label="Parent Category"
                        fullWidth
                        value={formData.parentId}
                        onChange={(e) => setFormData((f) => ({ ...f, parentId: e.target.value }))}
                        helperText="Leave empty to create a top-level category"
                    >
                        <MenuItem value="">— None (top level) —</MenuItem>
                        {flatCategories
                            .filter((c) => c.id !== editingCat?.id) // Cannot be own parent
                            .map((c) => (
                                <MenuItem key={c.id} value={c.id}>
                                    {c.path.map(p => p.name).join(' > ')}
                                </MenuItem>
                            ))}
                    </TextField>

                    {/* ── Page Customization ─────────────────────────── */}
                    <Divider sx={{ my: 1 }} />
                    <Box>
                        <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
                            <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>Category Page</Typography>
                            <Chip label="Storefront" size="small" variant="outlined" color="primary" sx={{ ml: 1, height: 20, fontSize: '0.65rem' }} />
                        </Box>
                        <Stack spacing={2}>
                            <TextField
                                label="Custom Heading"
                                fullWidth
                                size="small"
                                value={formData.customHeading}
                                onChange={(e) => setFormData(f => ({ ...f, customHeading: e.target.value }))}
                                placeholder={formData.name}
                                helperText="Override the page h1 heading shown on the storefront category page"
                                inputProps={{ maxLength: 255 }}
                            />
                            <Box>
                                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block', mb: 1 }}>
                                    Category Page Banner
                                </Typography>
                                {formData.bannerImage ? (
                                    <Box sx={{ position: 'relative', width: '100%', height: 140, borderRadius: 1.5, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}>
                                        <CardMedia
                                            component="img"
                                            image={getMediaUrl(formData.bannerImage)}
                                            sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                        />
                                        <IconButton
                                            size="small"
                                            onClick={() => setFormData(f => ({ ...f, bannerImage: '' }))}
                                            sx={{ position: 'absolute', top: 4, right: 4, bgcolor: 'background.paper', p: 0.5 }}
                                        >
                                            <CloseIcon fontSize="inherit" />
                                        </IconButton>
                                    </Box>
                                ) : (
                                    <>
                                        <Button
                                            variant="outlined"
                                            size="small"
                                            onClick={() => setBannerPickerOpen(true)}
                                            sx={{ borderStyle: 'dashed' }}
                                        >
                                            Select Banner Image
                                        </Button>
                                        <MediaPicker
                                            open={bannerPickerOpen}
                                            onClose={() => setBannerPickerOpen(false)}
                                            onSelect={(selected) => {
                                                const media = Array.isArray(selected) ? selected[0] : selected;
                                                if (media?.url) setFormData(f => ({ ...f, bannerImage: media.url }));
                                                setBannerPickerOpen(false);
                                            }}
                                            multiple={false}
                                            title="Select Category Banner"
                                        />
                                    </>
                                )}
                                <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
                                    Full-width hero banner displayed at the top of the category page
                                </Typography>
                            </Box>
                        </Stack>
                    </Box>

                    {seoEnabled && (
                        <>
                            <Divider sx={{ my: 1 }} />
                            <Box>
                                <Box sx={{ display: 'flex', alignItems: 'center', mb: 2 }}>
                                    <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>SEO Settings</Typography>
                                    <Chip label="Optional" size="small" variant="outlined" sx={{ ml: 1, height: 20, fontSize: '0.65rem' }} />
                                </Box>
                                
                                <Stack spacing={2}>
                                    <SchemaOverrideField
                                        key={editingCat?.id || 'new'}
                                        kind="category"
                                        value={formData.schemaOverride}
                                        onChange={(value) => {
                                            setFormData((previous) => ({ ...previous, schemaOverride: value }));
                                            setFormErrors((previous) => ({ ...previous, schemaOverride: undefined }));
                                        }}
                                        error={formErrors.schemaOverride}
                                        path={editingCat?.slug ? `/category/${encodeURIComponent(editingCat.slug)}` : null}
                                        name={formData.name}
                                        description={formData.metaDescription || formData.description}
                                    />
                                    <TextField
                                        label="Meta Title"
                                        fullWidth
                                        size="small"
                                        value={formData.metaTitle}
                                        onChange={(e) => setFormData(f => ({ ...f, metaTitle: e.target.value }))}
                                        placeholder={formData.name}
                                        helperText="Clickable title in search results"
                                    />
                                    <TextField
                                        label="Meta Description"
                                        fullWidth
                                        size="small"
                                        multiline
                                        rows={2}
                                        value={formData.metaDescription}
                                        onChange={(e) => setFormData(f => ({ ...f, metaDescription: e.target.value }))}
                                        placeholder={formData.description}
                                        helperText="Brief summary for search engines"
                                    />
                                    <TextField
                                        label="Keywords"
                                        fullWidth
                                        size="small"
                                        value={formData.metaKeywords}
                                        onChange={(e) => setFormData(f => ({ ...f, metaKeywords: e.target.value }))}
                                        helperText="Internal search tags (comma separated)"
                                    />
                                    
                                    <Box>
                                        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600, display: 'block', mb: 1 }}>
                                            Social Share Image (OG Image)
                                        </Typography>
                                        {formData.ogImage ? (
                                            <Box sx={{ position: 'relative', width: '100%', height: 120, borderRadius: 1.5, overflow: 'hidden', border: '1px solid', borderColor: 'divider' }}>
                                                <CardMedia
                                                    component="img"
                                                    image={getMediaUrl(formData.ogImage)}
                                                    sx={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                                />
                                                <IconButton 
                                                    size="small" 
                                                    onClick={() => setFormData(f => ({ ...f, ogImage: '' }))}
                                                    sx={{ position: 'absolute', top: 4, right: 4, bgcolor: 'background.paper', p: 0.5 }}
                                                >
                                                    <CloseIcon fontSize="inherit" />
                                                </IconButton>
                                            </Box>
                                        ) : (
                                            <>
                                              <Button
                                                variant="outlined"
                                                size="small"
                                                onClick={() => setOgPickerOpen(true)}
                                              >
                                                Select from Media Library
                                              </Button>
                                              <MediaPicker
                                                open={ogPickerOpen}
                                                onClose={() => setOgPickerOpen(false)}
                                                onSelect={(selected) => {
                                                  const media = Array.isArray(selected) ? selected[0] : selected;
                                                  if (media?.url) setFormData(f => ({ ...f, ogImage: media.url }));
                                                  setOgPickerOpen(false);
                                                }}
                                                multiple={false}
                                                title="Select OG Image"
                                              />
                                            </>
                                        )}
                                    </Box>
                                </Stack>
                            </Box>
                        </>
                    )}
                </DialogContent>
                <Divider />
                <DialogActions sx={{ px: 3, py: 2 }}>
                    <Button onClick={handleCloseDialog} disabled={saving} color="error">
                        Cancel
                    </Button>
                    <Button variant="contained" onClick={handleSaveDialog} disabled={saving || !canManageCategories}>
                        {saving ? 'Saving…' : 'Save Category'}
                    </Button>
                </DialogActions>
            </Dialog>

            <CategoryAttributesDialog 
                open={attrDialogOpen} 
                onClose={() => setAttrDialogOpen(false)} 
                categoryId={attrCategory?.id}
                categoryName={attrCategory?.name}
            />
        </Box>
    );
};

export default CategoriesPage;
