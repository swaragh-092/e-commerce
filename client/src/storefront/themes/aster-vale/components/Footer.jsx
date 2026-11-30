export default function Footer({ settings, regions }) {
  return (
    <footer id="footer" className="av-footer">
      <div className="av-footer-columns">
        <div className="av-footer-brand"><strong>{settings.brand}</strong><p>Independent watch design.</p></div>
        {regions.footer}
      </div>
    </footer>
  );
}

export function CareColumn({ settings }) {
  return <section><h2>{settings.title}</h2><p>{settings.text}</p></section>;
}

export function PolicyColumn({ settings, slots }) {
  return slots.policies(settings.title);
}
