import Header from './components/Header';
import Footer from './components/Footer';
import ContentPageBanner from './components/ContentPageBanner';
import { Families, Hero, Houses, QuizBanner } from './components/ReferenceLayout';
import { Journal, JournalPage } from './pages/JournalPage';
import HomePage, { Bottles, Decants } from './pages/HomePage';
import CollectionPage from './pages/CollectionPage';
import ProductPage from './pages/ProductPage';
import './theme.css';
import './integration.css';

export default {
  editorAreas: { Branding: 'header', Catalogue: 'collection', 'Contact links': 'footer' },
  visualSettings: ({ paper, ink }) => ({
    primaryColor: ink,
    secondaryColor: '#a6865b',
    textColor: ink,
    backgroundColor: paper,
    surfaceColor: '#ffffff',
  }),
  styles: ({ paper, ink }) => ({
    '--spray-paper': paper,
    '--spray-ink': ink,
  }),
  Header,
  Footer,
  ContentPageBanner,
  shellSettings: true,
  categoryMenu: true,
  headerActionsOrder: ['search', 'account', 'wishlist', 'cart'],
  journalSettings: true,
  ProductPage,
  pages: { home: HomePage, collection: CollectionPage, blog: JournalPage },
  sections: { hero: Hero, families: Families, decants: Decants, quiz: QuizBanner, bottles: Bottles, journal: Journal, houses: Houses },
};
