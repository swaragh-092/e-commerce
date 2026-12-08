import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EnquiryModal from '../../../components/storefront/EnquiryModal';
import { AuthContext } from '../../../context/AuthContext';
import { SettingsContext } from '../../../context/ThemeContext';
import LoginPage from '../../../pages/storefront/LoginPage';
import OAuthCallbackPage from '../../../pages/storefront/OAuthCallbackPage';
import api from '../../../services/api';
import { saveOAuthReturnPath } from '../../../utils/loginReturnPath';

vi.mock('../../../services/authService', () => ({ default: { completeGoogleOAuth: vi.fn().mockResolvedValue(undefined) } }));
vi.mock('../../../services/api', () => ({ default: { post: vi.fn() } }));
vi.mock('../../../context/NotificationContext', () => ({ useNotification: () => ({ notify: vi.fn() }) }));

const product = { id: 'product-1', name: 'Marigold', selectedVariant: { id: 'variant-1' } };
const productPath = '/products/marigold?variant=variant-1#details';
const shopper = {
  id: 'customer-1', firstName: 'Test', lastName: 'Customer', email: 'account@example.com', profile: { phone: '9840012345' },
};
const login = vi.fn();
const verifyTwoFactor = vi.fn();
const finalizeAuthenticatedSession = vi.fn();

const ProductEnquiry = () => {
  const { pathname, search, hash } = useLocation();
  return (
    <>
      <output>{pathname}{search}{hash}</output>
      <EnquiryModal open product={product} onClose={() => {}} />
    </>
  );
};

const enquiryView = ({ required, signedIn = false, user, initialPath = productPath }) => (
  <MemoryRouter initialEntries={[initialPath]}>
    <AuthContext.Provider value={{ isAuthenticated: signedIn, user, login, verifyTwoFactor, finalizeAuthenticatedSession }}>
      <SettingsContext.Provider value={{ settings: {}, features: { requireLoginForEnquiry: required } }}>
        <Routes>
          <Route path="/products/marigold" element={<ProductEnquiry />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/oauth/callback" element={<OAuthCallbackPage />} />
        </Routes>
      </SettingsContext.Provider>
    </AuthContext.Provider>
  </MemoryRouter>
);
const view = (options) => render(enquiryView(options));

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

describe('Enquiry sign-in prompt', () => {
  it('replaces the guest form with a login action and returns to the selected variant', async () => {
    login.mockResolvedValue({ user: { email: 'account@example.com' } });
    view({ required: true });
    expect(screen.getByText('Log in to submit an enquiry.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Submit' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('link', { name: 'Log in' }));
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'account@example.com' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password' } });
    fireEvent.click(screen.getByRole('button', { name: 'Log In' }));
    expect(await screen.findByText(productPath)).toBeInTheDocument();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('restores the selected variant after the Google sign-in redirect', async () => {
    finalizeAuthenticatedSession.mockResolvedValue({});
    saveOAuthReturnPath(productPath);
    view({ required: true, signedIn: true, initialPath: '/oauth/callback' });
    expect(await screen.findByText(productPath)).toBeInTheDocument();
  });

  it('restores the selected variant after Google sign-in with two-factor authentication', async () => {
    verifyTwoFactor.mockResolvedValue({ user: { email: 'account@example.com' } });
    saveOAuthReturnPath(productPath);
    view({ required: true, initialPath: '/login#requiresTwoFactor=true&tempToken=test-token' });
    fireEvent.change(screen.getByPlaceholderText('000000'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByText(productPath)).toBeInTheDocument();
    expect(verifyTwoFactor).toHaveBeenCalledWith('test-token', '123456', false);
  });

  it.each([[true, true], [false, false]])('allows an editable reply email with required=%s and signedIn=%s', async (required, signedIn) => {
    api.post.mockResolvedValue({});
    view({ required, signedIn, user: signedIn ? shopper : undefined });
    fireEvent.change(screen.getByLabelText(/name/i), { target: { value: 'Test Customer' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'purchasing@example.com' } });
    fireEvent.change(screen.getByLabelText(/message/i), { target: { value: 'Please send details.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/enquiries', expect.objectContaining({
      email: 'purchasing@example.com', productId: product.id, variantId: product.selectedVariant.id,
    })));
    expect(await screen.findByText(/submitted successfully/i)).toBeInTheDocument();
  });
});

describe('Enquiry contact details', () => {
  it.each([true, false])('prefills a signed-in shopper’s contact details with login required=%s', async (required) => {
    api.post.mockResolvedValue({});
    view({ required, signedIn: true, user: shopper });
    expect(screen.getByRole('textbox', { name: /^name/i })).toHaveValue('Test Customer');
    expect(screen.getByRole('textbox', { name: /^email/i })).toHaveValue('account@example.com');
    expect(screen.getByRole('textbox', { name: /^phone/i })).toHaveValue('9840012345');
    fireEvent.change(screen.getByRole('textbox', { name: /^message/i }), { target: { value: 'Please send details.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/enquiries', expect.objectContaining({
      name: 'Test Customer', email: 'account@example.com', phone: '9840012345', message: 'Please send details.',
    })));
  });

  it('keeps edited contact details during a profile refresh and clears the draft on sign-out', () => {
    const { rerender } = view({ required: false, signedIn: true, user: shopper });
    fireEvent.change(screen.getByRole('textbox', { name: /^email/i }), { target: { value: 'purchasing@example.com' } });
    fireEvent.change(screen.getByRole('textbox', { name: /^phone/i }), { target: { value: '' } });
    rerender(enquiryView({ required: false, signedIn: true, user: { ...shopper, firstName: 'Updated' } }));
    expect(screen.getByRole('textbox', { name: /^name/i })).toHaveValue('Updated Customer');
    expect(screen.getByRole('textbox', { name: /^email/i })).toHaveValue('purchasing@example.com');
    expect(screen.getByRole('textbox', { name: /^phone/i })).toHaveValue('');

    rerender(enquiryView({ required: false, signedIn: false, user: shopper }));
    expect(screen.getByRole('textbox', { name: /^name/i })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: /^email/i })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: /^phone/i })).toHaveValue('');
  });

  it('leaves the reply email and optional phone blank when saved values are unusable', () => {
    view({ required: true, signedIn: true, user: {
      ...shopper, lastName: '', email: '1234567890123@phone.local', profile: { phone: '1234567890123' },
    } });
    expect(screen.getByRole('textbox', { name: /^name/i })).toHaveValue('Test');
    expect(screen.getByRole('textbox', { name: /^email/i })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: /^phone/i })).toHaveValue('');
  });
});
