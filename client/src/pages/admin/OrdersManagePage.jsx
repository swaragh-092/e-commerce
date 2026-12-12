import { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  FormControl,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
} from '@mui/material';
import ResponsiveDataGrid from '../../components/admin/ResponsiveDataGrid';
import VisibilityIcon from '@mui/icons-material/Visibility';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import DownloadIcon from '@mui/icons-material/Download';

import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';

import { useNavigate } from 'react-router-dom';
import useAdminListQuery from '../../hooks/useAdminListQuery';
import useAdminListSearch from '../../hooks/useAdminListSearch';

import { useCurrency } from '../../hooks/useSettings';
import { confirmCodPayment, getAllOrders, updateOrderStatus } from '../../services/adminService';
import { useNotification } from '../../context/NotificationContext';
import { useAuth } from '../../hooks/useAuth';
import { PERMISSIONS } from '../../utils/permissions';
import { getApiErrorMessage } from '../../utils/apiErrors';
import { formatDateTime } from '../../utils/dates';
import {
  ORDER_STATUS_OPTIONS,
  ORDER_STATUS_SUMMARY_GROUPS,
  countOrdersByStatuses,
  getAllowedOrderStatuses,
  getOrderStatusColor,
  getOrderStatusLabel,
  getShipmentStatusLabel,
} from '../../utils/orderWorkflow';

const SummaryCard = ({ label, value, tone = 'default' }) => (
  <Paper
    elevation={0}
    sx={{
      p: 2,
      minWidth: 170,
      flex: '1 1 0',
      borderRadius: 3,
      border: '1px solid',
      borderColor: tone === 'warning' ? 'warning.light' : tone === 'error' ? 'error.light' : 'divider',
      bgcolor: 'background.paper',
    }}
  >
    <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
      {label}
    </Typography>
    <Typography variant="h6" fontWeight={700}>
      {value}
    </Typography>
  </Paper>
);

const ClickableSummaryCard = ({ label, value, tone = 'default', onClick, active }) => (
  <Paper
    elevation={0}
    onClick={onClick}
    onKeyDown={(e) => {
      if (onClick && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onClick(e);
      }
    }}
    role={onClick ? "button" : undefined}
    tabIndex={onClick ? 0 : undefined}
    aria-pressed={onClick ? active : undefined}
    sx={{
      p: 2,
      minWidth: 170,
      flex: '1 1 0',
      borderRadius: 3,
      border: '1px solid',
      borderColor: active ? 'primary.main' : 'divider',
      bgcolor: active ? 'action.hover' : 'background.paper',
      cursor: onClick ? 'pointer' : 'default',
      transition: 'all 0.2s',
      '&:hover': onClick ? {
        borderColor: 'primary.main',
        bgcolor: 'action.hover',
      } : {},
    }}
  >
    <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
      {label}
    </Typography>
    <Typography variant="h6" fontWeight={700} color={tone === 'error' ? 'error.main' : tone === 'warning' ? 'warning.main' : 'text.primary'}>
      {value}
    </Typography>
  </Paper>
);

const OrdersManagePage = () => {
  const navigate = useNavigate();
  const isCompactScreen = useMediaQuery('(max-width: 1440px)');
  const isTabletScreen = useMediaQuery('(max-width: 1024px)');
  const hideCustomerColumn = useMediaQuery((theme) => theme.breakpoints.down(760));
  const isSmallScreen = useMediaQuery((theme) => theme.breakpoints.down('sm'));
  const { params, updateQuery, paginationModel, setPaginationModel, returnTo } = useAdminListQuery(20);
  const { formatPrice } = useCurrency();
  const { notify, confirm } = useNotification();
  const { hasPermission } = useAuth();
  const canUpdateStatus = hasPermission(PERMISSIONS.ORDERS_UPDATE_STATUS);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState(null);
  const [error, setError] = useState('');
  const [total, setTotal] = useState(-1);
  const status = params.get('status') || '';
  const shippingStatus = params.get('orderShippingStatus') || '';
  const search = params.get('search') || '';
  const { searchInput, setSearchInput, applySearch } = useAdminListSearch(search, updateQuery, 350);
  const [counts, setCounts] = useState({});
  const [pageRevenue, setPageRevenue] = useState(0);
  const [cancellationOrder, setCancellationOrder] = useState(null);
  const [cancellationReason, setCancellationReason] = useState('');
  const [codCollectionOrder, setCodCollectionOrder] = useState(null);
  const [codCollectionAmount, setCodCollectionAmount] = useState('');
  const hasActiveFilters = Boolean(search || status || shippingStatus);

  const clearFilters = () => applySearch('', { status: null, orderShippingStatus: null });

  const fetchOrders = () => {
    setLoading(true);
    setError('');
    getAllOrders({
      page: paginationModel.page + 1,
      limit: paginationModel.pageSize,
      ...(status && { status }),
      ...(shippingStatus && { orderShippingStatus: shippingStatus }),
      ...(search && { search }),
    })
      .then((res) => {
        const responseData = res.data.data;
        setOrders(responseData.rows || []);
        setTotal(res.data.meta?.total || 0);
        if (responseData.counts) {
          setCounts(responseData.counts);
        }
        // Calculate revenue from visible rows for now, or update backend to return total revenue if needed
        const rev = (responseData.rows || []).reduce((sum, order) => sum + Number(order.total || 0), 0);
        setPageRevenue(rev);
      })
      .catch((fetchError) => {
        console.error(fetchError);
        const message = getApiErrorMessage(fetchError, 'Failed to load orders.');
        setError(message);
        notify(message, 'error');
        setOrders([]);
        setTotal(0);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchOrders();
  }, [paginationModel, status, shippingStatus, search]);

  const summaryGroups = useMemo(() => {
    return ORDER_STATUS_SUMMARY_GROUPS.map((group) => {
      // Sum counts for all statuses in the group from the backend counts
      const count = (group.statuses || []).reduce((sum, s) => sum + (counts[s] || 0), 0);
      return { ...group, count };
    });
  }, [counts]);

  const saveOrderStatus = async (order, nextStatus, reason) => {
    setActionLoadingId(`${order.id}:status`);
    try {
      await updateOrderStatus(order.id, nextStatus, reason);
      if (nextStatus === 'cancelled') setCancellationOrder(null);
      notify('Order status updated.', 'success');
      fetchOrders();
    } catch (updateError) {
      notify(getApiErrorMessage(updateError, 'Failed to update order status.'), 'error');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleQuickStatusUpdate = async (order, nextStatus) => {
    if (!order || nextStatus === order.status) return;
    if (nextStatus === 'cancelled') {
      setCancellationReason('');
      setCancellationOrder(order);
      return;
    }

    const confirmed = await confirm(
      'Update Order Status',
      `Change ${order.orderNumber} from ${getOrderStatusLabel(order.status)} to ${getOrderStatusLabel(nextStatus)}?`,
      'primary'
    );
    if (confirmed) await saveOrderStatus(order, nextStatus);
  };

  const handleCancelOrder = () => {
    const reason = cancellationReason.trim();
    if (cancellationOrder && reason && !actionLoadingId) {
      return saveOrderStatus(cancellationOrder, 'cancelled', reason);
    }
  };

  const openCodCollectionDialog = (order) => {
    const collectedAmount = Number(order.Payment?.metadata?.codCollectedAmount || 0);
    const pendingAmount = Math.max(Number(order.total || 0) - collectedAmount, 0);
    setCodCollectionOrder(order);
    setCodCollectionAmount(pendingAmount > 0 ? pendingAmount.toFixed(2) : '');
  };

  const closeCodCollectionDialog = () => {
    setCodCollectionOrder(null);
    setCodCollectionAmount('');
  };

  const handleConfirmCodPayment = async () => {
    if (!codCollectionOrder) return;

    const collectedAmount = Number(codCollectionOrder.Payment?.metadata?.codCollectedAmount || 0);
    const pendingAmount = Math.max(Number(codCollectionOrder.total || 0) - collectedAmount, 0);
    const amount = Number(codCollectionAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > pendingAmount) {
      notify(`Enter an amount between 0 and ${formatPrice(pendingAmount)}.`, 'error');
      return;
    }

    const confirmed = await confirm(
      'Mark COD Collected',
      `Confirm COD collection of ${formatPrice(amount)} for ${codCollectionOrder.orderNumber}?`,
      'primary'
    );
    if (!confirmed) return;

    setActionLoadingId(`${codCollectionOrder.id}:cod`);
    try {
      await confirmCodPayment(codCollectionOrder.id, { amount });
      closeCodCollectionDialog();
      notify('COD payment collection recorded.', 'success');
      fetchOrders();
    } catch (codError) {
      notify(getApiErrorMessage(codError, 'Failed to confirm COD payment.'), 'error');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleExportCSV = () => {
    const headers = ['Order #', 'Customer', 'Email', 'Total', 'Payment', 'Status', 'Date'];
    const csvRows = [headers.join(',')];
    orders.forEach((o) => {
      const name = o.User ? `${o.User.firstName || ''} ${o.User.lastName || ''}`.trim() : (o.customer_name || '');
      csvRows.push([
        `"${o.orderNumber || ''}"`,
        `"${name.replace(/"/g, '""')}"`,
        `"${o.User?.email || ''}"`,
        o.total || 0,
        `"${o.Payment?.status || o.paymentMethod || ''}"`,
        `"${o.status || ''}"`,
        `"${o.createdAt ? new Date(o.createdAt).toLocaleDateString() : ''}"`,
      ].join(','));
    });
    const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `orders-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const columns = useMemo(
    () => [
      {
        field: 'orderNumber', headerName: 'Order #', minWidth: isSmallScreen ? 116 : 170, flex: 1,
        renderCell: ({ value }) => (
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere', whiteSpace: 'normal' }}>{value}</Typography>
        ),
      },
      {
        field: 'customer',
        headerName: 'Customer',
        flex: 1.2,
        minWidth: 145,
        sortable: false,
        renderCell: ({ row }) => {
          const customerName = [row.User?.firstName, row.User?.lastName].filter(Boolean).join(' ')
            || row.shippingAddressSnapshot?.fullName
            || 'Guest / unavailable';
          const customerEmail = row.User?.email || 'No email available';

          return (
            <Box sx={{ py: 1 }}>
              <Typography variant="body2" fontWeight={600} noWrap>
                {customerName}
              </Typography>
              {/* <Typography variant="caption" color="text.secondary" noWrap>
                {customerEmail}
              </Typography> */}
            </Box>
          );
        },
      },
      {
        field: 'total',
        headerName: 'Total',
        width: 104,
        renderCell: ({ value }) => formatPrice(value || 0),
      },
      {
        field: 'payment',
        headerName: 'Payment',
        width: 160,
        sortable: false,
        renderCell: ({ row }) => {
          const paymentStatus = row.Payment?.status || 'pending';
          const provider = row.Payment?.provider || 'Not captured';

          return (
            <Stack spacing={0.5} sx={{ py: 1 }}>
              <Typography variant="caption" color="text.secondary" noWrap>
                {provider}
              </Typography>
              <Chip
                label={getOrderStatusLabel(paymentStatus)}
                size="small"
                variant="outlined"
                color={paymentStatus === 'completed' ? 'success' : paymentStatus === 'failed' ? 'error' : 'default'}
              />
            </Stack>
          );
        },
      },
      {
        field: 'status',
        headerName: 'Status',
        minWidth: isSmallScreen ? 110 : 183,
        flex: 1,
        renderCell: ({ row }) => {
          const statusOptions = getAllowedOrderStatuses(row.status).filter((statusOption) => statusOption !== 'refunded');
          const canChange = canUpdateStatus && statusOptions.length > 1;

          return canChange ? (
            <Select
              size="small"
              value={row.status}
              title={getOrderStatusLabel(row.status)}
              inputProps={{ 'aria-label': `Status for order ${row.orderNumber}` }}
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => handleQuickStatusUpdate(row, event.target.value)}
              disabled={actionLoadingId === `${row.id}:status`}
              sx={{
                width: '100%',
                minWidth: 0,
                height: 32,
                fontSize: '0.78rem',
                fontWeight: 700,
                borderRadius: 2,
                '& .MuiSelect-select': { py: 0.5 },
              }}
            >
              {statusOptions.map((statusOption) => (
                <MenuItem key={statusOption} value={statusOption}>
                  {getOrderStatusLabel(statusOption)}
                </MenuItem>
              ))}
            </Select>
          ) : (
            <Chip label={getOrderStatusLabel(row.status)} size="small" color={getOrderStatusColor(row.status)} />
          );
        },
      },
      {
        field: 'createdAt',
        headerName: 'Placed',
        width: 192,
        align: 'center',
        headerAlign: 'center',
        renderCell: ({ value }) => (
          <Typography variant="body2" noWrap sx={{ width: '100%', textAlign: 'center' }}>
            {formatDateTime(value)}
          </Typography>
        ),
      },
      {
        field: 'actions',
        headerName: isTabletScreen ? '' : 'Actions',
        width: isTabletScreen ? 54 : canUpdateStatus ? 158 : 74,
        sortable: false,
        renderCell: ({ row }) => {
          const paymentStatus = row.Payment?.status;
          const shippingStatus = row.orderShippingStatus || row.shipmentStatus || 'not_shipped';
          const codCollectedAmount = Number(
            row.Payment?.metadata?.codCollectedAmount
            || (row.paymentMethod === 'cod' && paymentStatus !== 'paid_cod' && Number(row.Payment?.amount || 0) < Number(row.total || 0)
              ? row.Payment?.amount
              : 0)
          );
          const codDueAmount = Math.max(Number(row.total || 0) - codCollectedAmount, 0);
          const canCollectCod = canUpdateStatus
            && row.paymentMethod === 'cod'
            && ['partially_delivered', 'delivered'].includes(shippingStatus)
            && ['pending_cod', 'pending', 'partially_refunded', 'refunded'].includes(paymentStatus || 'pending_cod')
            && codDueAmount > 0;

          return (
            <Stack
              direction="row"
              spacing={0.75}
              alignItems="center"
              onClick={(event) => event.stopPropagation()}
              sx={{ width: '100%' }}
            >
              <Tooltip title="Open order">
                <IconButton size="small" aria-label="Open order" onClick={() => navigate(`/admin/orders/${row.id}`, { state: { returnTo } })}>
                  <VisibilityIcon fontSize="small" />
                </IconButton>
              </Tooltip>
              {canCollectCod && !isTabletScreen && (
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<PaymentsOutlinedIcon />}
                  disabled={actionLoadingId === `${row.id}:cod`}
                  onClick={() => openCodCollectionDialog(row)}
                  sx={{ minWidth: 112, whiteSpace: 'nowrap' }}
                >
                  Collect COD
                </Button>
              )}
            </Stack>
          );
        },
      },
    ],
    [actionLoadingId, canUpdateStatus, formatPrice, isSmallScreen, isTabletScreen, navigate, returnTo]
  );

  const EmptyOrdersOverlay = () => (
    <Stack alignItems="center" justifyContent="center" spacing={1.5} sx={{ height: '100%', minHeight: 240, px: 3, textAlign: 'center' }}>
      <Box sx={{ width: 64, height: 64, borderRadius: '50%', bgcolor: 'action.hover', color: 'text.disabled', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <ReceiptLongOutlinedIcon />
      </Box>
      <Box>
        <Typography variant="h6" fontWeight={700}>
          {hasActiveFilters ? 'No orders match these filters' : 'No orders yet'}
        </Typography>
        <Typography color="text.secondary" sx={{ mt: 0.5, maxWidth: 360 }}>
          {hasActiveFilters
            ? 'Try clearing filters or changing your search to find more orders.'
            : 'Orders will appear here after customers complete checkout.'}
        </Typography>
      </Box>
      {hasActiveFilters ? (
        <Button
          variant="outlined"
          onClick={clearFilters}
        >
          Clear filters
        </Button>
      ) : (
        <Button variant="outlined" onClick={() => navigate('/products')}>
          View storefront
        </Button>
      )}
    </Stack>
  );

  return (
    <Box>
      <Typography variant="h5" component="h1" fontWeight={700} mb={3}>
        Orders
      </Typography>

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} useFlexGap flexWrap="wrap" mb={3}>
        <ClickableSummaryCard 
          label="Total Orders" 
          value={Math.max(0, total)}
          active={status === ''}
          onClick={() => updateQuery({ status: null, page: null })}
        />
        {summaryGroups.map((group) => (
          <ClickableSummaryCard 
            key={group.key} 
            label={group.label} 
            value={group.count} 
            tone={group.tone} 
            active={status && group.statuses && group.statuses.slice().sort().join(',') === status.split(',').sort().join(',')}
            onClick={() => updateQuery({ status: group.statuses?.join(','), page: null })}
          />
        ))}
        <SummaryCard label="Page Revenue" value={formatPrice(pageRevenue)} />
      </Stack>

      <Paper
        elevation={0}
        sx={{ p: 2, mb: 2, borderRadius: 3, border: '1px solid', borderColor: 'divider' }}
      >
        <Stack
          direction={{ xs: 'column', lg: 'row' }}
          spacing={2}
          alignItems={{ xs: 'stretch', lg: 'center' }}
          justifyContent="space-between"
        >
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} useFlexGap flexWrap="wrap">
            <TextField
              size="small"
              placeholder="Search order #, name, or email..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              sx={{ minWidth: { xs: 0, sm: 240 } }}
            />
            <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 160 } }}>
              <InputLabel>Status</InputLabel>
              <Select value={status} label="Status" onChange={(e) => updateQuery({ status: e.target.value, page: null })}>
                <MenuItem value="">All</MenuItem>
                {ORDER_STATUS_OPTIONS.map((statusOption) => (
                  <MenuItem key={statusOption} value={statusOption}>
                    {getOrderStatusLabel(statusOption)}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: { xs: 0, sm: 190 } }}>
              <InputLabel>Delivery status</InputLabel>
              <Select value={shippingStatus} label="Delivery status" onChange={(e) => updateQuery({ orderShippingStatus: e.target.value, page: null })}>
                <MenuItem value="">All delivery statuses</MenuItem>
                {['not_shipped', 'partially_shipped', 'shipped', 'out_for_delivery', 'partially_out_for_delivery', 'delivery_failed', 'partially_delivered', 'delivered', 'rto_initiated', 'partially_rto', 'rto'].map((value) => (
                  <MenuItem key={value} value={value}>{getShipmentStatusLabel(value)}</MenuItem>
                ))}
              </Select>
            </FormControl>
          </Stack>
          <Stack direction="row" spacing={1}>
            <Button
              variant="text"
              onClick={clearFilters}
              disabled={!searchInput && !status && !shippingStatus}
            >
              Clear filters
            </Button>
            <Button variant="outlined" startIcon={<DownloadIcon />} onClick={handleExportCSV} disabled={orders.length === 0}>
              Export CSV
            </Button>
          </Stack>
        </Stack>
        <Divider sx={{ my: 2 }} />
        <Typography variant="body2" color="text.secondary">
          Search by order number, customer name, or email. Use status filtering to quickly find orders that need action.
        </Typography>
      </Paper>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      <Box
        sx={{
          bgcolor: 'background.paper',
          borderRadius: 2,
          border: '1px solid',
          borderColor: 'divider',
          width: '100%',
          minWidth: 0,
        }}
      >
        <ResponsiveDataGrid
          rows={orders}
          columns={columns}
          requiredColumns={['orderNumber', 'actions']}
          columnVisibilityModel={{
            createdAt: !isCompactScreen,
            payment: !isTabletScreen,
            customer: !hideCustomerColumn,
            total: !isSmallScreen,
          }}
          rowCount={total}
          loading={loading}
          paginationMode="server"
          paginationModel={paginationModel}
          onPaginationModelChange={setPaginationModel}
          pageSizeOptions={[10, 20, 50]}
          disableRowSelectionOnClick
          autoHeight
          slots={{ noRowsOverlay: EmptyOrdersOverlay }}
          slotProps={{ loadingOverlay: { variant: orders.length ? 'linear-progress' : 'circular-progress', noRowsVariant: 'circular-progress' } }}
          onRowClick={(params) => navigate(`/admin/orders/${params.id}`, { state: { returnTo } })}
          sx={{
            border: 0,
            '& .MuiDataGrid-columnHeaders': {
              bgcolor: 'background.paper',
              borderBottom: '1px solid',
              borderColor: 'divider',
            },
            '& .MuiDataGrid-columnHeaderTitle': {
              fontWeight: 700,
            },
            '& .MuiDataGrid-cell': {
              display: 'flex',
              alignItems: 'center',
              py: 1,
              outline: 'none !important',
            },
            '& .MuiDataGrid-row': {
              cursor: 'pointer',
            },
            '& .MuiDataGrid-row:hover': {
              bgcolor: 'action.hover',
            },
            '& .MuiDataGrid-overlayWrapper': {
              minHeight: orders.length ? 0 : 260,
            },
          }}
        />
      </Box>

      <Dialog
        open={Boolean(cancellationOrder)}
        onClose={() => !actionLoadingId && setCancellationOrder(null)}
        aria-labelledby="cancel-order-title"
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle id="cancel-order-title">Cancel order {cancellationOrder?.orderNumber}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            label="Cancellation reason"
            value={cancellationReason}
            onChange={(event) => setCancellationReason(event.target.value)}
            helperText="The customer will see this on their order."
            inputProps={{ maxLength: 500 }}
            minRows={2}
            multiline
            fullWidth
            required
            disabled={Boolean(actionLoadingId)}
            sx={{ mt: 1 }}
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCancellationOrder(null)} disabled={Boolean(actionLoadingId)}>
            Keep order
          </Button>
          <Button variant="contained" color="error" onClick={handleCancelOrder} disabled={Boolean(actionLoadingId) || !cancellationReason.trim()}>
            {actionLoadingId ? 'Cancelling…' : 'Cancel order'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(codCollectionOrder)}
        onClose={() => !actionLoadingId && closeCodCollectionDialog()}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Collect COD Payment</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Box>
              <Typography variant="caption" color="text.secondary">
                {codCollectionOrder?.orderNumber || 'Order'}
              </Typography>
              <Typography variant="subtitle1" fontWeight={800}>
                Pending balance:{' '}
                {formatPrice(
                  Math.max(
                    Number(codCollectionOrder?.total || 0)
                      - Number(codCollectionOrder?.Payment?.metadata?.codCollectedAmount || 0),
                    0
                  )
                )}
              </Typography>
            </Box>
            <TextField
              autoFocus
              label="Amount collected"
              type="number"
              value={codCollectionAmount}
              onChange={(event) => setCodCollectionAmount(event.target.value)}
              inputProps={{
                min: 0,
                max: Math.max(
                  Number(codCollectionOrder?.total || 0)
                    - Number(codCollectionOrder?.Payment?.metadata?.codCollectedAmount || 0),
                  0
                ),
                step: '0.01',
              }}
              helperText="Enter the amount received from the customer."
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeCodCollectionDialog} disabled={Boolean(actionLoadingId)}>
            Cancel
          </Button>
          <Button variant="contained" onClick={handleConfirmCodPayment} disabled={Boolean(actionLoadingId)}>
            {actionLoadingId ? 'Saving…' : 'Record Payment'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default OrdersManagePage;
