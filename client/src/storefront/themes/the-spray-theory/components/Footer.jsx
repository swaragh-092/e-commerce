import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useFeature, useSettings } from '../../../../hooks/useSettings';
import { useStorefrontFooterLinks } from '../../../../hooks/useStorefrontFooterLinks';
import newsletterService from '../../../../services/newsletterService';
import { getApiErrorMessage } from '../../../../utils/apiErrors';
import { isReadOnlyStorefrontPreview } from '../../../../utils/previewStorage';
import { StoreIdentity, StoreLink, storeIdentity } from './Navigation';
import { useCatalogueCategories } from './catalogue';

export default function Footer({ settings }) {
  const [status, setStatus] = useState({ busy: false, text: '', error: false });
  const showNewsletter = useFeature('newsletter');
  const { settings: store } = useSettings();
  const { allLinks } = useStorefrontFooterLinks();
  const { categories } = useCatalogueCategories();
  const footer = store?.footer || {};
  const identity = storeIdentity(store);
  if (footer.enabled === false) return null;

  const socialLinks = footer.showSocial ? [
    [footer.instagram || settings.instagram, 'Instagram', 'instagram'],
    [footer.facebook || settings.facebook, 'Facebook', 'facebook-f'],
    [footer.twitter, 'Twitter', 'twitter'],
    [footer.youtube, 'YouTube', 'youtube'],
    [footer.linkedin, 'LinkedIn', 'linkedin-in'],
    [settings.pinterest, 'Pinterest', 'pinterest-p'],
  ].filter(([url]) => url) : [];
  const showContact = footer.showContact && Boolean(footer.email || footer.phone || footer.address || settings.whatsapp);
  const copyright = (footer.copyright || '© {year} {storeName}. All rights reserved.')
    .replaceAll('{year}', new Date().getFullYear()).replaceAll('{storeName}', identity.name);
  const subscribe = async event => {
    event.preventDefault();
    if (status.busy || isReadOnlyStorefrontPreview) return;
    const form = event.currentTarget;
    const email = new FormData(form).get('email')?.trim();
    if (!email) return;
    setStatus({ busy: true, text: '', error: false });
    try {
      const result = await newsletterService.subscribe(email, 'footer');
      form.reset();
      const text = result?.alreadySubscribed ? 'You’re already subscribed.'
        : result?.confirmationQueued === false ? 'Your subscription was saved. The confirmation email could not be sent.'
          : 'Check your email to confirm your subscription.';
      setStatus({ busy: false, text, error: result?.confirmationQueued === false });
    } catch (error) {
      setStatus({ busy: false, text: getApiErrorMessage(error, 'We could not save your subscription.'), error: true });
    }
  };

  return <footer className="spray-theory-footer tst-footer" data-store-component="footer"
    style={{ backgroundColor: footer.bgColor || undefined, color: footer.fgColor || undefined }}>
    <div className="fluid-container">
      <div className="footer-columns-grid">
        <div className="footer-col-about">
          <Link to="/" className="footer-brand"><StoreIdentity {...identity} tagline={settings.wordmarkTagline} /></Link>
          {footer.tagline && <p className="footer-bio">{footer.tagline}</p>}
          {socialLinks.length > 0 && <div className="footer-social-links">
            {socialLinks.map(([url, label, icon]) => <StoreLink key={label} to={url} newTab aria-label={label}>
              <i aria-hidden="true" className={`fa-brands fa-${icon}`} />
            </StoreLink>)}
          </div>}
        </div>
        {footer.showLinks !== false && categories.length > 0 && <div className="footer-col-nav">
          <h2 className="footer-heading">Categories</h2>
          <ul className="footer-links">{categories.slice(0, 6).map(category => <li key={category.id}>
            <Link to={`/products?category=${encodeURIComponent(category.slug)}`}>{category.name}</Link>
          </li>)}</ul>
        </div>}
        {footer.showLinks !== false && allLinks.length > 0 && <div className="footer-col-nav">
          <h2 className="footer-heading">{footer.linksTitle || 'Quick Links'}</h2>
          <ul className="footer-links">{allLinks.map(link => <li key={JSON.stringify([link.label, link.url])}>
            <StoreLink to={link.url} newTab={link.openInNewTab}>{link.label}</StoreLink>
          </li>)}</ul>
        </div>}
        {(showNewsletter || showContact) && <div className="footer-col-newsletter">
          {showNewsletter && <>
            <h2 className="footer-heading">Join the newsletter</h2>
            <form onSubmit={subscribe} className="footer-newsletter-form">
              <div className="newsletter-input-group">
                <input name="email" type="email" placeholder="Enter your email address" required aria-label="Email address for newsletter" />
                <button type="submit" aria-label="Subscribe to newsletter" disabled={status.busy || isReadOnlyStorefrontPreview}>Join</button>
              </div>
              {status.text && <p role={status.error ? 'alert' : 'status'}>{status.text}</p>}
            </form>
          </>}
          {showContact && <>
            <h2 className="footer-heading tst-footer-contact-heading">Contact</h2>
            <address className="footer-contact-fast">
              {footer.email && <a href={`mailto:${footer.email}`}><i className="fa-regular fa-envelope" aria-hidden="true" />{footer.email}</a>}
              {footer.phone && <a href={`tel:${footer.phone}`}><i className="fa-solid fa-phone" aria-hidden="true" />{footer.phone}</a>}
              {footer.address && <span><i className="fa-solid fa-location-dot" aria-hidden="true" />{footer.address}</span>}
              {settings.whatsapp && <StoreLink to={settings.whatsapp} newTab><i className="fa-brands fa-whatsapp" aria-hidden="true" />Chat on WhatsApp</StoreLink>}
            </address>
          </>}
        </div>}
      </div>
      <div className="footer-bottom-bar"><div className="footer-bottom-inner"><p>{copyright}</p></div></div>
    </div>
  </footer>;
}
