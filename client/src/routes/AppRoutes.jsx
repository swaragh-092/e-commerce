import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Alert, AlertTitle, Box, CircularProgress } from '@mui/material';
import { useFeatureVisible, useFeaturesResolved, useMode, useSettings } from '../hooks/useSettings';
import { Outlet } from 'react-router-dom';

// Layouts
const RoutedProductRows = lazy(() => import('../components/storefront/sections/PageProductRows').then((module) => ({ default: module.RoutedProductRows })));
const StoreLayout = lazy(() => import('../layouts/StoreLayout'));
const AdminLayout = lazy(() => import('../layouts/AdminLayout'));
import { ProtectedRoute } from './ProtectedRoute';
import { ADMIN_ACCESS_PERMISSIONS, PERMISSIONS, getFirstAccessibleAdminPath } from '../utils/permissions';
import { StorefrontTemplate } from '../components/storefront/TemplateBlocks';
import { getCmsPageSlug, getDesignPage, getStorefrontDesign } from '../utils/storefrontDesign';
import { useAuth } from '../hooks/useAuth';
import { isReadOnlyStorefrontPreview } from '../utils/previewStorage';

const LoadingFallback = () => (
  <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '50vh' }}>
    <CircularProgress />
  </Box>
);

/**
 * Redirects to /products if a feature is disabled in the current mode.
 * Use this to guard storefront routes that don't apply in catalog mode.
 * Waits for the resolved feature map before redirecting so a deep link is not
 * bounced while server state is still loading.
 */
const FeatureRoute = ({ feature, surface = 'storefront', redirectTo = '/products' }) => {
  const { search } = useLocation();
  const featuresResolved = useFeaturesResolved();
  const enabled = useFeatureVisible(feature, surface);
  if (!featuresResolved) return <LoadingFallback />;
  if (enabled) return <Outlet />;
  if (surface === 'storefront' && window.parent !== window && new URLSearchParams(search).get('previewMode') === '1') {
    const label = feature === 'cart' ? 'Cart' : feature.charAt(0).toUpperCase() + feature.slice(1);
    return <Box sx={{ p: { xs: 2, sm: 4 } }}>
      <Alert severity="info" variant="outlined" sx={{ maxWidth: 480, mx: 'auto' }}>
        <AlertTitle>{label} preview unavailable</AlertTitle>
        {label} is disabled on this storefront. You can still edit its design settings.
      </Alert>
    </Box>;
  }
  return <Navigate to={redirectTo} replace />;
};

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

// Storefront pages
const LoginPage = lazy(() => import('../pages/storefront/LoginPage'));
const RegisterPage = lazy(() => import('../pages/storefront/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('../pages/storefront/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('../pages/storefront/ResetPasswordPage'));
const VerifyEmailPage = lazy(() => import('../pages/storefront/VerifyEmailPage'));
const VerifyEmailChangePage = lazy(() => import('../pages/storefront/VerifyEmailChangePage'));
const OAuthCallbackPage = lazy(() => import('../pages/storefront/OAuthCallbackPage'));
const AccountPage = lazy(() => import('../pages/storefront/AccountPage'));
const MyEnquiriesPage = lazy(() => import('../pages/storefront/MyEnquiriesPage'));
const AllOrdersPage = lazy(() => import('../pages/storefront/AllOrdersPage/index'));
const StoreOrderDetailPage = lazy(() => import('../pages/storefront/OrderDetailPage'));
const StorefrontOrderInvoicePage = lazy(() => import('../pages/storefront/OrderInvoicePage'));
const LinkGuestOrdersPage = lazy(() => import('../pages/storefront/LinkGuestOrdersPage'));
const WishlistPage = lazy(() => import('../pages/storefront/WishlistPage'));
const ProductDetailPage = lazy(() => import('../pages/storefront/ProductDetailPage'));
const TagPage = lazy(() => import('../pages/storefront/TagPage'));
const ProductListPage = lazy(() => import('../pages/storefront/ProductListPage'));
const CategoryPage = lazy(() => import('../pages/storefront/CategoryPage'));
const CartPage = lazy(() => import('../pages/storefront/CartPage'));
const GiftCardPage = lazy(() => import('../pages/storefront/GiftCardPage'));
const GiftCardsPage = lazy(() => import('../pages/admin/GiftCardsPage'));
const CheckoutPage = lazy(() => import('../pages/storefront/CheckoutPage'));
const PaymentPage = lazy(() => import('../pages/storefront/PaymentPage'));
const PaymentSuccessPage = lazy(() => import('../pages/storefront/PaymentSuccessPage'));
const PaymentFailurePage = lazy(() => import('../pages/storefront/PaymentFailurePage'));
const HomePage = lazy(() => import('../pages/storefront/HomePage'));
const SearchResultsPage = lazy(() => import('../pages/storefront/SearchResultsPage'));
const StoreBrandsPage = lazy(() => import('../pages/storefront/BrandsPage'));
const BrandDetailPage = lazy(() => import('../pages/storefront/BrandDetailPage'));
const BlogsPage = lazy(() => import('../pages/storefront/BlogsPage'));
const BlogDetailPage = lazy(() => import('../pages/storefront/BlogDetailPage'));
const NotFoundPage = lazy(() => import('../pages/storefront/NotFoundPage'));
const DesignPage = lazy(() => import('../pages/storefront/DesignPage'));

function StorefrontFallback() {
  const { pathname } = useLocation();
  const { settings } = useSettings();
  const enabled = useFeatureVisible('pages');
  const resolved = useFeaturesResolved();
  const document = getStorefrontDesign(settings);
  const page = getDesignPage(document, pathname);
  if (!resolved) return <LoadingFallback />;
  if (enabled && page) return <DesignPage key={pathname} page={page} document={document} />;
  const cmsSlug = enabled && getCmsPageSlug(pathname);
  if (cmsSlug) return <StaticPageView key={cmsSlug} slug={cmsSlug} canonicalize notFound={<StorefrontNotFound />} />;
  return <StorefrontNotFound />;
}

function StorefrontNotFound() {
  return (
    <StorefrontTemplate page="not-found">
      <RoutedProductRows page="not-found"><NotFoundPage /></RoutedProductRows>
    </StorefrontTemplate>
  );
}

// Admin pages
const AdminLoginPage = lazy(() => import('../pages/admin/AdminLoginPage'));
const DashboardPage = lazy(() => import('../pages/admin/DashboardPage'));
const ProductsManagePage = lazy(() => import('../pages/admin/ProductsManagePage'));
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
const StaticPageView = lazy(() => import('../pages/storefront/StaticPageView'));
const BlogsManagePage = lazy(() => import('../pages/admin/BlogsManagePage'));
const BlogEditPage = lazy(() => import('../pages/admin/BlogEditPage'));
const BlogCategoriesPage = lazy(() => import('../pages/admin/BlogCategoriesPage'));
const AdminProfilePage = lazy(() => import('../pages/admin/AdminProfilePage'));
const AnalyticsPage = lazy(() => import('../pages/admin/AnalyticsPage'));

const Home = () => <HomePage />;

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

const NewsletterUnsubscribePage = lazy(() => import('../pages/storefront/NewsletterUnsubscribePage'));
const NewsletterConfirmPage = lazy(() => import('../pages/storefront/NewsletterConfirmPage'));
const StoreGalleryPage = lazy(() => import('../pages/storefront/GalleryPage'));
const SalePage = lazy(() => import('../pages/storefront/SalePage'));
const EnquiryListPage = lazy(() => import('../pages/storefront/EnquiryListPage'));
const EnquiryReceiptPage = lazy(() => import('../pages/storefront/EnquiryListPage').then((module) => ({ default: module.EnquiryReceiptPage })));

const AppRoutes = () => (
  <Suspense fallback={<LoadingFallback />}>
    <Routes>
      {/* Storefront Routes */}
      <Route path="/" element={<StoreLayout />}>
        <Route index element={<Home />} />
        <Route path="products" element={<RoutedProductRows page="collection"><ProductListPage /></RoutedProductRows>} />
        <Route path="tags/:slug" element={<TagPage />} />
        <Route path="products/:slug" element={<RoutedProductRows page="product"><ProductDetailPage /></RoutedProductRows>} />
        <Route path="product/:slug" element={<RoutedProductRows page="product"><ProductDetailPage /></RoutedProductRows>} />
        <Route path="category/:categorySlug" element={<RoutedProductRows page="category"><CategoryPage /></RoutedProductRows>} />
        <Route element={<FeatureRoute feature="pages" />}>
          <Route path="p/:slug" element={<StaticPageView canonicalize notFound={<StorefrontNotFound />} />} />
        </Route>
        <Route path="search" element={<RoutedProductRows page="search"><SearchResultsPage /></RoutedProductRows>} />
        <Route element={<FeatureRoute feature="brands" />}>
          <Route path="brands" element={<RoutedProductRows page="brand"><StoreBrandsPage /></RoutedProductRows>} />
          <Route path="brands/:slug" element={<RoutedProductRows page="brand"><BrandDetailPage /></RoutedProductRows>} />
        </Route>
        <Route element={<FeatureRoute feature="blogs" />}>
          <Route path="blogs" element={<RoutedProductRows page="blog"><BlogsPage /></RoutedProductRows>} />
          <Route path="blogs/:slug" element={<RoutedProductRows page="blog"><BlogDetailPage /></RoutedProductRows>} />
          <Route path="resources" element={<RoutedProductRows page="blog"><BlogsPage /></RoutedProductRows>} />
          <Route path="resources/:slug" element={<RoutedProductRows page="blog"><BlogDetailPage /></RoutedProductRows>} />
        </Route>
        <Route element={<FeatureRoute feature="gallery" />}>
          <Route path="gallery" element={<StoreGalleryPage />} />
          <Route path="gallery/:slug" element={<StoreGalleryPage />} />
        </Route>
        <Route element={<FeatureRoute feature="pricing" />}>
          <Route path="sale" element={<SalePage />} />
        </Route>
        <Route element={<FeatureRoute feature="wishlist" />}>
          <Route path="wishlist" element={<RoutedProductRows page="wishlist"><WishlistPage /></RoutedProductRows>} />
        </Route>
        <Route element={<FeatureRoute feature="enquiry" />}>
          <Route path="enquiry-list" element={<EnquiryListPage />} />
          <Route path="thank-you" element={<EnquiryReceiptPage />} />
        </Route>

        {/* Auth */}
        <Route path="login" element={<LoginPage />} />
        <Route path="register" element={<RegisterPage />} />
        <Route path="newsletter/unsubscribe" element={<NewsletterUnsubscribePage />} />
        <Route path="newsletter/confirm" element={<NewsletterConfirmPage />} />
        <Route path="forgot-password" element={<ForgotPasswordPage />} />
        <Route path="reset-password" element={<ResetPasswordPage />} />
        <Route path="verify-email" element={<VerifyEmailPage />} />
        <Route path="verify-email-change" element={<VerifyEmailChangePage />} />
        <Route path="oauth/callback" element={<OAuthCallbackPage />} />

        {/* Feature-gated: cart & checkout — hidden in catalog mode */}
        <Route element={<FeatureRoute feature="cart" />}>
          <Route path="cart" element={<RoutedProductRows page="cart"><CartPage /></RoutedProductRows>} />
        </Route>
        <Route element={<FeatureRoute feature="checkout" />}>
          <Route path="gift-cards" element={<GiftCardPage />} />
          <Route path="checkout" element={<RoutedProductRows page="checkout"><CheckoutPage /></RoutedProductRows>} />
          <Route path="payment/:orderId" element={<PaymentPage />} />
          <Route path="payment/success" element={<PaymentSuccessPage />} />
          <Route path="payment/failure" element={<PaymentFailurePage />} />
        </Route>

        {/* Protected Storefront */}
        <Route element={isReadOnlyStorefrontPreview ? <Outlet /> : <ProtectedRoute permission={PERMISSIONS.ACCOUNT_SELF} />}>
          <Route path="account/enquiries" element={<MyEnquiriesPage preview={isReadOnlyStorefrontPreview} />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route path="account" element={<RoutedProductRows page="account"><AccountPage /></RoutedProductRows>} />
          <Route element={<FeatureRoute feature="orders" />}>
            <Route path="account/orders/link-guest" element={<LinkGuestOrdersPage />} />
            <Route path="account/orders/:id" element={<StoreOrderDetailPage />} />
            <Route path="account/orders/:id/invoice" element={<StorefrontOrderInvoicePage />} />
            <Route path="orders" element={<RoutedProductRows page="orders"><AllOrdersPage /></RoutedProductRows>} />
          </Route>
          <Route path="profile" element={<RoutedProductRows page="account"><AccountPage /></RoutedProductRows>} />
        </Route>

        <Route path="*" element={<StorefrontFallback />} />
      </Route>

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
    </Routes>
  </Suspense>
);


export default AppRoutes;
