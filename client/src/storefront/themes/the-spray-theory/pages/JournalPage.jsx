import { useEffect, useState } from 'react';
import { Link, useMatch, useParams, useSearchParams } from 'react-router-dom';
import PageSEO from '../../../../components/common/PageSEO';
import { useFeature, useSettings } from '../../../../hooks/useSettings';
import BlogService from '../../../../services/blogService';
import { getImageText, getMediaUrl, onImageError } from '../../../../utils/media';

function useJournalPosts({ limit, page = 1, category = '', enabled = true }) {
  const [state, setState] = useState(null);
  const query = JSON.stringify([page, category, limit]);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    BlogService.getPublicPosts({ limit, page, categorySlug: category || undefined }).then(({ data, meta }) => {
      if (active) setState({ query, posts: data || [], totalPages: meta?.totalPages || 1 });
    }).catch(() => {
      if (active) setState({ query, posts: [], totalPages: 1, error: 'The journal could not be loaded.' });
    });
    return () => { active = false; };
  }, [category, limit, page, query, enabled]);
  return enabled && state?.query === query ? state : null;
}

function StoryCard({ post, basePath, compact, showDate, showAuthor }) {
  const image = post.featuredImage;
  const date = post.displayDate || post.publishedAt;
  const author = [post.author?.firstName, post.author?.lastName].filter(Boolean).join(' ');
  const url = basePath + '/' + encodeURIComponent(post.slug);
  return <Link className={compact ? 'journal-card' : 'journal-article-card'} to={url}>
    {image?.url && <div className="tst-journal-image">
      <img src={getMediaUrl(image.url)} {...getImageText(image, post.title)} loading="lazy" onError={onImageError()} />
    </div>}
    <div className="journal-card-content">
      {post.categories?.[0]?.name && <span className="journal-category">{post.categories[0].name}</span>}
      <h3>{post.title}</h3>
      {post.summary && <p>{post.summary}</p>}
      {((date && showDate) || (author && showAuthor)) && <p className="article-single-meta">
        {author && showAuthor && <span>{author}</span>}
        {date && showDate && <time dateTime={date}>{new Date(date).toLocaleDateString()}</time>}
      </p>}
    </div>
  </Link>;
}

function StoryGrid({ result, basePath, compact = false }) {
  const { settings } = useSettings();
  if (!result) return <p role="status">Loading stories…</p>;
  if (result.error) return <p role="alert">{result.error}</p>;
  if (!result.posts.length) return <p>No stories are available yet.</p>;
  const blog = settings?.blogPage || {};
  const layout = !compact && ['list', 'masonry'].includes(blog.listLayout) ? ' tst-journal-grid-' + blog.listLayout : '';
  return <div className={`tst-journal-grid${layout}`}>
    {result.posts.map(post => <StoryCard key={post.id} post={post} basePath={basePath} compact={compact}
      showDate={blog.showDate !== false} showAuthor={blog.showAuthor !== false} />)}
  </div>;
}

export function Journal({ settings, isFirstOfType }) {
  const enabled = useFeature('blogs');
  const result = useJournalPosts({ limit: 3, enabled });
  if (!enabled) return null;
  return <section className="journal-section" id={isFirstOfType ? 'fragranceJournal' : undefined}>
    <div className="fluid-container">
      <div className="section-title-row">
        <div>
          <h2 className="section-main-heading">{settings.title}</h2>
          {settings.description && <p className="section-sub-heading">{settings.description}</p>}
        </div>
        <Link to="/blogs" className="view-all-link">View All →</Link>
      </div>
      <StoryGrid result={result} basePath="/blogs" compact />
    </div>
  </section>;
}

function JournalIndex({ basePath }) {
  const [params] = useSearchParams();
  const [categories, setCategories] = useState([]);
  const category = params.get('category') || '';
  const page = Math.max(1, Number.parseInt(params.get('page'), 10) || 1);
  const result = useJournalPosts({ limit: 9, page, category });
  useEffect(() => {
    let active = true;
    BlogService.getPublicCategories().then(({ data }) => {
      if (active) setCategories(data || []);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const link = (slug, pageNumber = 1) => {
    const query = new URLSearchParams();
    if (slug) query.set('category', slug);
    if (pageNumber > 1) query.set('page', String(pageNumber));
    return basePath + (query.size ? '?' + query.toString() : '');
  };
  return <>
    <PageSEO title="Journal" />
    <div className="journal-page-header" data-store-template-region="blog" data-store-template-block="blogPage">
      <div className="fluid-container">
        <div className="journal-page-heading"><h1 className="journal-page-title">Journal</h1></div>
        {categories.length > 0 && <nav className="tst-filters" aria-label="Journal categories">
          <Link to={basePath} className="search-tag-pill" aria-current={!category ? 'page' : undefined}>All stories</Link>
          {categories.map(item => <Link key={item.id} to={link(item.slug)} className="search-tag-pill"
            aria-current={category === item.slug ? 'page' : undefined}>{item.name}</Link>)}
        </nav>}
      </div>
    </div>
    <section className="fluid-container tst-journal-list">
      <StoryGrid result={result} basePath={basePath} />
      {result?.totalPages > 1 && <nav className="tst-filters" aria-label="Journal pages">
        {page > 1 && <Link className="search-tag-pill" to={link(category, page - 1)}>Previous</Link>}
        <span>Page {page} of {result.totalPages}</span>
        {page < result.totalPages && <Link className="search-tag-pill" to={link(category, page + 1)}>Next</Link>}
      </nav>}
    </section>
  </>;
}

export function JournalPage({ children }) {
  const { slug } = useParams();
  const resources = useMatch('/resources');
  return slug ? children : <JournalIndex basePath={resources ? '/resources' : '/blogs'} />;
}
