import { fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import ProductImages from '../../components/product/ProductImages';

it('shows library metadata for the selected photo and updates it in the full-screen viewer', async () => {
  const images = [{ url: '/uploads/product.jpg', alt: 'old-name.jpg', isPrimary: true },
    { url: '/uploads/detail.jpg', alt: 'Older description', media: { alt: 'Dial detail', title: 'A closer look' } }];
  const { container, rerender } = render(<ProductImages images={images} productName="Watch" />);
  const mainImage = () => container.querySelector('img[loading="eager"]');
  expect(mainImage()).toHaveAttribute('alt', 'Watch');
  expect(mainImage()).not.toHaveAttribute('title');
  fireEvent.click(screen.getByRole('img', { name: 'Dial detail' }));
  expect(mainImage()).toHaveAttribute('title', 'A closer look');
  expect(mainImage()).toHaveAttribute('alt', 'Dial detail');

  fireEvent.click(screen.getByRole('button', { name: 'View full product image' }));
  const dialog = within(await screen.findByRole('dialog'));
  expect(dialog.getByRole('img')).toHaveAttribute('title', 'A closer look');
  fireEvent.click(dialog.getByRole('button', { name: 'Next image' }));
  expect(dialog.getByRole('img')).toHaveAttribute('alt', 'Watch');
  expect(dialog.getByRole('img')).not.toHaveAttribute('title');
  fireEvent.click(dialog.getByRole('button', { name: 'Close full image' }));

  rerender(<ProductImages images={images} productName="Watch" selectedVariantId="blue"
    variantMedia={{ url: '/uploads/blue.jpg', alt: 'Blue watch', title: 'Ocean blue' }} />);
  expect(mainImage()).toHaveAttribute('alt', 'Blue watch');
  expect(mainImage()).toHaveAttribute('title', 'Ocean blue');
  fireEvent.error(mainImage());
  expect(mainImage()).toHaveAttribute('alt', 'Watch');
  expect(mainImage()).not.toHaveAttribute('title');
});
