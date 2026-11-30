import { Component } from 'react';
import { useCategories } from '../../context/CategoryContext';
import { getMediaUrl } from '../../utils/media';
import { getStorefrontHref } from '../../utils/storefrontDesign';
import { createThemeConfig, themeConfigKey, themeGroup } from './registry';

class ThemeBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function resolveThemeFields(theme, schema, values) {
  return Object.fromEntries(Object.entries(values).map(([name, value]) => {
    const { type, default: defaultValue } = schema[name];
    if (type === 'link') return [name, getStorefrontHref(value) || (value ? getStorefrontHref(defaultValue) : '')];
    if (type !== 'image' || !value) return [name, value];
    if (value.startsWith('asset:')) return [name, theme.asset(value.slice(6)) || (defaultValue.startsWith('asset:') && theme.asset(defaultValue.slice(6))) || ''];
    return [name, getStorefrontHref(value) ? getMediaUrl(value) : ''];
  }));
}

export function getThemeConfig(theme, settings) {
  return createThemeConfig(theme, settings?.[themeGroup]?.[themeConfigKey(theme.id)]);
}

function RenderView({ theme, View, configuration, slots, children, ...props }) {
  const { categories } = useCategories();
  const settings = resolveThemeFields(theme, theme.fields || {}, configuration.settings);
  const catalogue = (categories || []).filter(category => category.slug).map(category => ({
    id: category.id,
    name: category.name,
    slug: category.slug,
    href: `/category/${encodeURIComponent(category.slug)}`,
    image: getMediaUrl(category.image || category.imageUrl),
  }));
  const context = { categories: catalogue, slots };
  const regions = Object.fromEntries(Object.entries(configuration.regions).map(([region, sections]) => [
    region,
    sections.filter(section => section.enabled).map((section, index, visible) => {
      const Section = theme.components.sections?.[section.type];
      if (!Section) return null;
      const sectionSettings = resolveThemeFields(theme, theme.sections[section.type].fields, section.settings);
      const isFirstOfType = visible.findIndex(item => item.type === section.type) === index;
      return (
        <div key={section.id} data-store-template-region={region} data-store-template-block={section.id}>
          <Section {...context} settings={sectionSettings} isFirstOfType={isFirstOfType} />
        </div>
      );
    }),
  ]));
  return <View {...props} {...context} settings={settings} regions={regions}>{children}</View>;
}

export default function ReactThemeView({ theme, View, configuration, fallback, children, ...props }) {
  if (!View) return fallback ?? children;
  return (
    <ThemeBoundary key={theme.id} fallback={fallback ?? children}>
      <RenderView theme={theme} View={View} configuration={configuration} {...props}>
        {children}
      </RenderView>
    </ThemeBoundary>
  );
}
