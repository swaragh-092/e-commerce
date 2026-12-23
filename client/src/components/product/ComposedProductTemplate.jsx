import { TemplateBlocks } from '../storefront/TemplateBlocks';
import { findBlock } from '../../utils/storefrontDesign';
import { PRODUCT_LAYOUT_OPTIONS } from '../../utils/designRegistry';
import './productOverview.css';

const overviewTypes = ['product-media', 'product-summary', 'product-purchase'];
const supportedLayouts = new Set(PRODUCT_LAYOUT_OPTIONS.map(({ value }) => value));

function countOverviewBlocks(block) {
  if (block.enabled === false) return 0;
  if (overviewTypes.includes(block.type)) return 1;
  return block.type === 'group'
    ? (block.children || []).reduce((count, child) => count + countOverviewBlocks(child), 0)
    : 0;
}

function findVisibleDetails(blocks) {
  for (const block of blocks) {
    if (block.enabled === false || (block.visibility && block.visibility !== 'all')) continue;
    if (block.type === 'product-details') return block;
    if (block.type === 'group') {
      const details = findVisibleDetails(block.children || []);
      if (details) return details;
    }
  }
}

function arrangeBlocks(blocks, details) {
  // Put the layout in the closest group that contains all three required product blocks.
  const commonGroup = blocks.find((block) => block.type === 'group' && countOverviewBlocks(block) === overviewTypes.length);
  const anchor = commonGroup || blocks.find(countOverviewBlocks);
  const removeSlots = (block) => {
    if (block === details || overviewTypes.includes(block.type)) return [];
    if (block.type !== 'group' || !block.children?.length) return [block];
    const children = block.children.flatMap(removeSlots);
    if (!children.length && !block.props?.title && !block.props?.text && !block.props?.image && !block.props?.anchor) return [];
    return [{ ...block, children }];
  };

  return blocks.flatMap((block) => {
    if (block !== anchor) return removeSlots(block);
    if (commonGroup) return [{ ...block, children: arrangeBlocks(block.children, details) }];
    // This slot exists only in the render tree. The saved template keeps its product blocks.
    return [{ type: 'page-content', id: ':product-overview' }, ...removeSlots(block)];
  });
}

export default function ComposedProductTemplate({ template, document, layout, sticky = true, slots }) {
  const blocks = template.blocks;
  const useOverview = supportedLayouts.has(layout)
    && blocks.reduce((count, block) => count + countOverviewBlocks(block), 0) === overviewTypes.length;
  if (!useOverview) return <TemplateBlocks blocks={blocks} document={document} region="body" slots={slots} />;

  const details = layout === 'sticky-purchase-panel' ? findVisibleDetails(blocks) : null;
  const overview = (
    <div className="product-overview" data-product-layout={layout} data-sticky={sticky}>
      {overviewTypes.map((type) => (
        <div key={type} className={`product-overview__${type.slice('product-'.length)}`}
          data-store-template-block={findBlock(blocks, type, document)?.id} data-store-template-region="body">
          {slots[type]}
        </div>
      ))}
      {details && <div className="product-overview__details">
        <TemplateBlocks blocks={[details]} document={document} region="body" slots={slots} />
      </div>}
    </div>
  );
  return <TemplateBlocks blocks={arrangeBlocks(blocks, details)} document={document} region="body"
    slots={{ ...slots, 'page-content': overview }} />;
}
