import StorefrontImage from '../../../../components/storefront/StorefrontImage';
import { Link } from 'react-router-dom';

export default function CampaignHero({ settings, isFirstOfType }) {
  const Heading = isFirstOfType ? 'h1' : 'h2';
  const action = <>{settings.label} <span aria-hidden="true">↗</span></>;
  return (
    <section className="av-campaign">
      <div className="av-campaign-copy">
        {settings.kicker && <p className="av-eyebrow">{settings.kicker}</p>}
        <Heading>{settings.title}</Heading>
        {settings.text && <p>{settings.text}</p>}
        {settings.link && settings.label && (settings.link.startsWith('/')
          ? <Link className="av-button" to={settings.link}>{action}</Link>
          : <a className="av-button" href={settings.link}>{action}</a>)}
      </div>
      {settings.image && <StorefrontImage className="av-campaign-image" src={settings.image} alt="" fetchpriority="high" />}
    </section>
  );
}

export function MaterialStory({ settings, isFirstOfType }) {
  return (
    <section className="av-story" id={isFirstOfType ? 'materials' : undefined}>
      {settings.image && <StorefrontImage src={settings.image} alt="" loading="lazy" />}
      <div><h2>{settings.title}</h2><p>{settings.text}</p></div>
    </section>
  );
}
