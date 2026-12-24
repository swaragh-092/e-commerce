import { lazy } from 'react';
import { Navigate, Outlet, Route, useLocation } from 'react-router-dom';
import { useMode, useSettings } from '../hooks/useSettings';
import { useAuth } from '../hooks/useAuth';
import { ADMIN_ACCESS_PERMISSIONS, PERMISSIONS, getFirstAccessibleAdminPath } from '../utils/permissions';
import { ProtectedRoute } from './ProtectedRoute';
import { FeatureRoute, LoadingFallback } from './RouteGuards';

const AdminLayout = lazy(() => import('../layouts/AdminLayout'));
const ForgotPasswordPage = lazy(() => import('../pages/storefront/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('../pages/storefront/ResetPasswordPage'));
const GiftCardsPage = lazy(() => import('../pages/admin/GiftCardsPage'));
const AdminLoginPage = lazy(() => import('../pages/admin/AdminLoginPage'));
const DashboardPage = lazy(() => import('../pages/admin/DashboardPage'));
const ProductsManagePage = lazy(() => import('../pages/admin/ProductsManagePage'));
const TrustCardsPage = lazy(() => import('../pages/admin/TrustCardsPage'));
const ProductEditPage = lazy(() => import('../pages/admin/ProductEditPage'));
const CategoriesPage = lazy(() => import('../pages/admin/CategoriesPage'));
const OrdersManagePage = lazy(() => import('../pages/admin/OrdersManagePage'));
const OrderDetailPage = lazy(() => import('../pages/admin/OrderDetailPage'));
const OrderInvoicePage = lazy(() => import('../pages/admin/OrderInvoicePage'));
const CustomersPage = lazy(() => import('../pages/admin/CustomersPage'));
const CustomerDetailPage = lazy(() => import('../pages/admin/CustomerDetailPage'));
const CouponsPage = lazy(() => import('../pages/admin/CouponsPage'));
const ReviewsPage = lazy(() => import('../pages/admin/ReviewsPage'));
const MediaPage = lazy(() => import('../pages/admin/MediaPage'));
const GalleryPage = lazy(() => import('../pages/admin/GalleryPage'));
const SettingsPage = lazy(() => import('../pages/admin/SettingsPage'));
const SupportQueue = lazy(() => import('../pages/admin/SupportAdminPage').then((module) => ({ default: module.SupportQueue })));
const StaffSupportThread = lazy(() => import('../pages/admin/SupportAdminPage').then((module) => ({ default: module.StaffSupportThread })));
const SupportSettings = lazy(() => import('../pages/admin/SupportAdminPage').then((module) => ({ default: module.SupportSettings })));
const FeaturesPage = lazy(() => import('../pages/admin/FeaturesPage'));
const PaymentGatewaysPage = lazy(() => import('../pages/admin/PaymentGatewaysPage'));
const ShippingPage = lazy(() => import('../pages/admin/ShippingPage'));
const AdminAlertsPage = lazy(() => import('../pages/admin/AdminAlertsPage'));
const SaleLabelsPage = lazy(() => import('../pages/admin/SaleLabelsPage'));
const EnquiriesPage = lazy(() => import('../pages/admin/EnquiriesPage'));
const AuditLogPage = lazy(() => import('../pages/admin/AuditLogPage'));
const AttributesPage = lazy(() => import('../pages/admin/AttributesPage'));
const TagsPage = lazy(() => import('../pages/admin/TagsPage'));
const BrandsPage = lazy(() => import('../pages/admin/BrandsPage'));
const AccessControlPage = lazy(() => import('../pages/admin/AccessControlPage'));
const PagesManagePage = lazy(() => import('../pages/admin/PagesManagePage'));
const PageEditPage = lazy(() => import('../pages/admin/PageEditPage'));
const MenuBuilderPage = lazy(() => import('../pages/admin/MenuBuilderPage'));
const ApiBuilderPage = lazy(() => import('../pages/admin/ApiBuilderPage'));
const SeoOverridesPage = lazy(() => import('../pages/admin/SeoOverridesPage'));
const NotificationEventsPage = lazy(() => import('../pages/admin/NotificationEventsPage'));
const ThemeGalleryPage = lazy(() => import('../pages/admin/ThemeGalleryPage'));
const SectionComposerPage = lazy(() => import('../pages/admin/SectionComposerPage'));
const NewsletterSubscribersPage = lazy(() => import('../pages/admin/NewsletterSubscribersPage'));
const BlogsManagePage = lazy(() => import('../pages/admin/BlogsManagePage'));
const BlogEditPage = lazy(() => import('../pages/admin/BlogEditPage'));
const BlogCategoriesPage = lazy(() => import('../pages/admin/BlogCategoriesPage'));
const AdminProfilePage = lazy(() => import('../pages/admin/AdminProfilePage'));
const AnalyticsPage = lazy(() => import('../pages/admin/AnalyticsPage'));

/**
 * Redirects to redirectTo if the current APP_MODE doesn't match the required mode.
 * Use this to guard admin routes that should not exist in catalog mode.
 */
const ModeRoute = ({ requiredMode, redirectTo = '/admin' }) => {
  const currentMode = useMode();
  return currentMode === requiredMode ? <Outlet /> : <Navigate to={redirectTo} replace />;
};

const LegacySectionsRedirect = () => {
  const location = useLocation();
  return (
    <Navigate
      to={{ pathname: '/admin/store-designer', search: location.search, hash: location.hash }}
      replace
    />
  );
};

const AdminIndex = () => {
  const { user, hasPermission } = useAuth();
  const { features } = useSettings();

  if (hasPermission(PERMISSIONS.DASHBOARD_VIEW)) {
    return <DashboardPage />;
  }

  if (!features) return <LoadingFallback />;
  const adminEntryPath = getFirstAccessibleAdminPath(user, features);
  if (adminEntryPath && adminEntryPath !== '/admin') {
    return <Navigate to={adminEntryPath} replace />;
  }

  return <Navigate to="/" replace />;
};

export const adminRoutes = (
  <>
    {/* Admin Login Route */}
    <Route path="/admin/login" element={<AdminLoginPage />} />
    <Route path="/admin/forgot-password" element={<ForgotPasswordPage admin />} />
    <Route path="/admin/reset-password" element={<ResetPasswordPage admin />} />

    {/* Admin Routes — permission-gated foundation */}
    <Route path="/admin" element={<ProtectedRoute permissions={ADMIN_ACCESS_PERMISSIONS} />}>
      {/* Standalone pages without AdminLayout */}
      <Route element={<ProtectedRoute permission={PERMISSIONS.ORDERS_READ} />}>
        <Route path="orders/:id/invoice" element={<OrderInvoicePage />} />
      </Route>

      <Route element={<AdminLayout />}>
        <Route path="notifications" element={<AdminAlertsPage />} />
        <Route path="notifications/preferences" element={<AdminAlertsPage />} />
        <Route path="notifications/assigned" element={<AdminAlertsPage />} />
        <Route index element={<AdminIndex />} />
        <Route path="profile" element={<AdminProfilePage />} />
        <Route element={<FeatureRoute feature="analytics" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.DASHBOARD_VIEW} />}>
            <Route path="analytics" element={<AnalyticsPage />} />
          </Route>
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.PRODUCTS_READ} />}>
          <Route path="products" element={<ProductsManagePage />} />
        </Route>
        <Route element={<ProtectedRoute permissions={[PERMISSIONS.BRANDS_READ, PERMISSIONS.BRANDS_MANAGE, PERMISSIONS.PRODUCTS_READ]} />}>
          <Route path="brands" element={<BrandsPage />} />
        </Route>
        <Route element={<ProtectedRoute permissions={[PERMISSIONS.PRODUCTS_READ, PERMISSIONS.PRODUCTS_CREATE, PERMISSIONS.PRODUCTS_UPDATE]} />}>
          <Route path="tags" element={<TagsPage />} />
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.PRODUCTS_CREATE} />}>
          <Route path="products/new" element={<ProductEditPage />} />
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.PRODUCTS_UPDATE} />}>
          <Route path="products/:id/edit" element={<ProductEditPage />} />
          <Route path="trust-cards" element={<TrustCardsPage />} />
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.CATEGORIES_READ} />}>
          <Route path="categories" element={<CategoriesPage />} />
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.ATTRIBUTES_READ} />}>
          <Route path="attributes" element={<AttributesPage />} />
        </Route>
        {/* Staff retain access to existing orders after new purchases are disabled. */}
        <Route element={<ProtectedRoute permission={PERMISSIONS.ORDERS_READ} />}>
          <Route path="orders" element={<OrdersManagePage />} />
          <Route path="orders/:id" element={<OrderDetailPage />} />
        </Route>
        <Route element={<FeatureRoute feature="customers" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.CUSTOMERS_READ} />}>
            <Route path="customers" element={<CustomersPage />} />
            <Route path="customers/:id" element={<CustomerDetailPage />} />
          </Route>
        </Route>
        {/* Staff can manage existing campaigns after customer coupon use is disabled. */}
        <Route element={<ProtectedRoute permission={PERMISSIONS.COUPONS_READ} />}>
          <Route path="coupons" element={<CouponsPage />} />
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.SUPPORT_READ} />}>
          <Route path="support" element={<SupportQueue />} />
          <Route path="support/:id" element={<StaffSupportThread />} />
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.SETTINGS_MANAGE} />}>
          <Route path="support-settings" element={<SupportSettings />} />
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.ENQUIRIES_READ} />}>
          <Route path="enquiries" element={<EnquiriesPage />} />
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.REVIEWS_READ} />}>
          <Route path="reviews" element={<ReviewsPage />} />
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.MEDIA_READ} />}>
          <Route path="media" element={<MediaPage />} />
        </Route>
        <Route element={<ProtectedRoute permissions={[PERMISSIONS.SETTINGS_READ, PERMISSIONS.NOTIFICATIONS_MANAGE]} />}>
          <Route path="email-templates" element={<NotificationEventsPage />} />
        </Route>
        <Route element={<FeatureRoute feature="gallery" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.GALLERY_READ} />}>
            <Route path="gallery" element={<GalleryPage />} />
          </Route>
        </Route>
        <Route element={<FeatureRoute feature="newsletter" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permissions={[PERMISSIONS.NEWSLETTER_READ, PERMISSIONS.NEWSLETTER_SUBSCRIBERS_READ]} />}>
            <Route path="newsletter" element={<NewsletterSubscribersPage />} />
          </Route>
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.SETTINGS_READ} />}>
          <Route path="settings" element={<SettingsPage />} />
          <Route path="sections" element={<LegacySectionsRedirect />} />
        </Route>
        <Route element={<FeatureRoute feature="seo" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.SETTINGS_READ} />}>
            <Route path="seo-overrides" element={<SeoOverridesPage />} />
          </Route>
        </Route>
        <Route element={<FeatureRoute feature="themes" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.SETTINGS_READ} />}>
            <Route path="themes" element={<ThemeGalleryPage />} />
          </Route>
          <Route element={<ProtectedRoute permission={PERMISSIONS.SETTINGS_MANAGE} />}>
            <Route path="store-designer" element={<SectionComposerPage />} />
          </Route>
        </Route>
        <Route element={<ProtectedRoute role="super_admin" />}>
          <Route path="features" element={<FeaturesPage />} />
        </Route>
        <Route element={<ModeRoute requiredMode="ecommerce" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.GIFT_CARDS_READ} />}>
            <Route path="gift-cards" element={<GiftCardsPage />} />
          </Route>
          <Route element={<FeatureRoute feature="payments" surface="admin" redirectTo="/admin" />}>
            <Route element={<ProtectedRoute permission={PERMISSIONS.SETTINGS_READ} />}>
              <Route path="payment-gateways" element={<PaymentGatewaysPage />} />
            </Route>
          </Route>
          <Route element={<FeatureRoute feature="shipping" surface="admin" redirectTo="/admin" />}>
            <Route element={<ProtectedRoute permission={PERMISSIONS.SETTINGS_MANAGE} />}>
              <Route path="shipping" element={<ShippingPage />} />
            </Route>
          </Route>
          <Route element={<ProtectedRoute permission={PERMISSIONS.SETTINGS_READ} />}>
            <Route path="sale-labels" element={<SaleLabelsPage />} />
          </Route>
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.AUDIT_READ} />}>
          <Route path="audit-log" element={<AuditLogPage />} />
        </Route>
        <Route element={<FeatureRoute feature="pages" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.PAGES_READ} />}>
            <Route path="pages" element={<PagesManagePage />} />
          </Route>
        </Route>
        <Route element={<FeatureRoute feature="blogs" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.BLOGS_READ} />}>
            <Route path="blogs" element={<BlogsManagePage />} />
            <Route path="blogs/categories" element={<BlogCategoriesPage />} />
          </Route>
        </Route>
        <Route element={<ProtectedRoute permission={PERMISSIONS.MENUS_READ} />}>
          <Route path="menus" element={<MenuBuilderPage />} />
        </Route>
        <Route element={<FeatureRoute feature="apiBuilder" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.API_BUILDER_READ} />}>
            <Route path="api-builder" element={<ApiBuilderPage />} />
          </Route>
        </Route>
        <Route element={<FeatureRoute feature="pages" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.PAGES_MANAGE} />}>
            <Route path="pages/new" element={<PageEditPage />} />
            <Route path="pages/:id/edit" element={<PageEditPage />} />
          </Route>
        </Route>
        <Route element={<FeatureRoute feature="blogs" surface="admin" redirectTo="/admin" />}>
          <Route element={<ProtectedRoute permission={PERMISSIONS.BLOGS_MANAGE} />}>
            <Route path="blogs/new" element={<BlogEditPage />} />
            <Route path="blogs/:id/edit" element={<BlogEditPage />} />
          </Route>
        </Route>
        <Route
          path="access-control"
          element={(
            <ProtectedRoute
              permissions={[
                PERMISSIONS.ROLES_READ,
                PERMISSIONS.ROLES_MANAGE,
                PERMISSIONS.SYSTEM_ROLES_MANAGE,
                PERMISSIONS.USERS_ASSIGN_ROLES,
              ]}
            />
          )}
        >
          <Route index element={<AccessControlPage />} />
        </Route>
      </Route>
    </Route>
  </>
);
