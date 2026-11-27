import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ThemeApplyDialog from '../../components/admin/themes/ThemeApplyDialog';

vi.mock('../../services/themeService', () => ({
  default: {
    previewTheme: vi.fn().mockResolvedValue({ changes: [] }),
  },
}));

describe('ThemeApplyDialog', () => {
  const packageData = {
    schemaVersion: 3,
    meta: { name: 'B2B Catalog' },
    layout: { homepageSections: [{ id: 'hero', type: 'hero-carousel' }] },
  };

  it.each([true, false])('can switch an older layout or keep the current layout (%s)', async (switchLayout) => {
    const onConfirm = vi.fn();
    render(<ThemeApplyDialog open packageData={packageData} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: 'Customize what to include' }));
    const layout = screen.getByRole('checkbox', { name: 'Switch to this template’s storefront layout' });
    expect(layout).toBeChecked();
    if (!switchLayout) fireEvent.click(layout);
    const action = screen.getByRole('button', { name: 'Open in Store Designer' });
    await waitFor(() => expect(action).toBeEnabled());
    fireEvent.click(action);
    const scopes = [...(switchLayout ? ['storefrontDesign'] : []), 'homepageSections'];
    expect(onConfirm).toHaveBeenCalledWith(packageData, scopes, false);
  });
});
