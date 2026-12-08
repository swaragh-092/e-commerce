import Header from './components/Header';
import Footer, { CareColumn, PolicyColumn } from './components/Footer';
import CampaignHero, { MaterialStory } from './components/CampaignHero';
import CollectionShowcase from './components/CollectionShowcase';
import HomePage from './pages/HomePage';
import CollectionPage, { CategoryHeader } from './pages/CollectionPage';
import ProductPage from './pages/ProductPage';
import './theme.css';

export default {
  editorAreas: { Navigation: 'header', Catalogue: 'collection', 'Product page': 'product', Footer: 'footer' },
  visualSettings: settings => ({
    primaryColor: settings.ink,
    secondaryColor: settings.accent,
    textColor: settings.ink,
    backgroundColor: settings.paper,
  }),
  styles: settings => ({
    '--react-theme-ink': settings.ink,
    '--react-theme-paper': settings.paper,
    '--react-theme-accent': settings.accent,
    '--react-theme-heading-font': settings.typography === 'Sans serif' ? 'system-ui, sans-serif' : 'Georgia, serif',
  }),
  Header,
  Footer,
  ProductPage,
  CategoryHeader,
  pages: { home: HomePage, collection: CollectionPage },
  sections: {
    campaign: CampaignHero,
    collections: CollectionShowcase,
    story: MaterialStory,
    footerNote: CareColumn,
    policies: PolicyColumn,
  },
};
