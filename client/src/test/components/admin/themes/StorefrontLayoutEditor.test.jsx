import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import StorefrontLayoutEditor from '../../../../components/admin/themes/designer/StorefrontLayoutEditor';
import { getDesignedMenu } from '../../../../utils/storefrontDesign';
import orbi from '../../../../../../server/src/modules/theme/builtin/orbi-seeds.theme.json';

const header = design => design.parts['seed-header'].blocks.find(block => block.type === 'native-header');

describe('Orbi catalogue menu settings', () => {
  it('edits and resets the desktop dropdown on the selected navigation link', () => {
    const onChange = vi.fn();
    const editor = value => <StorefrontLayoutEditor value={value} onChange={onChange}
      selection={{ area: 'header', blockIds: ['products', 'navigation'] }} />;
    const { rerender } = render(editor(orbi.storefrontDesign));
    const select = (name, option) => {
      fireEvent.mouseDown(screen.getByRole('combobox', { name }));
      fireEvent.click(screen.getByRole('option', { name: option }));
      const [design] = onChange.mock.lastCall;
      rerender(editor(design));
      return getDesignedMenu(header(design).children, []).find(item => item.id === 'products');
    };
    expect(screen.getByText('Desktop dropdown')).toBeVisible();
    expect(select('Maximum columns', '3')).toMatchObject({ menuColumns: 3, menuItemLimit: 6 });
    expect(select('Subcategories per group', 'All')).toMatchObject({ menuColumns: 3, menuItemLimit: null });
    expect(select('Maximum columns', 'Default (5)')).toMatchObject({ menuColumns: 5, menuItemLimit: null });
    expect(select('Subcategories per group', 'Default (6)')).toMatchObject({ menuColumns: 5, menuItemLimit: 6 });
    select('Menu item source', 'Link');
    expect(screen.queryByText('Desktop dropdown')).toBeNull();
  });

  it('hides the desktop dropdown controls for plain links and standard headers', () => {
    const design = structuredClone(orbi.storefrontDesign);
    const editor = id => <StorefrontLayoutEditor value={design} onChange={vi.fn()}
      selection={{ area: 'header', blockIds: [id, 'navigation'] }} />;
    const { rerender } = render(editor('about'));
    expect(screen.getByRole('combobox', { name: 'Menu item source' })).toBeVisible();
    expect(screen.queryByText('Desktop dropdown')).toBeNull();
    header(design).props.headerLayout = 'standard';
    rerender(editor('products'));
    expect(screen.getByRole('combobox', { name: 'Menu item source' })).toHaveTextContent('Catalogue categories');
    expect(screen.queryByText('Desktop dropdown')).toBeNull();
  });
});
