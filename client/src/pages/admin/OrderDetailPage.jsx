import { getOrderPaymentMethodLabel } from '../../components/orders/order-detail/orderDetailUtils';
import GiftCardBreakdown from '../../components/gift-cards/GiftCardBreakdown';
import { getProductById } from '../../services/productService';
import { getFulfillmentProgress, getOrderDataWarnings, isOrderShippingRequired, isShippingItem } from '../../utils/orderFulfillment';
import { useEffect, useMemo, useRef, useState } from 'react';
import DownloadRefundReview from '../../components/admin/DownloadRefundReview';
import DownloadDelivery from '../../components/admin/DownloadDelivery';
import DownloadDisputes from '../../components/admin/DownloadDisputes';
import StaffAssignment from '../../components/admin/StaffAssignment';
import {
  Alert,
  Badge,
  Box,
  Button,
  Chip,
  CircularProgress,
  Checkbox,
  Divider,
  FormControl,
  FormControlLabel,
  Grid,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';
import { Link as RouterLink, useLocation, useParams, useNavigate } from 'react-router-dom';
import PrintIcon from '@mui/icons-material/Print';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import PaymentIcon from '@mui/icons-material/Payment';
import SwapHorizIcon from '@mui/icons-material/SwapHoriz';
import NoteAddIcon from '@mui/icons-material/NoteAdd';
import PersonIcon from '@mui/icons-material/Person';
import SmartToyIcon from '@mui/icons-material/SmartToy';
import AdminPanelSettingsIcon from '@mui/icons-material/AdminPanelSettings';
import SendIcon from '@mui/icons-material/Send';
import HistoryIcon from '@mui/icons-material/History';
import CloseIcon from '@mui/icons-material/Close';
import EditIcon from '@mui/icons-material/Edit';
import { useCurrency, useFeature } from '../../hooks/useSettings';
import { PAYMENT_SETTLED_STATUSES } from '../../utils/constants';
import ShipmentTrackingTimeline from '../../components/orders/order-detail/ShipmentTrackingTimeline';
import { getProductImageUrl, getTaxRows } from '../../components/orders/order-detail/orderDetailUtils';
import { getOrderCancellationReason } from '../../utils/orderHelpers';
import OrderItemVariantLabel from '../../components/orders/order-detail/OrderItemVariantLabel';
import { formatDateOnly, formatDateTime } from '../../utils/dates';
import { getOrderById, updateOrderStatus, updateOrderContactEmail, updateOrderDetails, createFulfillment, updateFulfillmentStatus, updateShipment, retryShippingOperation, confirmCodPayment, getShippingProviders, addOrderNote, updateReturnStatus, processRefund } from '../../services/adminService';
import { getSettingsGroup } from '../../services/settingsService';
import { useNotification } from '../../context/NotificationContext';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
} from '@mui/material';
import AppliedDiscountsSummary from '../../components/orders/AppliedDiscountsSummary';
import { confirmBankOfferReviewRefund } from '../../services/paymentService';
import { useAuth } from '../../hooks/useAuth';
import { PERMISSIONS } from '../../utils/permissions';
import { onImageError, PLACEHOLDER_PRODUCT } from '../../utils/media';
import { getApiErrorMessage } from '../../utils/apiErrors';
import {
  getOrderProgressSteps,
  getOrderStatusColor,
  getOrderStatusLabel,
  getShipmentStatusLabel,
  getShipmentStatusColor,
  getPaymentStatusLabel,
  getPaymentStatusColor,
} from '../../utils/orderWorkflow';
import { useOrderStatusTransitions } from '../../hooks/useOrderStatusTransitions';

// ─── Order History helpers ──────────────────────────────────────────────────

function ReplacementReview({ order, items, formatPrice, onClose }) {
  const [rows, setRows] = useState(null);

  useEffect(() => {
    let active = true;
    const requests = new Map();
    Promise.all(items.map(async (item) => {
      try {
        if (!requests.has(item.productId)) requests.set(item.productId, getProductById(item.productId));
        const { data: product } = await requests.get(item.productId);
        const variant = item.variantId ? product.variants?.find(entry => entry.id === item.variantId) : null;
        const selection = item.variantId ? variant : product;
        const price = Number(selection?.effectivePrice ?? selection?.price);
        const stock = variant ? variant.stockQty : product.quantity;
        const reserved = variant ? variant.reservedQty : product.reservedQty;
        const available = stock == null || product.type === 'combo' ? null : Math.max(0, Number(stock) - Number(reserved ?? 0));
        const offered = product.status === 'published' && product.isEnabled !== false
          && (item.variantId ? Boolean(variant && variant.isActive !== false) : product.type !== 'variable');
        return { item, price: price > 0 ? price : null, available, offered };
      } catch {
        return { item, unavailable: true };
      }
    })).then(result => { if (active) setRows(result); });
    return () => { active = false; };
  }, [items]);

  const address = order.shippingAddressSnapshot;
  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>Review replacement for {order.orderNumber}</DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Typography variant="body2">Customer: {address?.email || order.User?.email || 'No email available'}</Typography>
          <Alert severity="info">Prices and stock are for review. Checkout must recalculate taxes and delivery and confirm availability.</Alert>
          {!rows ? <CircularProgress size={24} aria-label="Checking replacement items" /> : (
            <>
              {rows.length === 0 && <Typography>No items to replace.</Typography>}
              {rows.map(({ item, unavailable, offered, price, available }) => (
                <Box key={item.id}>
                  <Typography fontWeight={600}>{item.snapshotName} × {item.quantity}</Typography>
                  <Typography variant="body2" color="text.secondary">
                    {unavailable ? 'Could not load current product details' : [
                      offered ? null : 'Unavailable for purchase',
                      price == null ? 'Price unavailable' : `${formatPrice(price)} each`,
                      available == null ? 'Stock requires confirmation' : `${available} available`,
                      available != null && available < item.quantity ? 'Insufficient stock' : null,
                    ].filter(Boolean).join(' · ')}
                  </Typography>
                </Box>
              ))}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions><Button onClick={onClose}>Close</Button></DialogActions>
    </Dialog>
  );
}

const EVENT_META = {
  order_edited:    { icon: EditIcon,                color: '#14b8a6', label: 'Order Edited' },
  order_placed:    { icon: ShoppingCartIcon,        color: '#6366f1', label: 'Order Placed' },
  status_changed:  { icon: SwapHorizIcon,           color: '#0ea5e9', label: 'Status Changed' },
  admin_note:      { icon: NoteAddIcon,             color: '#f59e0b', label: 'Admin Note' },
  payment:         { icon: PaymentIcon,             color: '#10b981', label: 'Payment' },
  shipment:        { icon: LocalShippingIcon,       color: '#8b5cf6', label: 'Shipment' },
  return:          { icon: SwapHorizIcon,           color: '#ef4444', label: 'Return' },
  refund:          { icon: PaymentIcon,             color: '#f97316', label: 'Refund' },
};

const getEventMeta = (eventType = '') => {
  const key = Object.keys(EVENT_META).find((k) => eventType.startsWith(k));
  return EVENT_META[key] || { icon: HistoryIcon, color: '#6b7280', label: eventType };
};

const ACTOR_META = {
  system:   { icon: SmartToyIcon,              label: 'System',  bg: '#1e293b', fg: '#94a3b8' },
  admin:    { icon: AdminPanelSettingsIcon,    label: 'Admin',   bg: '#1e3a5f', fg: '#60a5fa' },
  customer: { icon: PersonIcon,               label: 'Customer',bg: '#1a2e1a', fg: '#4ade80' },
};

const getActorMeta = (actorType = 'system') => ACTOR_META[actorType] || ACTOR_META.system;

const HistoryEventRow = ({ event, isLast }) => {
  const meta = getEventMeta(event.eventType);
  const actorMeta = getActorMeta(event.actorType);
  const Icon = meta.icon;
  const ActorIcon = actorMeta.icon;

  return (
    <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start' }}>
      {/* Left: icon column with connecting line */}
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0, pt: 0.25 }}>
        <Box
          sx={{
            width: 36,
            height: 36,
            borderRadius: '50%',
            bgcolor: `${meta.color}18`,
            border: `2px solid ${meta.color}44`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          <Icon sx={{ fontSize: 16, color: meta.color }} />
        </Box>
        {!isLast && (
          <Box sx={{ width: '2px', flexGrow: 1, minHeight: 24, mt: 0.5, bgcolor: 'divider' }} />
        )}
      </Box>

      {/* Right: content */}
      <Box sx={{ pb: isLast ? 0 : 2.5, flexGrow: 1, minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.5 }}>
          <Typography variant="body2" fontWeight={700} sx={{ color: meta.color }}>
            {meta.label}
          </Typography>
          <Tooltip title={`Actor type: ${event.actorType || 'system'}`}>
            <Box
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.4,
                px: 0.75,
                py: 0.2,
                borderRadius: 1,
                bgcolor: actorMeta.bg,
                border: `1px solid ${actorMeta.fg}33`,
                cursor: 'default',
              }}
            >
              <ActorIcon sx={{ fontSize: 11, color: actorMeta.fg }} />
              <Typography variant="caption" sx={{ fontSize: '0.65rem', color: actorMeta.fg, fontWeight: 600, lineHeight: 1 }}>
                {event.actor ? `${event.actor.firstName || ''} ${event.actor.lastName || ''}`.trim() || actorMeta.label : actorMeta.label}
              </Typography>
            </Box>
          </Tooltip>
          <Typography variant="caption" color="text.disabled" sx={{ ml: 'auto', whiteSpace: 'nowrap' }}>
            {formatDateTime(event.createdAt)}
          </Typography>
        </Box>
        <Typography
          variant="body2"
          color={event.eventType === 'admin_note' ? 'text.primary' : 'text.secondary'}
          sx={{
            ...(event.eventType === 'admin_note' && {
              p: 1.25,
              bgcolor: 'action.hover',
              borderRadius: 1.5,
              border: '1px solid',
              borderColor: 'divider',
              fontStyle: 'italic',
            }),
          }}
        >
          {event.description}
        </Typography>
      </Box>
    </Box>
  );
};

const OrderHistorySection = ({ history = [], onAddNote, addingNote, inDialog = false }) => {
  const [note, setNote] = useState('');
  const textRef = useRef(null);

  const sorted = useMemo(
    () => [...history].sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)),
    [history]
  );

  const handleSubmit = async () => {
    const trimmed = note.trim();
    if (!trimmed) return;
    const ok = await onAddNote(trimmed);
    if (ok) {
      setNote('');
      textRef.current?.blur();
    }
  };

  const handleKey = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) handleSubmit();
  };

  return (
    <Paper
      elevation={0}
      sx={{
        p: 3,
        borderRadius: inDialog ? 0 : 3,
        border: inDialog ? 0 : '1px solid',
        borderColor: 'divider',
        mt: inDialog ? 0 : 3,
      }}
    >
      {!inDialog && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2.5 }}>
          <HistoryIcon sx={{ color: 'text.secondary', fontSize: 20 }} />
          <Typography variant="h6" fontWeight={700}>
            Order History
          </Typography>
          <Chip
            label={history.length}
            size="small"
            sx={{ ml: 0.5, height: 20, fontSize: '0.7rem', bgcolor: 'action.selected' }}
          />
        </Box>
      )}

      {/* Add note input */}
      <Box sx={{ mb: 3 }}>
        <Stack spacing={1} alignItems="flex-end">
          <TextField
            inputRef={textRef}
            fullWidth
            multiline
            minRows={2}
            maxRows={5}
            size="small"
            placeholder="Add an internal note... (Ctrl+Enter to submit)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={handleKey}
            disabled={addingNote}
          />
          <Button
            size="small"
            variant="contained"
            onClick={handleSubmit}
            disabled={addingNote || !note.trim()}
            startIcon={addingNote ? <CircularProgress size={14} color="inherit" /> : <SendIcon />}
            sx={{ minWidth: 112 }}
          >
            {addingNote ? 'Saving...' : 'Add Note'}
          </Button>
        </Stack>
      </Box>

      <Divider sx={{ mb: 2.5 }} />

      {/* Timeline */}
      {sorted.length === 0 ? (
        <Typography variant="body2" color="text.secondary">
          No history events recorded yet.
        </Typography>
      ) : (
        <Stack spacing={0}>
          {sorted.map((event, idx) => (
            <HistoryEventRow key={event.id} event={event} isLast={idx === sorted.length - 1} />
          ))}
        </Stack>
      )}
    </Paper>
  );
};

// ─── Page components ─────────────────────────────────────────────────────────

const DetailCard = ({ title, children, sx = {} }) => (
  <Paper
    elevation={0}
    sx={{ p: 3, minWidth: 0, overflowWrap: 'anywhere', borderRadius: 3, border: '1px solid', borderColor: 'divider', ...sx }}
  >
    <Typography variant="h6" fontWeight={700} mb={2}>
      {title}
    </Typography>
    {children}
  </Paper>
);

const MetricCard = ({ label, value, accent = 'text.primary' }) => (
  <Paper
    elevation={0}
    sx={{
      p: 2,
      borderRadius: 3,
      border: '1px solid',
      borderColor: 'divider',
      minWidth: 160,
      flex: '1 1 0',
    }}
  >
    <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
      {label}
    </Typography>
    <Typography variant="h6" fontWeight={700} color={accent}>
      {value}
    </Typography>
  </Paper>
);

const ProgressEntry = ({ label, status, occurredAt, last }) => {
  const done = status === 'completed';
  const active = status === 'active';
  const terminal = status === 'terminal';

  return (
    <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'center', pt: 0.25 }}>
        <Box
          sx={{
            width: 18,
            height: 18,
            borderRadius: '50%',
            border: '2px solid',
            borderColor: done ? 'success.main' : active ? 'primary.main' : terminal ? 'text.secondary' : 'divider',
            bgcolor: done ? 'success.main' : active ? 'primary.main' : terminal ? 'text.secondary' : 'background.paper',
          }}
        />
        {!last && (
          <Box sx={{ width: '2px', minHeight: 28, mt: 0.5, bgcolor: done ? 'success.light' : 'divider' }} />
        )}
      </Box>
      <Box sx={{ pb: last ? 0 : 1.5 }}>
        <Typography variant="body2" fontWeight={done || active || terminal ? 700 : 500} color={done || active || terminal ? 'text.primary' : 'text.secondary'}>
          {label}
        </Typography>
        {occurredAt && (
          <Typography variant="caption" color="text.secondary">
            {formatDateTime(occurredAt)}
          </Typography>
        )}
      </Box>
    </Box>
  );
};


const getDeliveredItemsAmount = (items = [], fulfillments = []) => {
  const deliveredByItem = fulfillments
    .filter((fulfillment) => fulfillment.status === 'delivered')
    .flatMap((fulfillment) => fulfillment.items || [])
    .reduce((map, item) => {
      const orderItemId = item.orderItemId || item.orderItem?.id;
      if (!orderItemId) return map;
      map[orderItemId] = (map[orderItemId] || 0) + Number(item.quantity || 0);
      return map;
    }, {});

  return items.reduce((sum, item) => {
    const orderedQty = Number(item.quantity || 0);
    if (orderedQty <= 0) return sum;
    const deliveredQty = Math.min(Number(deliveredByItem[item.id] || 0), orderedQty);
    return sum + (Number(item.total || 0) * (deliveredQty / orderedQty));
  }, 0);
};

const getDispatchedQuantity = (item = {}) => {
  const shipmentQty = (item.shipmentItems || []).filter((row) => row.shipment?.status !== 'cancelled').reduce((sum, shipmentItem) => sum + Number(shipmentItem.quantity || 0), 0);
  const fulfillmentQty = (item.fulfillmentItems || []).filter((row) => row.fulfillment?.status !== 'cancelled').reduce((sum, fulfillmentItem) => sum + Number(fulfillmentItem.quantity || 0), 0);
  return Math.max(shipmentQty, fulfillmentQty);
};

const FULFILLMENT_STATUS_LABELS = {
  created: 'Created',
  packed: 'Packed',
  shipped: 'Shipped',
  in_transit: 'In Transit',
  out_for_delivery: 'Out for Delivery',
  delivered: 'Delivered',
  delivery_failed: 'Delivery Failed',
  rto_initiated: 'RTO Initiated',
  rto_in_transit: 'RTO In Transit',
  rto: 'RTO',
};

const FULFILLMENT_STATUS_TRANSITIONS = {
  created: ['packed'],
  packed: ['shipped'],
  shipped: ['in_transit', 'out_for_delivery'],
  in_transit: ['out_for_delivery'],
  out_for_delivery: ['delivered', 'delivery_failed'],
  delivery_failed: ['out_for_delivery', 'rto_initiated'],
  rto_initiated: ['rto_in_transit'],
  rto_in_transit: ['rto'],
  delivered: [],
  rto: [],
};

const getFulfillmentStatusOptions = (currentStatus) => [
  currentStatus === 'pending' ? 'created' : currentStatus,
  ...(FULFILLMENT_STATUS_TRANSITIONS[currentStatus === 'pending' ? 'created' : currentStatus] || []),
].filter(Boolean);

const RETURN_STATUS_TRANSITIONS = {
  return_requested: ['return_approved', 'return_rejected'],
  return_approved: ['pickup_scheduled'],
  pickup_scheduled: ['pickup_completed'],
  pickup_completed: ['return_completed'],
  return_completed: [],
  replacement_requested: ['replacement_approved', 'replacement_rejected'],
  replacement_approved: ['replacement_processing'],
  replacement_processing: ['replacement_shipped'],
  replacement_shipped: ['replacement_delivered'],
  replacement_delivered: ['replacement_completed'],
  replacement_completed: [],
  return_rejected: [],
  replacement_rejected: [],
};

const RETURN_STATUS_LABELS = {
  requested: 'Requested',
  approved: 'Approved',
  rejected: 'Rejected',
  scheduled: 'Pickup scheduled',
  picked_up: 'Pickup completed',
  returned: 'Return completed',
  processing: 'Processing',
  shipped: 'Shipped',
  delivered: 'Delivered',
  completed: 'Completed',
  return_requested: 'Return requested',
  return_approved: 'Return approved',
  return_rejected: 'Return rejected',
  pickup_scheduled: 'Pickup scheduled',
  pickup_completed: 'Pickup completed',
  return_completed: 'Return completed',
  replacement_requested: 'Replacement requested',
  replacement_approved: 'Replacement approved',
  replacement_rejected: 'Replacement rejected',
  replacement_processing: 'Replacement processing',
  replacement_shipped: 'Replacement shipped',
  replacement_delivered: 'Replacement delivered',
  replacement_completed: 'Replacement completed',
};

const normalizeReturnRequestStatus = (status, type = 'return') => {
  if (RETURN_STATUS_TRANSITIONS[status] || RETURN_STATUS_LABELS[status]) {
    if (!['requested', 'approved', 'rejected', 'scheduled', 'picked_up', 'returned', 'processing', 'shipped', 'delivered', 'completed'].includes(status)) {
      return status;
    }
  }
  const prefix = type === 'replacement' ? 'replacement' : 'return';
  const legacyMap = {
    requested: `${prefix}_requested`,
    approved: `${prefix}_approved`,
    rejected: `${prefix}_rejected`,
    scheduled: 'pickup_scheduled',
    picked_up: 'pickup_completed',
    returned: 'return_completed',
    processing: 'replacement_processing',
    shipped: 'replacement_shipped',
    delivered: 'replacement_delivered',
    completed: type === 'replacement' ? 'replacement_completed' : 'return_completed',
  };
  return legacyMap[status] || status;
};

const getReturnRequestAmount = (request = {}) => (
  request.items?.reduce((sum, item) => {
    const orderItem = item.orderItem || {};
    const orderedQty = Number(orderItem.quantity || 1);
    const itemTotal = Number(orderItem.total || 0);
    return sum + (orderedQty > 0 ? itemTotal * (Number(item.quantity || 0) / orderedQty) : 0);
  }, 0) || 0
);

const getRefundedAmountForReturnRequest = (order = {}, returnId) => (
  (order.refunds || order.Refunds || [])
    .filter((refund) => refund.returnId === returnId && ['refunded', 'partially_refunded'].includes(refund.status))
    .reduce((sum, refund) => sum + Number(refund.amount || 0), 0)
);

const hasPendingRefundForReturnRequest = (order = {}, returnId) => (
  (order.refunds || order.Refunds || []).some((refund) => refund.returnId === returnId && ['refund_initiated', 'refund_processing'].includes(refund.status))
);

const getOpenRefunds = (order = {}) => (
  (order.refunds || order.Refunds || []).filter((refund) => ['refund_initiated', 'refund_processing'].includes(refund.status))
);

const hasFullRefundForReturnRequest = (order = {}, request = {}) => {
  const refunds = (order.refunds || order.Refunds || [])
    .filter((refund) => refund.returnId === request.id && ['refunded', 'partially_refunded'].includes(refund.status));
  if (refunds.some((refund) => refund.status === 'refunded')) return true;
  const requestAmount = getReturnRequestAmount(request);
  if (requestAmount <= 0) return false;
  const refundedAmount = refunds.reduce((sum, refund) => sum + Number(refund.amount || 0), 0);
  return refundedAmount >= requestAmount;
};

const formatCourierEstimate = (parcel, snapshot) => {
  // Only carrier-provided per-parcel estimates (live serviceability: courier +
  // transit days) count as reliable. Merchant rule days and order-level fallbacks
  // are not shown here; without carrier data the UI must say pending rather than
  // fabricate a date or present a merchant estimate as a courier promise.
  // Transit days are shown as-is; never converted to an arrival date.
  const source = parcel?.estimatedDeliveryDays != null || parcel?.courierName || parcel?.courierCompanyId
    ? parcel
    : null;
  if (!source) return null;
  const days = source.estimatedDeliveryDays;
  const courierName = source.courierName || snapshot?.providerName || '';
  if (days == null || days === '') return null;
  const daysLabel = String(days).includes('day') ? String(days) : `${days} days`;
  return courierName ? `${daysLabel} via ${courierName}` : daysLabel;
};

const FulfillmentDialog = ({ open, onClose, orderItems, orderDate, order, onSave, loading, notify, addressError }) => {
  const [trackingNumber, setTrackingNumber] = useState('');
  const [trackingUrl, setTrackingUrl] = useState('');
  const [courier, setCourier] = useState('');
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [notes, setNotes] = useState('');
  const [status, setStatus] = useState('created');
  const [items, setItems] = useState({});
  const [providers, setProviders] = useState([]);
  const [providerId, setProviderId] = useState('');
  const [packageMode, setPackageMode] = useState('planned');
  const [plannedParcelId, setPlannedParcelId] = useState('');
  const [manualPackage, setManualPackage] = useState({ packageName: '', lengthCm: '', breadthCm: '', heightCm: '', actualWeightGrams: '' });
  const [weightConfirmed, setWeightConfirmed] = useState(false);
  const [savedBoxes, setSavedBoxes] = useState([]);
  const parcelPlan = Array.isArray(order?.shippingSnapshot?.parcelPlan) ? order.shippingSnapshot.parcelPlan : [];
  const bookedParcelIds = (order?.fulfillments || []).flatMap((fulfillment) => fulfillment.shipments || []).filter((shipment) => shipment.status !== 'cancelled').map((shipment) => shipment.plannedParcelId).filter(Boolean);
  const setParcelItems = (parcel) => {
    const nextItems = {};
    const contents = new Map();
    for (const parcelItem of parcel?.items || []) {
      const key = `${parcelItem.productId}:${parcelItem.variantId || ''}`;
      contents.set(key, (contents.get(key) || 0) + Number(parcelItem.quantity));
    }
    for (const oi of orderItems) {
      const key = `${oi.productId}:${oi.variantId || ''}`;
      const plannedQuantity = contents.get(key) || 0;
      const remainingQuantity = Math.max(0, Number(oi.quantity) - getDispatchedQuantity(oi));
      const quantity = Math.min(plannedQuantity, remainingQuantity);
      nextItems[oi.id] = quantity;
      contents.set(key, Math.max(0, plannedQuantity - quantity));
    }
    setItems(nextItems);
  };
  const minExpectedDate = normalizeDateInputValue(orderDate);

  useEffect(() => {
    if (open) {
      const initialItems = {};
      orderItems.forEach(oi => {
        const shipped = getDispatchedQuantity(oi);
        const remaining = oi.quantity - shipped;
        if (remaining > 0) initialItems[oi.id] = remaining;
      });
      const nextParcel = parcelPlan.find((parcel) => !bookedParcelIds.includes(parcel.parcelId));
      setPlannedParcelId(nextParcel?.parcelId || '');
      setPackageMode(nextParcel ? 'planned' : parcelPlan.length > 0 ? 'manual' : 'planned');
      if (nextParcel) {
        setParcelItems(nextParcel);
        // Dimensions are a starting point only. The packed scale weight is
        // never pre-filled from the checkout estimate: staff must weigh the
        // finished parcel and confirm the reading below.
        setManualPackage({
          packageName: nextParcel.packageName || '',
          lengthCm: String(nextParcel.lengthCm || ''),
          breadthCm: String(nextParcel.breadthCm || ''),
          heightCm: String(nextParcel.heightCm || ''),
          actualWeightGrams: '',
        });
        setWeightConfirmed(false);
      } else {
        setItems(initialItems);
        setManualPackage({ packageName: '', lengthCm: '', breadthCm: '', heightCm: '', actualWeightGrams: '' });
        setWeightConfirmed(false);
      }
      setTrackingNumber('');
      setTrackingUrl('');
      setCourier('');
      setExpectedDeliveryDate('');
      setNotes('');
      setStatus('created');
      getSettingsGroup('shipping')
        .then((res) => {
          setSavedBoxes(Array.isArray(res?.packageProfiles) ? res.packageProfiles.filter((p) => p.enabled !== false) : []);
        })
        .catch(() => {});

      getShippingProviders()
        .then(res => {
            const active = res.data?.data?.filter(p => p.enabled) || [];
            setProviders(active);
            const eligible = active.filter((provider) => (
              (order?.paymentMethod !== 'cod' || provider.supportsCod !== false)
              && (!provider.maxWeightKg || !nextParcel?.actualWeightGrams || Number(nextParcel.actualWeightGrams) <= Number(provider.maxWeightKg) * 1000)
            ));
            const quotedCode = order?.shippingSnapshot?.provider;
            const matchedQuoted = eligible.find(p => p.code === quotedCode || p.id === quotedCode);
            const defaultProv = eligible.find(p => p.isDefault);
            if (matchedQuoted) {
              setProviderId(matchedQuoted.id);
            } else if (defaultProv) {
              setProviderId(defaultProv.id);
            } else if (eligible.length === 1) {
              setProviderId(eligible[0].id);
            } else if (eligible.length > 0) {
              setProviderId(eligible[0].id);
            } else {
              setProviderId('manual');
            }
        })
        .catch(err => {
            console.error(err);
            setProviderId('manual');
        });
    }
  }, [open, orderItems, order]);

  const handleQtyChange = (id, val, max) => {
    const qty = Math.min(max, Math.max(0, parseInt(val) || 0));
    if (qty !== items[id]) setWeightConfirmed(false);
    setItems(prev => ({ ...prev, [id]: qty }));
  };

  const selectedProvider = providers.find(p => p.id === providerId || p.code === providerId);
  // Reuse existing provider metadata: code 'manual' means staff-fulfilled.
  // Every other enabled provider is API-integrated and assigns the AWB itself.
  const isManualProvider = providerId === 'manual' || selectedProvider?.code === 'manual';
  const isApiProvider = !isManualProvider;
  const selectedPlannedParcel = parcelPlan.find((parcel) => parcel.parcelId === plannedParcelId);
  const usesPlannedPackage = packageMode === 'planned' && Boolean(selectedPlannedParcel);
  const courierEstimate = formatCourierEstimate(selectedPlannedParcel, order?.shippingSnapshot);
  const MANUAL_CREATION_STATUSES = ['created', 'packed'];

  const handleProviderChange = (nextProviderId) => {
    // Switching modes must not carry hidden tracking/date/status values forward.
    // Parcel measurements (manualPackage) and item quantities (items) are preserved.
    setProviderId(nextProviderId);
    setTrackingNumber('');
    setTrackingUrl('');
    setCourier('');
    setExpectedDeliveryDate('');
    setStatus('created');
  };

  const handleSubmit = () => {
    if (loading) return;
    if (isManualProvider && expectedDeliveryDate && minExpectedDate && expectedDeliveryDate < minExpectedDate) {
      notify(`Expected delivery date cannot be before ${formatDateOnly(minExpectedDate)}.`, 'error');
      return;
    }
    if (isManualProvider && trackingUrl && !/^https?:\/\/.+/i.test(trackingUrl.trim())) {
      notify('Tracking URL must start with http:// or https://, or leave it empty.', 'error');
      return;
    }
    if (isManualProvider && !MANUAL_CREATION_STATUSES.includes(status)) {
      notify('Manual shipments can only be created as Created or Packed.', 'error');
      return;
    }
    const shipmentItems = Object.entries(items)
      .filter(([, qty]) => qty > 0)
      .map(([orderItemId, quantity]) => ({ orderItemId, quantity }));

    if (shipmentItems.length === 0) return;
    const hasShippableProducts = shipmentItems.some(({ orderItemId }) => {
      const oi = orderItems.find(o => o.id === orderItemId);
      return oi && oi.product?.requiresShipping !== false;
    });

    if (hasShippableProducts && (
      ['lengthCm', 'breadthCm', 'heightCm'].some((key) => !Number.isFinite(Number(manualPackage[key])) || Number(manualPackage[key]) <= 0.5) ||
      !Number.isFinite(Number(manualPackage.actualWeightGrams)) || Number(manualPackage.actualWeightGrams) <= 0
    )) {
      notify('Enter confirmed parcel outside dimensions and the packed scale weight before booking.', 'error');
      return;
    }
    if (hasShippableProducts && !weightConfirmed) {
      notify('Weigh the finished parcel on a scale and tick the scale-weight confirmation before booking.', 'error');
      return;
    }
    const finalProviderId = selectedProvider ? selectedProvider.id : providerId === 'manual' ? 'manual' : providerId;
    onSave({
      notes,
      // API-integrated couriers assign the AWB, courier and label during booking.
      // Never submit staff-entered tracking/date/courier/status for them, even if
      // stale values linger in hidden inputs from the manual mode.
      ...(isManualProvider
        ? {
          trackingNumber: trackingNumber.trim() || null,
          trackingUrl: trackingUrl.trim() || null,
          courier: courier.trim() || null,
          expectedDeliveryDate: expectedDeliveryDate || null,
          status,
        }
        : { status: 'created' }),
      providerId: finalProviderId,
      ...(plannedParcelId ? { plannedParcelId } : {}),
      manualPackage: hasShippableProducts ? {
        packageName: manualPackage.packageName?.trim() || (selectedPlannedParcel?.packageName || 'Measured package'),
        lengthCm: Number(manualPackage.lengthCm),
        breadthCm: Number(manualPackage.breadthCm),
        heightCm: Number(manualPackage.heightCm),
        actualWeightGrams: Number(manualPackage.actualWeightGrams),
        weightConfirmed: true,
      } : null,
      items: shipmentItems,
    });
  };

  const handleDialogClose = () => {
    if (loading) return;
    onClose();
  };

  return (
    <Dialog open={open} onClose={handleDialogClose} fullWidth maxWidth="sm">
      <DialogTitle component="div">Create Shipment</DialogTitle>
      <DialogContent dividers>
        {addressError && <Alert severity="error" sx={{ mb: 2 }}>{addressError}</Alert>}
        {loading && (
          <Alert severity="info" sx={{ mb: 2 }}>
            Booking courier{selectedProvider ? ` with ${selectedProvider.name}` : ''} — do not close or submit again.
          </Alert>
        )}
        <Stack spacing={2} sx={{ mb: 3 }}>
          <TextField
            select
            label="Shipping Provider"
            fullWidth
            size="small"
            value={providerId}
            disabled={loading}
            onChange={(e) => {
              handleProviderChange(e.target.value);
            }}
          >
            {providers.map(p => {
              const overweight = Boolean(selectedPlannedParcel?.actualWeightGrams && p.maxWeightKg && Number(selectedPlannedParcel.actualWeightGrams) > Number(p.maxWeightKg) * 1000);
              const unsupportedCod = order?.paymentMethod === 'cod' && p.supportsCod === false;
              return <MenuItem key={p.id} value={p.id} disabled={overweight || unsupportedCod}>
                {p.name} ({p.code}){p.isDefault ? ' — Default' : ''}
                {overweight ? ' — exceeds package weight limit' : unsupportedCod ? ' — COD unavailable' : ''}
              </MenuItem>;
            })}
            {!providers.some(p => p.code === 'manual') && (
              <MenuItem value="manual">Manual / Own Delivery</MenuItem>
            )}
          </TextField>
          {isApiProvider ? (
            <Box sx={{ p: 2, bgcolor: 'action.hover', borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                Estimated delivery
              </Typography>
              <Typography variant="body2" fontWeight={700}>
                {courierEstimate || 'Delivery estimate pending.'}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1 }}>
                The courier and tracking number are assigned automatically during booking.
                Label creation does not mean pickup or delivery — carrier status below stays on the persisted booking state.
              </Typography>
            </Box>
          ) : (
            <>
              <TextField
                label="Courier name (optional)"
                fullWidth
                size="small"
                value={courier}
                disabled={loading}
                onChange={(e) => setCourier(e.target.value)}
                placeholder="e.g. Own delivery, Local courier, Delhivery (externally booked)"
                helperText="Own/local delivery can be left empty. External bookings: enter the courier name."
              />
              <TextField
                label="Tracking number (optional)"
                fullWidth
                size="small"
                value={trackingNumber}
                disabled={loading}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="AWB / consignment number from the courier"
                helperText="Leave empty for own delivery without tracking."
              />
              <TextField
                label="Tracking URL (optional)"
                fullWidth
                size="small"
                value={trackingUrl}
                disabled={loading}
                onChange={(e) => setTrackingUrl(e.target.value)}
                placeholder="https://…"
              />
              <TextField
                label="Estimated delivery date (optional)"
                type="date"
                fullWidth
                size="small"
                value={expectedDeliveryDate}
                disabled={loading}
                onChange={(e) => setExpectedDeliveryDate(e.target.value)}
                inputProps={minExpectedDate ? { min: minExpectedDate } : undefined}
                InputLabelProps={{ shrink: true }}
              />
              <TextField
                select
                label="Shipment Status"
                fullWidth
                size="small"
                value={status}
                disabled={loading}
                onChange={(e) => setStatus(e.target.value)}
                helperText="Only valid creation states are offered; carrier progress is tracked after creation."
              >
                <MenuItem value="created">Created</MenuItem>
                <MenuItem value="packed">Packed</MenuItem>
              </TextField>
            </>
          )}
          <TextField
            label="Notes"
            fullWidth
            size="small"
            multiline
            rows={2}
            value={notes}
            disabled={loading}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Stack>
        <Stack spacing={1} sx={{ mb: 2 }}>
          <TextField
            select
            label="Packing method"
            value={packageMode}
            disabled={loading}
            onChange={(event) => {
              const mode = event.target.value;
              setPackageMode(mode);
              setWeightConfirmed(false);
              if (mode === 'manual') {
                setPlannedParcelId('');
                const remainingItems = {};
                orderItems.forEach((oi) => { remainingItems[oi.id] = Math.max(0, oi.quantity - getDispatchedQuantity(oi)); });
                setItems(remainingItems);
              } else {
                const nextParcel = parcelPlan.find((parcel) => !bookedParcelIds.includes(parcel.parcelId));
                setPlannedParcelId(nextParcel?.parcelId || '');
                if (nextParcel) setParcelItems(nextParcel);
              }
            }}
          >
            <MenuItem value="planned" disabled={!parcelPlan.some((parcel) => !bookedParcelIds.includes(parcel.parcelId))}>
              Use a checkout package plan
            </MenuItem>
            <MenuItem value="manual">Pack and measure manually</MenuItem>
          </TextField>
          {packageMode === 'planned' && (
            <TextField
              select
              label="Package from checkout plan"
              value={plannedParcelId}
              disabled={loading}
              onChange={(event) => {
                const nextParcelId = event.target.value;
                setPlannedParcelId(nextParcelId);
                const p = parcelPlan.find((parcel) => parcel.parcelId === nextParcelId);
                setParcelItems(p);
                if (p) {
                  setManualPackage({
                    packageName: p.packageName || '',
                    lengthCm: String(p.lengthCm || ''),
                    breadthCm: String(p.breadthCm || ''),
                    heightCm: String(p.heightCm || ''),
                    actualWeightGrams: '',
                  });
                  setWeightConfirmed(false);
                }
              }}
              helperText="Select one package. Confirm its physical dimensions and actual scale weight below."
            >
              {parcelPlan.map((parcel, index) => {
                const units = (parcel.items || []).reduce((sum, item) => sum + Number(item.quantity), 0);
                const itemsSummary = `Parcel ${index + 1} of ${parcelPlan.length} · ${units} ${units === 1 ? 'unit' : 'units'}`;
                const booked = bookedParcelIds.includes(parcel.parcelId);
                return <MenuItem key={parcel.parcelId} value={parcel.parcelId} disabled={booked}>{parcel.packageName || `Package ${index + 1}`} — {itemsSummary}{booked ? ' (already shipped)' : ''}</MenuItem>;
              })}
            </TextField>
          )}
          {savedBoxes.length > 0 && (
            <TextField
              select
              fullWidth
              size="small"
              label="Saved box preset (optional)"
              value={savedBoxes.some((b) => b.name === manualPackage.packageName) ? manualPackage.packageName : ''}
              disabled={loading}
              onChange={(event) => {
                const box = savedBoxes.find((b) => b.name === event.target.value);
                setWeightConfirmed(false);
                if (!box) setManualPackage(current => ({ ...current, packageName: '' }));
                if (box) {
                  setManualPackage((current) => ({
                    ...current,
                    packageName: box.name,
                    lengthCm: String(box.lengthCm),
                    breadthCm: String(box.breadthCm),
                    heightCm: String(box.heightCm),
                  }));
                }
              }}
              helperText="Selecting a box preset fills measured outside dimensions. Enter packed scale weight below."
            >
              <MenuItem value="">Custom / unlisted carton</MenuItem>
              {savedBoxes.map((box) => (
                <MenuItem key={box.id} value={box.name}>
                  {box.name} ({box.lengthCm} × {box.breadthCm} × {box.heightCm} cm, {box.emptyWeightGrams} g tare)
                </MenuItem>
              ))}
            </TextField>
          )}
          <Alert severity="info">
            Confirm parcel outside dimensions and actual weight from a scale (including box tare) before booking. Estimated weight cannot silently become booking weight.
          </Alert>
          <Grid container spacing={1}>
            <Grid item xs={12}>
              <TextField
                fullWidth
                size="small"
                label="Package name (optional)"
                value={manualPackage.packageName}
                disabled={loading}
                onChange={(event) => setManualPackage((current) => ({ ...current, packageName: event.target.value }))}
              />
            </Grid>
            {[["lengthCm", "Length (cm)"], ["breadthCm", "Width (cm)"], ["heightCm", "Height (cm)"], ["actualWeightGrams", "Packed scale weight (g)"]].map(([key, label]) => (
              <Grid item xs={12} sm={6} key={key}>
                <TextField
                  fullWidth
                  size="small"
                  type="number"
                  label={label}
                  required={key === 'actualWeightGrams'}
                  disabled={loading}
                  inputProps={{ min: key === 'actualWeightGrams' ? 0.1 : 0.51, step: 'any' }}
                  value={manualPackage[key]}
                  onChange={(event) => {
                    const value = event.target.value;
                    setManualPackage((current) => ({ ...current, [key]: value }));
                    setWeightConfirmed(false);
                  }}
                  helperText={key === 'actualWeightGrams'
                    ? (selectedPlannedParcel?.actualWeightGrams
                      ? `Checkout estimate ${selectedPlannedParcel.actualWeightGrams} g is not a measurement — enter the scale reading including packaging.`
                      : 'Enter the scale reading including packaging.')
                    : undefined}
                />
              </Grid>
            ))}
          </Grid>
          <FormControlLabel
            control={<Checkbox checked={weightConfirmed} disabled={loading} onChange={(event) => setWeightConfirmed(event.target.checked)} />}
            label="Packed weight verified on a scale (including box and packaging)"
          />
          {parcelPlan.length > 1 && (
            <Alert severity="info">
              This order was planned in {parcelPlan.length} packages. Book each physical package as its own shipment.
            </Alert>
          )}
        </Stack>
        <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 700 }}>Items to Ship</Typography>
        <TableContainer component={Paper} elevation={0} sx={{ border: '1px solid', borderColor: 'divider' }}>
          <Table size="small">
            <TableHead>
              <TableRow>
                <TableCell>Item</TableCell>
                <TableCell align="right">Remaining</TableCell>
                <TableCell align="right" width={100}>Ship Qty</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {orderItems.map((oi) => {
                const shipped = getDispatchedQuantity(oi);
                const remaining = oi.quantity - shipped;
                const failedAllocation = (oi.shipmentItems || []).filter(({ shipment }) => (
                  shipment?.status && shipment.status !== 'cancelled' && shipment.providerState === 'failed'
                )).reduce((total, row) => total + Number(row.quantity || 0), 0);
                if (remaining <= 0 && !failedAllocation) return null;
                if (remaining <= 0) {
                  return (
                    <TableRow key={oi.id}>
                      <TableCell>{oi.snapshotName}<Typography variant="caption" display="block" color="warning.main">
                        Held by a failed carrier booking. To correct the address, cancel that shipment under Shipments / Sub-Orders, then use Edit Order.
                      </Typography></TableCell>
                      <TableCell align="right">0</TableCell>
                      <TableCell align="right">—</TableCell>
                    </TableRow>
                  );
                }

                return (
                  <TableRow key={oi.id}>
                    <TableCell>
                      <Typography variant="body2" fontWeight={500}>{oi.snapshotName}</Typography>
                      <OrderItemVariantLabel item={oi} />
                      <Typography variant="caption" color="text.secondary">{oi.snapshotSku || oi.variant?.sku}</Typography>
                    </TableCell>
                    <TableCell align="right">{remaining}{failedAllocation > 0 && (
                      <Typography variant="caption" display="block" color="warning.main">
                        {failedAllocation} held by a failed carrier booking
                      </Typography>
                    )}</TableCell>
                    <TableCell align="right">
                      <TextField
                        type="number"
                        size="small"
                        value={items[oi.id] || 0}
                        disabled={loading}
                        onChange={(e) => handleQtyChange(oi.id, e.target.value, remaining)}
                        inputProps={{ readOnly: usesPlannedPackage || loading, min: 0, max: remaining, style: { textAlign: 'right' } }}
                      />
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={handleDialogClose} color="inherit" disabled={loading}>Cancel</Button>
        <Button
          onClick={handleSubmit}
          variant="contained"
          disabled={loading || Object.values(items).every(v => v === 0)
            || (!weightConfirmed && orderItems.some(oi => items[oi.id] > 0 && oi.product?.requiresShipping !== false))
            || (packageMode === 'planned' && parcelPlan.length > 0 && !selectedPlannedParcel)}
          startIcon={loading ? <CircularProgress size={16} color="inherit" /> : undefined}
        >
          {loading ? (isApiProvider ? 'Booking courier…' : 'Saving…') : (isApiProvider ? 'Book Courier' : 'Create Shipment')}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

const formatDeliveryDate = (value) => formatDateOnly(value) || 'Not set';

const normalizeDateInputValue = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toISOString().slice(0, 10);
};

const ShipmentExpectedDeliveryControl = ({ shipment }) => {
  const history = Array.isArray(shipment?.expectedDeliveryHistory) ? shipment.expectedDeliveryHistory : [];

  return (
    <Box sx={{ mt: 2, p: 2, bgcolor: 'action.hover', borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}>
      <Box sx={{ display: 'flex', gap: 1, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <Box sx={{ flex: '1 1 180px' }}>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
            Current expected delivery
          </Typography>
          <Typography variant="body2" fontWeight={700}>
            {formatDeliveryDate(shipment?.expectedDeliveryDate)}
          </Typography>
        </Box>
      </Box>
      {history.length > 0 && (
        <Stack spacing={0.75} sx={{ mt: 1.5 }}>
          {[...history].reverse().map((entry, idx) => (
            <Box key={`${entry.date}-${entry.at}-${idx}`} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
              <Typography variant="caption" color="text.secondary">
                {formatDateTime(entry.at) || 'Time pending'}
              </Typography>
              <Typography variant="caption" fontWeight={700}>
                {formatDeliveryDate(entry.date)}
              </Typography>
            </Box>
          ))}
        </Stack>
      )}
    </Box>
  );
};

const OrderDetailPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const returnTo = useLocation().state?.returnTo || '/admin/orders';
  const { formatPrice } = useCurrency();
  const { hasPermission } = useAuth();
  const canViewCustomers = useFeature('customers') && hasPermission(PERMISSIONS.CUSTOMERS_READ);
  const { notify, confirm } = useNotification();
  const canUpdateOrderStatus = hasPermission(PERMISSIONS.ORDERS_UPDATE_STATUS);
  const canRefundOrders = hasPermission(PERMISSIONS.ORDERS_REFUND);

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [newStatus, setNewStatus] = useState('');
  const [cancellationReason, setCancellationReason] = useState('');
  const [updating, setUpdating] = useState(false);
  const [fulfillmentDialogOpen, setFulfillmentDialogOpen] = useState(false);
  const [historyDialogOpen, setHistoryDialogOpen] = useState(false);
  const [codCollectionDialogOpen, setCodCollectionDialogOpen] = useState(false);
  const [codCollectionAmount, setCodCollectionAmount] = useState('');
  const [refundDialogRequest, setRefundDialogRequest] = useState(null);
  const [refundAmount, setRefundAmount] = useState('');
  const [offlineRefundReference, setOfflineRefundReference] = useState('');
  const [offlineRefundConfirmed, setOfflineRefundConfirmed] = useState(false);
  const [fulfillmentLoading, setFulfillmentLoading] = useState(false);
  const [shipmentAddressError, setShipmentAddressError] = useState('');
  const [addingNote, setAddingNote] = useState(false);
  const [guestContactEmail, setGuestContactEmail] = useState('');
  const [savingContactEmail, setSavingContactEmail] = useState(false);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editForm, setEditForm] = useState({});
  const [savingEdit, setSavingEdit] = useState(false);
  const [checkingBankOfferRefund, setCheckingBankOfferRefund] = useState(false);

  const fetchOrder = async () => {
    try {
      const res = await getOrderById(id);
      setOrder(res.data.data);
      setError('');
      setGuestContactEmail(res.data.data.shippingAddressSnapshot?.email || '');
      setNewStatus(res.data.data.status);
      setCancellationReason('');
    } catch (fetchError) {
      console.error(fetchError);
      setOrder(null);
      setNewStatus('');
      setError(getApiErrorMessage(fetchError, 'Failed to load order details.'));
    } finally {
      setLoading(false);
    }
  };

  const openEditDialog = () => {
    const snapshot = order?.shippingAddressSnapshot || {};
    setEditForm({
      fullName: snapshot.fullName || '',
      phone: snapshot.phone || '',
      addressLine1: snapshot.addressLine1 || '',
      addressLine2: snapshot.addressLine2 || '',
      city: snapshot.city || '',
      postalCode: snapshot.postalCode || '',
      email: snapshot.email || '',
      notes: order?.notes || '',
    });
    setEditDialogOpen(true);
  };

  const handleSaveEdit = async () => {
    const snapshot = order?.shippingAddressSnapshot || {};
    const payload = {};
    if (canEditAddress) {
      const shippingAddress = {};
      ['fullName', 'phone', 'addressLine1', 'addressLine2'].forEach((field) => {
        const value = (editForm[field] || '').trim();
        if (value !== (snapshot[field] || '')) shippingAddress[field] = value;
      });
      const email = (editForm.email || '').trim();
      if (!order.userId && email !== (snapshot.email || '')) shippingAddress.email = email;
      if (['fullName', 'addressLine1'].some((field) => shippingAddress[field] === '')) {
        notify('Name and address line 1 are required.', 'error');
        return;
      }
      if (shippingAddress.email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(shippingAddress.email)) {
        notify('Enter a valid customer email address.', 'error');
        return;
      }
      if (Object.keys(shippingAddress).length > 0) payload.shippingAddress = shippingAddress;
    }
    if ((editForm.notes || '').trim() !== (order?.notes || '')) payload.notes = (editForm.notes || '').trim();
    if (Object.keys(payload).length === 0) {
      setEditDialogOpen(false);
      return;
    }
    setSavingEdit(true);
    try {
      await updateOrderDetails(id, payload);
      await fetchOrder();
      setEditDialogOpen(false);
      notify('Order updated.', 'success');
    } catch (saveError) {
      notify(getApiErrorMessage(saveError, 'Could not update order.'), 'error');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleSaveGuestEmail = async () => {
    const email = guestContactEmail.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      notify('Enter a valid customer email address.', 'error');
      return;
    }
    setSavingContactEmail(true);
    try {
      await updateOrderContactEmail(id, email);
      await fetchOrder();
      notify('Guest email saved. Retry a failed carrier booking in Shipping → Operations & Failures.', 'success');
    } catch (saveError) {
      notify(getApiErrorMessage(saveError, 'Could not save guest email.'), 'error');
    } finally {
      setSavingContactEmail(false);
    }
  };

  useEffect(() => {
    setLoading(true);
    setError('');
    fetchOrder();
  }, [id]);

  const orderItems = useMemo(() => (order?.items || order?.OrderItems || []).filter(Boolean), [order]);
  const shippingItems = useMemo(() => orderItems.filter(isShippingItem), [orderItems]);
  const taxRows = useMemo(() => getTaxRows(order || {}), [order]);
  const fulfillmentProgress = useMemo(
    () => getFulfillmentProgress(orderItems, order?.fulfillments || []),
    [orderItems, order?.fulfillments]
  );
  const deliveredItemsAmount = useMemo(
    () => getDeliveredItemsAmount(orderItems, order?.fulfillments || []),
    [orderItems, order?.fulfillments]
  );
  const appliedDiscounts = useMemo(
    () => (Array.isArray(order?.appliedDiscounts) ? order.appliedDiscounts : []),
    [order]
  );
  const address = order?.shippingAddressSnapshot;
  const payment = order?.Payment || null;
  const [replacementReviewOpen, setReplacementReviewOpen] = useState(false);

  const { allowedNextStatuses, isFulfillable } = useOrderStatusTransitions(order?.status);

  const progressSteps = useMemo(
    () => getOrderProgressSteps({ ...(order || {}), Payment: payment }, fulfillmentProgress),
    [fulfillmentProgress, order, payment]
  );

  const customerName = useMemo(() => {
    const fullName = [order?.User?.firstName, order?.User?.lastName].filter(Boolean).join(' ');
    return fullName || address?.fullName || 'Customer unavailable';
  }, [address?.fullName, order?.User?.firstName, order?.User?.lastName]);

  const hasSettledPayment = PAYMENT_SETTLED_STATUSES.includes(payment?.status);
  const hasResolvedPayment = hasSettledPayment || payment?.status === 'refunded';
  // TODO: Remove shipmentStatus fallback once all orders are backfilled to orderShippingStatus
  const orderShippingStatus = order?.orderShippingStatus ?? order?.shipmentStatus ?? 'not_shipped';
  const hasTerminalShipping = ['delivered', 'rto'].includes(orderShippingStatus);
  const canCloseOrder = hasResolvedPayment && hasTerminalShipping;
  const availableStatuses = useMemo(() => {
    if (!order?.status) return [];
    return [order.status, ...allowedNextStatuses].filter((statusOption) => {
      if (statusOption === 'refunded') return false;
      if (statusOption === 'closed' && !canCloseOrder) return false;
      return true;
    });
  }, [order?.status, allowedNextStatuses, canCloseOrder]);
  const hasStatusTransitions = availableStatuses.length > 1;
  const isCancellationSelected = newStatus === 'cancelled';
  const savedCancellationReason = getOrderCancellationReason(order);
  const awaitingOnlinePayment = order?.paymentMethod !== 'cod' && !PAYMENT_SETTLED_STATUSES.includes(payment?.status);
  const canEditOrder = canUpdateOrderStatus && ['pending_payment', 'confirmed', 'on_hold', 'processing', 'ready_for_shipment'].includes(order?.status);
  const hasActiveShipment = (order?.shipments || []).some((shipment) => shipment.status !== 'cancelled');
  const canEditAddress = canEditOrder && !hasActiveShipment && !order?.shippingAddressSnapshot?.digital;
  const canFulfill = canUpdateOrderStatus && isFulfillable && !awaitingOnlinePayment;
  const codCollectedAmount = Number(
    payment?.metadata?.codCollectedAmount
    || (order?.paymentMethod === 'cod' && payment?.status !== 'paid_cod' && Number(payment?.amount || 0) < Number(order?.total || 0)
      ? payment?.amount
      : 0)
  );
  const codDueAmount = Math.max(Number(order?.total || 0) - codCollectedAmount, 0);
  const defaultCodCollectionAmount = deliveredItemsAmount >= Number(order?.subtotal || 0)
    ? codDueAmount
    : Math.min(deliveredItemsAmount, codDueAmount);
  const canConfirmCod = canUpdateOrderStatus
    && order?.paymentMethod === 'cod'
    && ['pending_cod', 'pending', 'partially_refunded', 'refunded'].includes(payment?.status || 'pending_cod')
    && ['partially_delivered', 'delivered'].includes(orderShippingStatus)
    && codDueAmount > 0;
  const refundedAmount = Number(payment?.metadata?.refundedAmount || 0);
  const legacyCodCapturedAmount = order?.paymentMethod === 'cod'
    && payment?.status !== 'paid_cod'
    && Number(payment?.amount || 0) > 0
    && Number(payment?.amount || 0) < Number(order?.total || 0)
    ? Number(payment?.amount || 0)
    : 0;
  const capturedPaymentAmount = order?.paymentMethod === 'cod'
    ? (codCollectedAmount || legacyCodCapturedAmount || (payment?.status === 'paid_cod' ? Number(payment?.amount || order?.total || 0) : 0))
    : order?.giftCardAmountPaise && !payment?.metadata?.lateSettlement
      ? Number(payment?.amount || 0) + order.giftCardAmountPaise / 100
      : Number(payment?.amount || order?.total || 0);
  const refundableAmount = Math.max(capturedPaymentAmount - refundedAmount, 0);

  const handleStatusUpdate = async () => {
    if (!canUpdateOrderStatus) {
      notify('You do not have permission to update order status.', 'error');
      return;
    }
    const reason = isCancellationSelected ? cancellationReason.trim() : undefined;
    if (isCancellationSelected && !reason) return;

    setUpdating(true);
    try {
      const response = await updateOrderStatus(id, newStatus, reason);
      setOrder(response.data.data);
      setCancellationReason('');
      notify('Order status updated successfully.', 'success');
    } catch (updateError) {
      notify(getApiErrorMessage(updateError, 'Failed to update status.'), 'error');
    } finally {
      setUpdating(false);
    }
  };

  const openCodCollectionDialog = () => {
    setCodCollectionAmount(defaultCodCollectionAmount > 0 ? String(defaultCodCollectionAmount.toFixed(2)) : '');
    setCodCollectionDialogOpen(true);
  };

  const handleConfirmCodPayment = async () => {
    const amount = Number(codCollectionAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      notify('Enter a valid COD amount to collect.', 'error');
      return;
    }
    if (amount > codDueAmount) {
      notify(`COD amount cannot exceed pending balance ${formatPrice(codDueAmount)}.`, 'error');
      return;
    }

    setUpdating(true);
    try {
      await confirmCodPayment(id, { amount });
      setCodCollectionDialogOpen(false);
      await fetchOrder();
      notify('COD payment collection recorded.', 'success');
    } catch (codError) {
      notify(getApiErrorMessage(codError, 'Failed to confirm COD payment.'), 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleAddNote = async (note) => {
    setAddingNote(true);
    try {
      const res = await addOrderNote(id, note);
      const newEvent = res.data.data;
      // Optimistically append into the local order state so the UI updates
      // immediately without needing a full re-fetch.
      setOrder((prev) => ({
        ...prev,
        history: [newEvent, ...(prev?.history || [])],
      }));
      notify('Note added to order history.', 'success');
      return true;
    } catch (err) {
      notify(getApiErrorMessage(err, 'Failed to add note.'), 'error');
      return false;
    } finally {
      setAddingNote(false);
    }
  };

  const handleReturnStatusUpdate = async (returnId, status) => {
    setUpdating(true);
    try {
      await updateReturnStatus(id, returnId, status);
      await fetchOrder();
      notify('Return/replacement status updated.', 'success');
    } catch (err) {
      notify(getApiErrorMessage(err, 'Failed to update return/replacement status.'), 'error');
    } finally {
      setUpdating(false);
    }
  };

  const openReturnRefundDialog = (returnRequest) => {
    if (getOpenRefunds(order).length) return;
    const returnRequestAmount = getReturnRequestAmount(returnRequest);
    const refundedForReturn = getRefundedAmountForReturnRequest(order, returnRequest.id);
    const remainingReturnAmount = Math.max(returnRequestAmount - refundedForReturn, 0);
    const suggestedAmount = remainingReturnAmount || refundableAmount;
    const maxAmount = Math.min(refundableAmount, suggestedAmount);
    if (maxAmount <= 0) {
      notify('No captured payment is available to refund for this return.', 'error');
      return;
    }
    setRefundDialogRequest(returnRequest);
    setRefundAmount(payment?.metadata?.bankOffer?.discountPaise > 0 ? '' : maxAmount.toFixed(2));
    setOfflineRefundReference('');
    setOfflineRefundConfirmed(false);
  };

  const closeReturnRefundDialog = () => {
    setRefundDialogRequest(null);
    setRefundAmount('');
    setOfflineRefundReference('');
    setOfflineRefundConfirmed(false);
  };

  const handleReturnRefund = async () => {
    if (!refundDialogRequest || updating || getOpenRefunds(order).length) return;

    const returnRequestAmount = getReturnRequestAmount(refundDialogRequest);
    const refundedForReturn = getRefundedAmountForReturnRequest(order, refundDialogRequest.id);
    const remainingReturnAmount = Math.max(returnRequestAmount - refundedForReturn, 0);
    const suggestedAmount = remainingReturnAmount || refundableAmount;
    const maxAmount = Math.min(refundableAmount, suggestedAmount);
    const amount = Number(refundAmount);
    if (!Number.isFinite(amount) || amount <= 0 || amount > maxAmount) {
      notify(`Enter an amount between 0 and ${formatPrice(maxAmount)}.`, 'error');
      return;
    }

    setUpdating(true);
    try {
      const isCodRefund = order?.paymentMethod === 'cod';
      const response = await processRefund(id, {
        returnId: refundDialogRequest.id,
        amount,
        reason: refundDialogRequest.reason || 'Return refund',
        ...(isCodRefund ? { offlineRefundConfirmed, offlineRefundReference: offlineRefundReference.trim() } : {}),
      });
      const refund = response.data?.data;
      closeReturnRefundDialog();
      await fetchOrder();
      notify(refund?.status === 'refund_processing'
        ? `Refund ${refund.providerRefundId || refund.id} is still processing. Check its status before submitting another refund.`
        : refund?.metadata?.refundMethod === 'offline'
          ? `Offline refund recorded with reference ${refund.metadata.manualReference}.`
          : 'Provider confirmed the refund.', refund?.status === 'refund_processing' ? 'warning' : 'success');
    } catch (err) {
      // A gateway timeout can leave a pending refund even when submission returns an error.
      closeReturnRefundDialog();
      await fetchOrder();
      const message = getApiErrorMessage(err, 'Failed to process return refund.');
      notify(`${message} Check the order’s refund status before trying again.`, 'error');
    } finally {
      setUpdating(false);
    }
  };

  const handleCreateFulfillment = async (data) => {
    setShipmentAddressError('');
    setFulfillmentLoading(true);
    try {
      const response = await createFulfillment(id, data);
      const shipment = response.data?.data?.shipments?.[0];
      if (shipment?.providerState === 'failed') {
        notify(`Shipment saved, but carrier booking failed: ${shipment.lastProviderError || 'Retry from this order.'} Duplicate submission was prevented; use Retry carrier booking below.`, 'error');
      } else if (shipment?.providerState === 'retrying' || shipment?.providerState === 'pending') {
        notify(`Shipment saved. Carrier booking is ${shipment.providerState === 'pending' ? 'pending' : 'retrying'}; check its persisted status below. Do not resubmit.`, 'warning');
      } else if (shipment?.providerState === 'not_required') {
        notify('Manual shipment recorded. Tracking and delivery date are optional and stay as entered.', 'success');
      } else {
        const bookedBits = [
          shipment?.courierName ? `courier ${shipment.courierName}` : null,
          shipment?.trackingNumber || shipment?.awb ? `tracking ${shipment.trackingNumber || shipment.awb}` : null,
        ].filter(Boolean).join(', ');
        notify(`Carrier booking completed${bookedBits ? `: ${bookedBits}` : ''}. Tracking link and label are shown on the shipment below; booking does not imply pickup or delivery.`, 'success');
      }
      setFulfillmentDialogOpen(false);
      fetchOrder(); // Refresh to catch updated status and fulfills
    } catch (err) {
      const message = getApiErrorMessage(err, 'Failed to create shipment.');
      if (err.response?.data?.error?.code === 'SHIPROCKET_ADDRESS_INVALID') setShipmentAddressError(message);
      notify(message, 'error');
    } finally {
      setFulfillmentLoading(false);
    }
  };

  const handleRetryShipmentBooking = async (operationId) => {
    try {
      const response = await retryShippingOperation(operationId);
      await fetchOrder();
      const result = response.data?.data;
      if (result?.success) {
        notify('Carrier booking completed successfully.', 'success');
      } else if (result?.skipped) {
        notify('This operation is already running or no longer needs a retry. Refresh to see its current status.', 'info');
      } else if (result?.terminal) {
        notify(result.error || 'Carrier booking failed after the retry. Review the shipment error.', 'error');
      } else {
        notify(result?.error || 'Retry was queued. Carrier booking is still pending; check the shipment status.', 'warning');
      }
    } catch (err) {
      await fetchOrder();
      notify(getApiErrorMessage(err, 'Carrier booking retry failed.'), 'error');
    }
  };

  const handleCancelShipment = async (shipment) => {
    const confirmed = await confirm({ title: 'Cancel shipment?', message: 'Cancel this shipment with the carrier? The items will remain allocated to this order. Create a replacement shipment or cancel the order to release them.', confirmText: 'Cancel shipment', severity: 'error' });
    if (!confirmed) return;
    try {
      await updateShipment(id, shipment.id, { status: 'cancelled' });
      await fetchOrder();
      notify('Shipment cancelled. Items remain allocated to this order for replacement shipping or order cancellation.', 'success');
    } catch (err) {
      notify(getApiErrorMessage(err, 'Shipment cancellation failed.'), 'error');
    }
  };

  const handleFulfillmentStatusUpdate = async (fulfillmentId, status) => {
    const fulfillment = order?.fulfillments?.find((item) => item.id === fulfillmentId);
    const currentStatus = fulfillment?.status === 'pending' ? 'created' : fulfillment?.status;
    if (!fulfillment || currentStatus === status) return;

    const allowedStatuses = getFulfillmentStatusOptions(currentStatus);
    if (!allowedStatuses.includes(status)) {
      notify(`Cannot change shipment status from ${FULFILLMENT_STATUS_LABELS[fulfillment.status] || fulfillment.status} to ${FULFILLMENT_STATUS_LABELS[status] || status}.`, 'error');
      return;
    }

    try {
      const response = await updateFulfillmentStatus(id, fulfillmentId, status);
      setOrder(response.data.data);
      notify('Shipment status updated successfully.', 'success');
    } catch (err) {
      notify(getApiErrorMessage(err, 'Failed to update shipment status.'), 'error');
    }
  };

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', mt: 8 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (!order) {
    return <Alert severity="error">{error || 'Order not found.'}</Alert>;
  }

  return (
    <Box>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 2,
          mb: 3,
          flexWrap: 'wrap',
        }}
      >
        <Box>
          <Button variant="outlined" size="small" sx={{ mb: 1.5 }} onClick={() => navigate(returnTo)}>
            ← Back
          </Button>
          <Stack direction="row" spacing={1.5} alignItems="center" useFlexGap flexWrap="wrap">
            <Typography variant="h5" component="h1" fontWeight={700}>
              {order.orderNumber}
            </Typography>
            <Chip label={`Order: ${getOrderStatusLabel(order.status)}`} color={getOrderStatusColor(order.status)} />
            <Chip
              label={`Delivery: ${isOrderShippingRequired(order) ? getShipmentStatusLabel(orderShippingStatus) : 'Not required'}`}
              title={isOrderShippingRequired(order) ? undefined : 'This order contains no items requiring shipping.'}
              color={getShipmentStatusColor(orderShippingStatus)}
              variant="outlined"
            />
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Placed on {formatDateTime(order.createdAt)} • Last updated {formatDateTime(order.updatedAt)}
          </Typography>
          <StaffAssignment kind="orders" recordId={order.id} />
          {order.status === 'cancelled' && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {payment?.status === 'payment_expired'
                ? 'This order is cancelled and its payment expired. A replacement requires a new order.'
                : 'This order is cancelled. A replacement requires a new order.'}
            </Typography>
          )}
          {savedCancellationReason && (
            <Box sx={{ mt: 1 }}>
              <Typography variant="caption" color="text.secondary">Cancellation reason</Typography>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {savedCancellationReason}
              </Typography>
            </Box>
          )}
          {replacementReviewOpen && order.status === 'cancelled' && (
            <ReplacementReview key={order.id} order={order} items={orderItems} formatPrice={formatPrice}
              onClose={() => setReplacementReviewOpen(false)} />
          )}
        </Box>

        <Stack direction="row" spacing={1}>
          <Tooltip title="Order history">
            <IconButton
              aria-label="Open order history"
              onClick={() => setHistoryDialogOpen(true)}
              sx={{
                width: 40,
                height: 40,
                border: '1px solid',
                borderColor: 'divider',
                bgcolor: 'background.paper',
              }}
            >
              <Badge badgeContent={order?.history?.length || 0} color="primary" max={99}>
                <HistoryIcon fontSize="small" />
              </Badge>
            </IconButton>
          </Tooltip>
          <Button 
            variant="outlined" 
            startIcon={<PrintIcon />}
            onClick={() => window.open(`/admin/orders/${id}/invoice`, '_blank')}
          >
            Print Invoice
          </Button>
          {canUpdateOrderStatus && (
            <Tooltip title={canEditOrder ? 'Edit shipping address, contact details and notes' : 'Cancelled or closed orders cannot be edited. Review the order history; a new purchase requires a new order.'}>
              <span><Button variant="outlined" startIcon={<EditIcon />} disabled={!canEditOrder} onClick={openEditDialog}>
                Edit Order
              </Button></span>
            </Tooltip>
          )}
          {canUpdateOrderStatus && order.status === 'cancelled' && hasPermission(PERMISSIONS.PRODUCTS_READ) && (
            <Button variant="outlined" onClick={() => setReplacementReviewOpen(true)}>Review replacement</Button>
          )}
          {canConfirmCod && (
            <Button variant="contained" color="success" onClick={openCodCollectionDialog} disabled={updating}>
              {updating ? 'Saving…' : codCollectedAmount > 0 ? `Collect COD Balance ${formatPrice(codDueAmount)}` : 'Collect COD'}
            </Button>
          )}
          {canFulfill && (
             <Button 
               variant="contained" 
               color="primary" 
               startIcon={<LocalShippingIcon />}
               onClick={() => setFulfillmentDialogOpen(true)}
             >
               Create Shipment
             </Button>
          )}
          {canUpdateOrderStatus && isFulfillable && awaitingOnlinePayment && (
            <Tooltip title="Awaiting online payment capture">
              <span><Button variant="contained" startIcon={<LocalShippingIcon />} disabled>Create Shipment</Button></span>
            </Tooltip>
          )}
        </Stack>
      </Box>

      {order.status === 'closed' && !hasResolvedPayment && (
        <Alert severity="warning" sx={{ mb: 3 }}>
          This order was previously marked closed before payment and shipping were complete. It will be reopened automatically when refreshed.
        </Alert>
      )}

      {payment?.metadata?.lateSettlement && (
        <Alert severity="error" sx={{ mb: 3 }}>
          Payment was captured after this order was {payment.metadata.lateSettlement.previousOrderStatus || 'cancelled'}. Do not fulfill it. Review the payment and arrange a refund if appropriate.
        </Alert>
      )}

      {payment?.metadata?.bankOfferReview && (
        <Alert
          severity="error"
          sx={{ mb: 3 }}
          action={canRefundOrders && (
            <Button color="inherit" size="small" disabled={checkingBankOfferRefund} onClick={async () => {
              setCheckingBankOfferRefund(true);
              try {
                await confirmBankOfferReviewRefund(id);
                await fetchOrder();
                notify('Razorpay confirmed the full refund.', 'success');
              } catch (err) {
                notify(getApiErrorMessage(err, 'The refund could not be verified.'), 'error');
              } finally {
                setCheckingBankOfferRefund(false);
              }
            }}>
              Verify refund
            </Button>
          )}
        >
          Razorpay payment {payment.metadata.bankOfferReview.providerPaymentId} is under review.
          {' '}{payment.metadata.bankOfferReview.reason}. Review the capture in Razorpay and verify the full refund here.
        </Alert>
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 3 }}>
          {error}
        </Alert>
      )}

      {getOrderDataWarnings(order, fulfillmentProgress).map((warning) => (
        <Alert key={warning} severity="warning" sx={{ mb: 2 }}>{warning}</Alert>
      ))}

      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} mb={3}>
        <MetricCard label="Order total" value={formatPrice(order.total || 0)} accent="primary.main" />
        <MetricCard label="Items" value={orderItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0)} />
        <MetricCard label={isOrderShippingRequired(order) ? 'Recorded delivered items' : 'Delivery'} value={isOrderShippingRequired(order) ? `${fulfillmentProgress.shipped}/${fulfillmentProgress.total}` : 'Not required'} />
        <MetricCard label="Customer" value={customerName} />
        <MetricCard
          label="Payment"
          value={getPaymentStatusLabel(payment?.status)}
          accent={hasSettledPayment ? 'success.main' : payment?.status === 'refunded' ? 'text.secondary' : 'text.primary'}
        />
      </Stack>

      {canRefundOrders && (
        <DownloadRefundReview key={order.id} orderId={order.id} refundVersion={order.updatedAt} formatPrice={formatPrice} />
      )}
      {canRefundOrders && <DownloadDisputes key={`disputes-${order.id}`} orderId={order.id} />}
      {canUpdateOrderStatus && orderItems.some((item) => item.unlimitedStock) && (
        <DownloadDelivery key={`delivery-${order.id}`} orderId={order.id} />
      )}
      <Grid container spacing={3}>
        <Grid item xs={12} md={8} sx={{ minWidth: 0 }}>
          <DetailCard title="Items">
            {orderItems.map((item) => (
              <Box
                key={item.id}
                sx={{
                  display: 'flex',
                  gap: 2,
                  mb: 2,
                  pb: 2,
                  borderBottom: '1px solid',
                  borderColor: 'divider',
                }}
              >
                  <Box
                    component="img"
                    src={getProductImageUrl(item) || PLACEHOLDER_PRODUCT}
                    alt={item.snapshotName}
                    onError={onImageError(PLACEHOLDER_PRODUCT)}
                    sx={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 1 }}
                  />
                <Box sx={{ flexGrow: 1 }}>
                  <Typography variant="body2" fontWeight={600}
                    {...(item.product?.id && hasPermission(PERMISSIONS.PRODUCTS_UPDATE) ? {
                      component: RouterLink, to: `/admin/products/${item.product.id}/edit`, color: 'primary.main',
                    } : {})}>
                    {item.snapshotName}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    SKU: {item.snapshotSku || item.variant?.sku || '—'}
                  </Typography>
                  <OrderItemVariantLabel item={item} />
                  <Typography variant="caption" display="block" color="text.secondary">
                    Qty: {item.quantity}
                  </Typography>
                </Box>
                <Box textAlign="right">
                  <Typography variant="body2">
                    {formatPrice(item.snapshotPrice || 0)} × {item.quantity}
                  </Typography>
                  <Typography variant="body2" fontWeight={600}>
                    {formatPrice(item.total || 0)}
                  </Typography>
                </Box>
              </Box>
            ))}

            {orderItems.length === 0 && (
              <Typography variant="body2" color="text.secondary">
                No item snapshots are available for this order.
              </Typography>
            )}

            <Divider sx={{ my: 2 }} />

            <Box sx={{ mb: appliedDiscounts.length > 0 ? 2 : 0 }}>
              <AppliedDiscountsSummary discounts={appliedDiscounts} formatPrice={formatPrice} showEmpty />
              {payment?.metadata?.bankOffer && (
                <Typography variant="body2">
                  Bank offer {payment.metadata.bankOffer.id}. Charged {formatPrice(payment.amount)}.
                </Typography>
              )}
            </Box>

            <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Box>
                {[
                  ['Subtotal', order.subtotal],
                  ['Shipping', order.shippingCost],
                  ['Discount', order.discountAmount],
                ].map(
                  ([label, value]) =>
                    Number(value || 0) > 0 && (
                      <Box
                        key={label}
                        sx={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}
                      >
                        <Typography variant="body2" color="text.secondary">
                          {label}
                        </Typography>
                        <Typography variant="body2" color={label === 'Discount' ? 'success.main' : 'text.primary'}>
                          {label === 'Discount' ? '-' : ''}
                          {formatPrice(value || 0)}
                        </Typography>
                      </Box>
                    )
                )}

                {taxRows.map(({ label, value }) => (
                  <Box
                    key={label}
                    sx={{ display: 'flex', justifyContent: 'space-between', gap: 4 }}
                  >
                    <Typography variant="body2" color="text.secondary">
                      {label}
                    </Typography>
                    <Typography variant="body2">
                      {formatPrice(value || 0)}
                    </Typography>
                  </Box>
                ))}

                {order.taxBreakdown?.isInclusive && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block', textAlign: 'right', mt: 0.5 }}>
                    Prices include applicable tax.
                  </Typography>
                )}

                <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 4, mt: 1 }}>
                  <Typography fontWeight={700}>Total</Typography>
                  <Typography fontWeight={700}>{formatPrice(order.total || 0)}</Typography>
                </Box>
              </Box>
            </Box>
          </DetailCard>

          <Box sx={{ mt: 3, display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'repeat(2, minmax(0, 1fr))' }, gap: 2, alignItems: 'stretch' }}>
            <DetailCard title="Payment Details" sx={{ flex: 1 }}>
              <Stack spacing={1.25}>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Status
                  </Typography>
                  <Chip
                    size="small"
                    label={getPaymentStatusLabel(payment?.status)}
                    color={getPaymentStatusColor(payment?.status)}
                    sx={{ mt: 0.5 }}
                  />
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Provider
                  </Typography>
                  <Typography variant="body2">{getOrderPaymentMethodLabel(order)}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Transaction
                  </Typography>
                  <Typography variant="body2">{payment?.transactionId || 'Pending / unavailable'}</Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Order amount
                  </Typography>
                  <Typography variant="body2">
                    {formatPrice(order.total || payment?.amount || 0)}
                  </Typography>
                </Box>
                <GiftCardBreakdown order={order} />
                {order?.paymentMethod === 'cod' && (
                  <>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Collected so far
                      </Typography>
                      <Typography variant="body2">{formatPrice(codCollectedAmount)}</Typography>
                    </Box>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Pending balance
                      </Typography>
                      <Typography variant="body2">{formatPrice(codDueAmount)}</Typography>
                    </Box>
                  </>
                )}
                {refundedAmount > 0 && (
                  <>
                    <Box>
                      <Typography variant="caption" color="text.secondary" display="block">
                        Item refunds
                      </Typography>
                      <Typography variant="body2">{formatPrice(refundedAmount)}</Typography>
                    </Box>
                  </>
                )}
                {getOpenRefunds(order).map((refund) => (
                  <Box key={refund.id}>
                    <Typography variant="caption" color="warning.main">Refund processing</Typography>
                    <Typography variant="body2">{formatPrice(refund.amount)}{` · ${refund.providerRefundId || refund.id}`}</Typography>
                  </Box>
                ))}
              </Stack>
            </DetailCard>

            {isOrderShippingRequired(order) && (
              <DetailCard title="Shipping Address" sx={{ flex: 1 }}>
                {address ? (
                  <Stack spacing={0.5}>
                    <Typography variant="body2">{address.fullName}</Typography>
                    <Typography variant="body2">{address.addressLine1}</Typography>
                    {address.addressLine2 && <Typography variant="body2">{address.addressLine2}</Typography>}
                    <Typography variant="body2">
                      {address.city}, {address.state} {address.postalCode}
                    </Typography>
                    <Typography variant="body2">{address.country}</Typography>
                    {address.phone && <Typography variant="body2">{address.phone}</Typography>}
                  </Stack>
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    No shipping snapshot was saved for this order.
                  </Typography>
                )}
              </DetailCard>
            )}
          </Box>

          {order.fulfillments && order.fulfillments.length > 0 && (
            <Box sx={{ mt: 3 }}>
              <DetailCard title="Shipments / Sub-Orders">
                <Stack spacing={2}>
                  {order.fulfillments.map((f, index) => {
                    const normalizedShipmentStatus = f.status === 'pending' ? 'created' : f.status;
                    const statusOptions = getFulfillmentStatusOptions(normalizedShipmentStatus);
                    const isTerminalShipment = statusOptions.length <= 1;
                    const shipment = f.shipments?.[0];

                    return (
                    <Paper
                      key={f.id}
                      elevation={0}
                      sx={{
                        p: 2.5,
                        border: '1px solid',
                        borderColor: 'divider',
                        borderRadius: 2,
                        bgcolor: 'background.paper',
                      }}
                    >
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', mb: 2 }}>
                        <Box sx={{ flexGrow: 1 }}>
                          <Typography variant="subtitle2" fontWeight={700} sx={{ mb: 0.5 }}>Shipment #{index + 1}</Typography>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                            <Typography variant="caption" color="text.secondary">Status:</Typography>
                            <FormControl size="small" variant="standard" sx={{ minWidth: 100 }}>
                              <Select
                                value={normalizedShipmentStatus}
                                onChange={(e) => handleFulfillmentStatusUpdate(f.id, e.target.value)}
                                disabled={!canUpdateOrderStatus || isTerminalShipment}
                                sx={{ 
                                  fontSize: '0.75rem', 
                                  fontWeight: 600,
                                  color: 'primary.main',
                                  '&:before, &:after': { display: 'none' }
                                }}
                              >
                                {statusOptions.map((statusOption) => (
                                  <MenuItem key={statusOption} value={statusOption} sx={{ fontSize: '0.75rem' }}>
                                    {FULFILLMENT_STATUS_LABELS[statusOption] || getShipmentStatusLabel(statusOption)}
                                  </MenuItem>
                                ))}
                              </Select>
                            </FormControl>
                          </Box>
                          {shipment?.providerState && (
                            <Chip
                              size="small"
                              sx={{ mt: 0.75 }}
                              color={shipment.providerState === 'completed' ? 'success' : shipment.providerState === 'failed' ? 'error' : 'warning'}
                              label={{ pending: 'Carrier booking pending', retrying: 'Carrier booking retrying', failed: 'Carrier booking failed', completed: 'Carrier booked', not_required: 'Manual fulfillment', cancelled: 'Carrier cancelled' }[shipment.providerState] || shipment.providerState}
                            />
                          )}
                          {(shipment?.lastProviderError || shipment?.operationError) && (
                            <Alert severity="error" sx={{ mt: 1 }}>
                              {shipment.lastProviderError || shipment.operationError}
                            </Alert>
                          )}
                        </Box>
                        <Box sx={{ textAlign: 'right' }}>
                          <Typography variant="body2" fontWeight={600}>{f.courier || 'Standard Courier'}</Typography>
                          <Typography variant="body2" color="primary" sx={{ fontWeight: 500 }}>{f.trackingNumber || 'No tracking'}</Typography>
                          {f.shipments?.map((documentShipment, shipmentIndex) => (
                            <Box key={documentShipment.id || shipmentIndex} sx={{ mt: shipmentIndex ? 1 : 0 }}>
                              {f.shipments.length > 1 && <Typography variant="caption" fontWeight={700}>Package {shipmentIndex + 1}</Typography>}
                              {documentShipment.trackingUrl && (
                                <Typography variant="caption" sx={{ display: 'block' }}>
                                  <a href={documentShipment.trackingUrl} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Track Package</a>
                                </Typography>
                              )}
                              {documentShipment.labelUrl && (
                                <Typography variant="caption" sx={{ display: 'block' }}>
                                  <a href={documentShipment.labelUrl} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Download Label</a>
                                </Typography>
                              )}
                              {documentShipment.manifestUrl && (
                                <Typography variant="caption" sx={{ display: 'block' }}>
                                  <a href={documentShipment.manifestUrl} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Download Manifest</a>
                                </Typography>
                              )}
                              {documentShipment.invoiceUrl && (
                                <Typography variant="caption" sx={{ display: 'block' }}>
                                  <a href={documentShipment.invoiceUrl} target="_blank" rel="noreferrer" style={{ color: 'inherit', textDecoration: 'underline' }}>Carrier Invoice</a>
                                </Typography>
                              )}
                              {['retrying', 'failed'].includes(documentShipment.providerState) && documentShipment.operationId && (
                                <Button size="small" onClick={() => handleRetryShipmentBooking(documentShipment.operationId)}>
                                  Retry carrier booking
                                </Button>
                              )}
                              {['created', 'packed'].includes(documentShipment.status) && documentShipment.providerState !== 'cancelled' && (
                                <Button size="small" color="error" onClick={() => handleCancelShipment(documentShipment)}>
                                  Cancel shipment
                                </Button>
                              )}
                            </Box>
                          ))}
                        </Box>
                      </Box>

                      {shipment && (
                        <ShipmentExpectedDeliveryControl
                          shipment={shipment}
                        />
                      )}

                      {f.shipments?.map((parcel, index) => (
                        <ShipmentTrackingTimeline key={parcel.id || index} shipment={parcel} packageNumber={index + 1} />
                      ))}

                      <Divider sx={{ mb: 2 }} />
                      <Stack spacing={1.25} sx={{ mb: f.notes ? 2 : 0 }}>
                        {f.items?.map(item => (
                          <Box key={item.id} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Typography variant="body2" color="text.primary">{item.orderItem?.snapshotName}</Typography>
                            <Typography variant="body2" fontWeight={700} color="text.secondary">Qty: {item.quantity}</Typography>
                          </Box>
                        ))}
                      </Stack>
                      {f.notes && (
                        <Box sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 1.5, border: '1px solid', borderColor: 'divider' }}>
                          <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>Notes:</Typography>
                          <Typography variant="body2" sx={{ fontStyle: 'italic' }}>{f.notes}</Typography>
                        </Box>
                      )}
                    </Paper>
                    );
                  })}
                </Stack>
              </DetailCard>
            </Box>
          )}

          {order.returns && order.returns.length > 0 && (
            <Box sx={{ mt: 3 }}>
              <DetailCard title="Returns / Replacements">
                <Stack spacing={2}>
                  {order.returns.map((request) => {
                    const currentReturnStatus = normalizeReturnRequestStatus(request.status, request.type);
                    const nextStatuses = RETURN_STATUS_TRANSITIONS[currentReturnStatus] || [];
                    const statusOptions = [currentReturnStatus, ...nextStatuses];
                    const returnRequestAmount = getReturnRequestAmount(request);
                    const refundedForReturn = getRefundedAmountForReturnRequest(order, request.id);
                    const isReturnFullyRefunded = hasFullRefundForReturnRequest(order, request);
                    const remainingReturnRefundable = Math.max(returnRequestAmount - refundedForReturn, 0);
                    const canRefundReturn = request.type === 'return'
                      && ['pickup_completed', 'return_completed'].includes(currentReturnStatus)
                      && !isReturnFullyRefunded
                      && remainingReturnRefundable > 0
                      && refundableAmount > 0;

                    return (
                      <Paper
                        key={request.id}
                        elevation={0}
                        sx={{ p: 2, border: '1px solid', borderColor: 'divider', borderRadius: 2 }}
                      >
                        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap', mb: 1.5 }}>
                          <Box>
                            <Typography variant="subtitle2" fontWeight={800}>
                              {request.type === 'replacement' ? 'Replacement' : 'Return'} request
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {request.reason || 'No reason provided'}
                            </Typography>
                          </Box>
                          <Stack direction="row" spacing={1} alignItems="center">
                            <FormControl size="small" sx={{ minWidth: 190 }}>
                              <Select
                                value={currentReturnStatus}
                                disabled={!canUpdateOrderStatus || nextStatuses.length === 0 || updating}
                                onChange={(event) => handleReturnStatusUpdate(request.id, event.target.value)}
                              >
                                {statusOptions.map((statusOption) => (
                                  <MenuItem key={statusOption} value={statusOption}>
                                    {RETURN_STATUS_LABELS[statusOption] || statusOption}
                                  </MenuItem>
                                ))}
                              </Select>
                            </FormControl>
                            {canRefundReturn && (
                              <Button size="small" variant="outlined" color="error" onClick={() => openReturnRefundDialog(request)} disabled={updating || getOpenRefunds(order).length > 0}>
                                {hasPendingRefundForReturnRequest(order, request.id) ? 'Refund processing' : 'Issue refund'}
                              </Button>
                            )}
                            {request.type === 'return' && isReturnFullyRefunded && (
                              <Chip size="small" color="success" label="Refunded" sx={{ fontWeight: 800 }} />
                            )}
                          </Stack>
                        </Box>
                        <Stack spacing={0.75}>
                          {request.items?.map((item) => (
                            <Box key={item.id} sx={{ display: 'flex', justifyContent: 'space-between', gap: 2 }}>
                              <Typography variant="body2">{item.orderItem?.snapshotName || 'Order item'}</Typography>
                              <Typography variant="body2" fontWeight={700}>Qty: {item.quantity}</Typography>
                            </Box>
                          ))}
                        </Stack>
                      </Paper>
                    );
                  })}
                </Stack>
              </DetailCard>
            </Box>
          )}
        </Grid>

        <Grid item xs={12} md={4} sx={{ minWidth: 0 }}>
          <Stack spacing={2}>
            <DetailCard title="Order Overview">
              <Stack spacing={1.25}>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Customer
                  </Typography>
                  <Typography
                    variant="body2"
                    fontWeight={600}
                    component={canViewCustomers && order.User?.id ? 'button' : 'p'}
                    onClick={canViewCustomers && order.User?.id ? () => navigate(`/admin/customers/${order.User.id}`) : undefined}
                    sx={{
                      p: 0,
                      border: 0,
                      bgcolor: 'transparent',
                      color: canViewCustomers && order.User?.id ? 'primary.main' : 'text.primary',
                      cursor: canViewCustomers && order.User?.id ? 'pointer' : 'default',
                      textAlign: 'left',
                      '&:hover': canViewCustomers && order.User?.id ? { textDecoration: 'underline' } : undefined,
                    }}
                  >
                    {customerName}
                  </Typography>
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Email
                  </Typography>
                  <Typography variant="body2">{order.User?.email || order.shippingAddressSnapshot?.email || 'No email available'}</Typography>
                  {!order.userId && canUpdateOrderStatus && (
                    <Stack spacing={1} sx={{ mt: 1 }}>
                      <TextField
                        fullWidth
                        size="small"
                        type="email"
                        label="Guest email"
                        value={guestContactEmail}
                        onChange={(event) => setGuestContactEmail(event.target.value)}
                        disabled={savingContactEmail}
                        inputProps={{ maxLength: 255 }}
                        helperText="Use the customer's email for delivery updates."
                      />
                      <Button size="small" variant="outlined" onClick={handleSaveGuestEmail} disabled={savingContactEmail || !guestContactEmail.trim() || guestContactEmail.trim() === order.shippingAddressSnapshot?.email}>
                        {savingContactEmail ? 'Saving…' : 'Save email'}
                      </Button>
                    </Stack>
                  )}
                </Box>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block">
                    Order ID
                  </Typography>
                  <Typography variant="body2">{order.id}</Typography>
                </Box>
                {order.notes && (
                  <Box>
                    <Typography variant="caption" color="text.secondary" display="block">
                      Order notes
                    </Typography>
                    <Typography variant="body2">{order.notes}</Typography>
                  </Box>
                )}
              </Stack>
            </DetailCard>

            
            {canUpdateOrderStatus && hasStatusTransitions && (
              <DetailCard title="Update Status">
                <FormControl fullWidth size="small" disabled={updating} sx={{ mb: 2 }}>
                  <InputLabel id="order-status-label">Status</InputLabel>
                  <Select labelId="order-status-label" value={newStatus} label="Status" onChange={(e) => setNewStatus(e.target.value)}>
                    {availableStatuses.map((status) => (
                      <MenuItem key={status} value={status}>
                        {getOrderStatusLabel(status)}
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                {isCancellationSelected && (
                  <TextField
                    label="Cancellation reason"
                    value={cancellationReason}
                    onChange={(event) => setCancellationReason(event.target.value)}
                    helperText="The customer will see this on their order."
                    inputProps={{ maxLength: 500 }}
                    minRows={2}
                    multiline
                    fullWidth
                    required
                    disabled={updating}
                    sx={{ mb: 2 }}
                  />
                )}

                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Only valid next statuses are shown to avoid accidental regressions.
                </Typography>

                <Button
                  variant="contained"
                  fullWidth
                  disabled={updating || newStatus === order.status || (isCancellationSelected && !cancellationReason.trim())}
                  onClick={handleStatusUpdate}
                >
                  {updating ? 'Saving…' : 'Save Status'}
                </Button>
              </DetailCard>
            )}
            

            <DetailCard title="Order Progress">
              {progressSteps.map((step, index) => (
                <ProgressEntry
                  key={step.key}
                  label={step.label}
                  status={step.status}
                  occurredAt={step.occurredAt}
                  last={index === progressSteps.length - 1}
                />
              ))}
            </DetailCard>

            
          </Stack>
        </Grid>
      </Grid>

      <Dialog
        open={codCollectionDialogOpen}
        onClose={() => !updating && setCodCollectionDialogOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Collect COD Payment</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1.5 }}>
              <Box>
                <Typography variant="caption" color="text.secondary">Delivered product amount</Typography>
                <Typography variant="subtitle1" fontWeight={800}>{formatPrice(deliveredItemsAmount)}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">Pending balance</Typography>
                <Typography variant="subtitle1" fontWeight={800}>{formatPrice(codDueAmount)}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">Collected so far</Typography>
                <Typography variant="body2" fontWeight={700}>{formatPrice(codCollectedAmount)}</Typography>
              </Box>
              <Box>
                <Typography variant="caption" color="text.secondary">Order total</Typography>
                <Typography variant="body2" fontWeight={700}>{formatPrice(order?.total || 0)}</Typography>
              </Box>
            </Box>
            <TextField
              autoFocus
              label="Amount customer paid"
              type="number"
              value={codCollectionAmount}
              onChange={(event) => setCodCollectionAmount(event.target.value)}
              inputProps={{ min: 0, max: codDueAmount, step: '0.01' }}
              helperText={`Enter any amount up to ${formatPrice(codDueAmount)}.`}
              fullWidth
            />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCodCollectionDialogOpen(false)} disabled={updating}>
            Cancel
          </Button>
          <Button variant="contained" onClick={handleConfirmCodPayment} disabled={updating}>
            {updating ? 'Saving…' : 'Record Payment'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={Boolean(refundDialogRequest)}
        onClose={() => !updating && closeReturnRefundDialog()}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Issue Return Refund</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            {order?.paymentMethod === 'cod' && (
              <Alert severity="warning">
                COD has no payment gateway to send money back through. Send this amount to the customer first, then enter the transfer reference and confirm below.
              </Alert>
            )}
            <Box>
              <Typography variant="caption" color="text.secondary">
                Returned product limit
              </Typography>
              <Typography variant="subtitle1" fontWeight={800}>
                {formatPrice(
                  refundDialogRequest
                    ? Math.max(
                        getReturnRequestAmount(refundDialogRequest)
                          - getRefundedAmountForReturnRequest(order, refundDialogRequest.id),
                        0
                      )
                    : 0
                )}
              </Typography>
            </Box>
            <Box>
              <Typography variant="caption" color="text.secondary">
                Captured payment available
              </Typography>
              <Typography variant="body2" fontWeight={700}>
                {formatPrice(refundableAmount)}
              </Typography>
            </Box>
            <TextField
              autoFocus
              label="Refund amount"
              type="number"
              value={refundAmount}
              onChange={(event) => setRefundAmount(event.target.value)}
              inputProps={{
                min: 0,
                max: refundDialogRequest
                  ? Math.min(
                      refundableAmount,
                      Math.max(
                        getReturnRequestAmount(refundDialogRequest)
                          - getRefundedAmountForReturnRequest(order, refundDialogRequest.id),
                        0
                      ) || refundableAmount
                    )
                  : 0,
                step: '0.01',
              }}
              helperText="Refunds cannot exceed the returned item amount or the captured payment available."
              fullWidth
            />
            {order?.paymentMethod === 'cod' && (
              <>
                <TextField
                  label="Bank / UPI / cash refund reference"
                  value={offlineRefundReference}
                  onChange={(event) => setOfflineRefundReference(event.target.value)}
                  inputProps={{ maxLength: 255 }}
                  required
                  fullWidth
                />
                <FormControlLabel
                  control={<Checkbox checked={offlineRefundConfirmed} onChange={(event) => setOfflineRefundConfirmed(event.target.checked)} />}
                  label="I have sent this refund to the customer"
                />
              </>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeReturnRefundDialog} disabled={updating}>
            Cancel
          </Button>
          <Button variant="contained" color="error" onClick={handleReturnRefund} disabled={updating || getOpenRefunds(order).length > 0 || (order?.paymentMethod === 'cod' && (!offlineRefundConfirmed || !offlineRefundReference.trim()))}>
            {updating ? 'Processing refund…' : order?.paymentMethod === 'cod' ? 'Record sent refund' : 'Issue refund'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={historyDialogOpen}
        onClose={() => setHistoryDialogOpen(false)}
        maxWidth="md"
        fullWidth
      >
        <DialogTitle
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 2,
            pr: 1,
          }}
        >
          <Stack direction="row" spacing={1} alignItems="center">
            <HistoryIcon fontSize="small" />
            <Typography variant="h6" fontWeight={700}>
              Order History
            </Typography>
            <Chip label={order?.history?.length || 0} size="small" />
          </Stack>
          <IconButton aria-label="Close order history" onClick={() => setHistoryDialogOpen(false)}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers sx={{ p: 0 }}>
          <OrderHistorySection
            history={order?.history || []}
            onAddNote={handleAddNote}
            addingNote={addingNote}
            inDialog
          />
        </DialogContent>
      </Dialog>

      <Dialog open={editDialogOpen} onClose={() => !savingEdit && setEditDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Edit Order {order?.orderNumber}</DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} sx={{ mt: 0.5 }}>
            {canEditAddress ? (
              <>
                <Typography variant="subtitle2" fontWeight={700}>Shipping address</Typography>
                <TextField size="small" label="Full name" value={editForm.fullName || ''} onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))} inputProps={{ maxLength: 255 }} fullWidth />
                <TextField size="small" label="Phone" value={editForm.phone || ''} onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))} inputProps={{ maxLength: 20 }} fullWidth />
                {!order?.userId && (
                  <TextField size="small" type="email" label="Guest email" value={editForm.email || ''} onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))} inputProps={{ maxLength: 255 }} fullWidth />
                )}
                <TextField size="small" label="Address line 1" value={editForm.addressLine1 || ''} onChange={(e) => setEditForm((f) => ({ ...f, addressLine1: e.target.value }))} inputProps={{ maxLength: 255 }} fullWidth />
                <TextField size="small" label="Address line 2" value={editForm.addressLine2 || ''} onChange={(e) => setEditForm((f) => ({ ...f, addressLine2: e.target.value }))} inputProps={{ maxLength: 255 }} fullWidth />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                  <TextField size="small" label="City" value={editForm.city || ''} disabled inputProps={{ maxLength: 100 }} fullWidth />
                  <TextField size="small" label="Postal code" value={editForm.postalCode || ''} disabled inputProps={{ maxLength: 20 }} fullWidth />
                </Stack>
                <Typography variant="caption" color="text.secondary">
                  City, postal code, state and country are locked to preserve shipping eligibility and tax. To change the destination, cancel and re-place the order.
                </Typography>
              </>
            ) : (
              <Alert severity="info">
                The shipping address cannot be changed once a shipment exists or for digital orders. You can still edit the order notes.
              </Alert>
            )}
            <Typography variant="subtitle2" fontWeight={700}>Order notes</Typography>
            <TextField size="small" multiline minRows={2} label="Notes" value={editForm.notes || ''} onChange={(e) => setEditForm((f) => ({ ...f, notes: e.target.value }))} inputProps={{ maxLength: 1000 }} fullWidth />
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditDialogOpen(false)} disabled={savingEdit}>Cancel</Button>
          <Button variant="contained" onClick={handleSaveEdit} disabled={savingEdit}>{savingEdit ? 'Saving…' : 'Save changes'}</Button>
        </DialogActions>
      </Dialog>

      <FulfillmentDialog
        open={fulfillmentDialogOpen}
        onClose={() => { setFulfillmentDialogOpen(false); setShipmentAddressError(''); }}
        orderItems={shippingItems}
        orderDate={order?.createdAt}
        order={order}
        onSave={handleCreateFulfillment}
        loading={fulfillmentLoading}
        addressError={shipmentAddressError}
        notify={notify}
      />
    </Box>
  );
};

export default OrderDetailPage;
