import CheckRounded from '@mui/icons-material/CheckRounded';
import designs from '../../../../shared/gift-cards/designs.json';
import classic from '../../../../shared/gift-cards/classic.jpg';
import birthday from '../../../../shared/gift-cards/birthday.jpg';
import thanks from '../../../../shared/gift-cards/thanks.jpg';
import celebrate from '../../../../shared/gift-cards/celebrate.jpg';
import styles from './GiftCard.module.css';

const images = { classic, birthday, thanks, celebrate };

export function GiftCardPreview({ design, amount, storeName }) {
  const card = designs[design] || designs.classic;
  return (
    <div className={styles.card} style={{ backgroundColor: card.background, color: card.ink }}
      role="img" aria-label={[storeName, card.name + ' gift card', amount].filter(Boolean).join(', ')}>
      <img key={design} src={images[design] || classic} alt="" />
      <div className={styles.print}>
        <span className={styles.brand}>{storeName}</span>
        <span className={styles.greeting} style={{ fontSize: design === 'celebrate' ? '8.7cqw' : undefined }}>
          {card.greeting}
        </span>
        <strong className={styles.value}>{amount || 'E-Gift Card'}</strong>
      </div>
    </div>
  );
}

export function GiftCardDesigns({ design, onSelect }) {
  return (
    <fieldset className={styles.options + ' ' + styles.designs}>
      <legend>Choose a design</legend>
      <div className={styles.thumbnails}>
        {Object.entries(designs).map(([id, { name }]) => (
          <button key={id} type="button" aria-pressed={design === id} onClick={() => onSelect(id)}>
            <img src={images[id]} alt="" />
            {design === id && <span className={styles.tick}><CheckRounded fontSize="inherit" /></span>}
            {name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
