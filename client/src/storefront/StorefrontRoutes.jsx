import { lazy } from 'react';
import { Outlet, Route, useLocation } from 'react-router-dom';
import { useFeatureVisible, useFeaturesResolved, useSettings } from '../hooks/useSettings';
import { ProtectedRoute } from '../routes/ProtectedRoute';
import { FeatureRoute, LoadingFallback } from '../routes/RouteGuards';
import { StorefrontTemplate } from '../components/storefront/TemplateBlocks';
import { getCmsPageSlug, getDesignPage, getStorefrontDesign } from '../utils/storefrontDesign';
import { isReadOnlyStorefrontPreview } from '../utils/previewStorage';
import { PERMISSIONS } from '../utils/permissions';

const RoutedProductRows = lazy(() => import('../components/storefront/sections/PageProductRows').then((module) => ({ default: module.RoutedProductRows })));
const StoreLayout = lazy(() => import('../layouts/StoreLayout'));
const LoginPage = lazy(() => import('../pages/storefront/LoginPage'));
const RegisterPage = lazy(() => import('../pages/storefront/RegisterPage'));
const ForgotPasswordPage = lazy(() => import('../pages/storefront/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('../pages/storefront/ResetPasswordPage'));
const VerifyEmailPage = lazy(() => import('../pages/storefront/VerifyEmailPage'));
const VerifyEmailChangePage = lazy(() => import('../pages/storefront/VerifyEmailChangePage'));
const OAuthCallbackPage = lazy(() => import('../pages/storefront/OAuthCallbackPage'));
const HelpPage = lazy(() => import('../pages/storefront/SupportPage').then((module) => ({ default: module.HelpPage })));
const SupportAccessPage = lazy(() => import('../pages/storefront/SupportPage').then((module) => ({ default: module.SupportAccessPage })));
const CustomerSupportThread = lazy(() => import('../pages/storefront/SupportPage').then((module) => ({ default: module.CustomerSupportThread })));
const CustomerSupportList = lazy(() => import('../pages/storefront/SupportPage').then((module) => ({ default: module.CustomerSupportList })));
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
const GuestDownloadsPage = lazy(() => import('../pages/storefront/GuestDownloadsPage'));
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

const StaticPageView = lazy(() => import('../pages/storefront/StaticPageView'));
const NewsletterUnsubscribePage = lazy(() => import('../pages/storefront/NewsletterUnsubscribePage'));
const NewsletterConfirmPage = lazy(() => import('../pages/storefront/NewsletterConfirmPage'));
const StoreGalleryPage = lazy(() => import('../pages/storefront/GalleryPage'));
const SalePage = lazy(() => import('../pages/storefront/SalePage'));
const EnquiryListPage = lazy(() => import('../pages/storefront/EnquiryListPage'));
const EnquiryReceiptPage = lazy(() => import('../pages/storefront/EnquiryListPage').then((module) => ({ default: module.EnquiryReceiptPage })));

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

export const storefrontRoutes = (
  <Route path="/" element={<StoreLayout />}>
    <Route index element={<HomePage />} />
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

    {!isReadOnlyStorefrontPreview && <Route path="help" element={<HelpPage />} />}
    {!isReadOnlyStorefrontPreview && <Route path="help/access" element={<SupportAccessPage />} />}
    {!isReadOnlyStorefrontPreview && <Route path="help/requests/:id" element={<CustomerSupportThread />} />}

    {/* Auth */}
    <Route path="login" element={<LoginPage />} />
    <Route path="downloads" element={<GuestDownloadsPage />} />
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
      {!isReadOnlyStorefrontPreview && <Route path="account/support" element={<CustomerSupportList />} />}
      <Route path="account/orders/link-guest" element={<LinkGuestOrdersPage />} />
      <Route element={<FeatureRoute feature="orders" />}>
        <Route path="account/orders/:id" element={<StoreOrderDetailPage />} />
        <Route path="account/orders/:id/invoice" element={<StorefrontOrderInvoicePage />} />
        <Route path="orders" element={<RoutedProductRows page="orders"><AllOrdersPage /></RoutedProductRows>} />
      </Route>
      <Route path="profile" element={<RoutedProductRows page="account"><AccountPage /></RoutedProductRows>} />
    </Route>

    <Route path="*" element={<StorefrontFallback />} />
  </Route>
);
