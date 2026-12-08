import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import LiveStorefrontPreview from '../../../components/admin/settings/LiveStorefrontPreview';

describe('real storefront inspector', () => {
  it('stores simultaneous draft previews under separate keys', () => {
    const { unmount } = render(<>
      <LiveStorefrontPreview settings={{ theme: { primaryColor: '#112233' } }} />
      <LiveStorefrontPreview settings={{ theme: { primaryColor: '#445566' } }} />
    </>);
    const keys = screen.getAllByTitle('Storefront design preview').map((frame) =>
      `storePreviewTheme:${new URL(frame.src).searchParams.get('previewSession')}`);
    expect(new Set(keys).size).toBe(2);
    expect(keys.map((key) => JSON.parse(window.localStorage.getItem(key)).theme.primaryColor)).toEqual(['#112233', '#445566']);
    unmount();
    expect(keys.every((key) => window.localStorage.getItem(key) === null)).toBe(true);
  });
  it('keeps a tablet viewport and passes a nested layout block to the editor', () => {
    const onSelectTemplateBlock = vi.fn();
    render(<LiveStorefrontPreview device="tablet" onSelectTemplateBlock={onSelectTemplateBlock} />);
    const iframe = screen.getByTitle('Storefront design preview');
    expect(iframe.style.width).toBe('768px');
    const doc = document.implementation.createHTMLDocument('Storefront');
    Object.defineProperty(doc, 'defaultView', { value: window });
    Object.defineProperty(iframe, 'contentDocument', { value: doc });
    doc.body.innerHTML = '<section data-store-template-block="group" data-store-template-region="body"><div data-store-template-block="link" data-store-template-region="body"><a href="/products">Shop</a></div></section>';
    fireEvent.load(iframe);
    expect(fireEvent.click(doc.querySelector('a'))).toBe(false);
    expect(onSelectTemplateBlock).toHaveBeenCalledWith('body', ['link', 'group']);

    doc.querySelector('section').setAttribute('data-store-template-part', 'support');
    fireEvent.click(doc.querySelector('a'));
    expect(onSelectTemplateBlock).toHaveBeenLastCalledWith('body', ['link'], 'support');
  });
  it('highlights only the owning nested block, restores highlight after DOM replacement, and runs its action', async () => {
    const onSelectBlock = vi.fn();
    const onClick = vi.fn();
    render(<LiveStorefrontPreview selectedSectionId="hero" selectedBlockId="heading" onSelectBlock={onSelectBlock}
      inspectorActions={[{ label: 'Duplicate block', onClick }]} />);
    const iframe = screen.getByTitle('Storefront design preview');
    const doc = document.implementation.createHTMLDocument('Storefront');
    Object.defineProperty(doc, 'defaultView', { value: window });
    Object.defineProperty(iframe, 'contentDocument', { value: doc });
    doc.body.innerHTML = '<section data-store-section="other"><span data-store-owner="other" data-store-block="heading">Other</span></section><section data-store-section="hero"><div data-store-owner="hero" data-store-block="group"><span data-store-owner="hero" data-store-block="heading">Target</span></div></section>';
    fireEvent.load(iframe);
    expect(doc.querySelectorAll('[data-designer-selected]')).toHaveLength(1);
    expect(doc.querySelector('[data-designer-selected]').textContent).toBe('Target');
    fireEvent.click(doc.querySelector('[data-designer-actions] button'));
    expect(onClick).toHaveBeenCalledOnce();
    expect(onSelectBlock).not.toHaveBeenCalled();
    const target = doc.querySelector('[data-designer-selected]');
    const replacement = target.cloneNode(true);
    replacement.removeAttribute('data-designer-selected');
    target.replaceWith(replacement);
    await waitFor(() => expect(replacement).toHaveAttribute('data-designer-selected'));
    fireEvent.click(replacement);
    expect(onSelectBlock).toHaveBeenCalledWith('hero', 'heading');
  });
  it('selects real sections and components without following their links', () => {
    const onSelectSection = vi.fn();
    const onSelectComponent = vi.fn();
    const { unmount } = render(<LiveStorefrontPreview settings={{ theme: {} }} selectedSectionId="hero" onSelectSection={onSelectSection} onSelectComponent={onSelectComponent} />);
    const iframe = screen.getByTitle('Storefront design preview');
    const doc = document.implementation.createHTMLDocument('Storefront');
    Object.defineProperty(doc, 'defaultView', { value: window });
    Object.defineProperty(iframe, 'contentDocument', { value: doc });
    doc.body.innerHTML = '<header data-store-component="headerLayout"><a href="/products">Shop</a></header><section data-store-section="hero"><button>Hero</button></section>';
    const section = doc.querySelector('section');
    section.scrollIntoView = vi.fn();
    fireEvent.load(iframe);
    expect(section.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', behavior: 'smooth' });
    expect(fireEvent.click(doc.querySelector('a'))).toBe(false);
    expect(onSelectComponent).toHaveBeenCalledWith('headerLayout');
    fireEvent.click(doc.querySelector('button'));
    expect(onSelectSection).toHaveBeenCalledWith('hero');
    unmount();
    fireEvent.click(doc.querySelector('button'));
    expect(onSelectSection).toHaveBeenCalledTimes(1);
  });

  it('leaves normal preview interactions untouched when inspection is off', () => {
    render(<LiveStorefrontPreview settings={{ theme: {} }} />);
    const iframe = screen.getByTitle('Storefront design preview');
    const doc = document.implementation.createHTMLDocument('Storefront');
    Object.defineProperty(doc, 'defaultView', { value: window });
    Object.defineProperty(iframe, 'contentDocument', { value: doc });
    doc.body.innerHTML = '<section data-store-section="hero"><button>Hero</button></section>';
    fireEvent.load(iframe);
    expect(fireEvent.click(doc.querySelector('button'))).toBe(true);
    expect(doc.querySelector('style')).toBeNull();
  });
});
