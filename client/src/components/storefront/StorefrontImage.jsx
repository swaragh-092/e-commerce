import { createContext, forwardRef, useContext, useMemo } from 'react';
import { getMediaUrl } from '../../utils/media';

const ImageTextContext = createContext(new Map());

// Templates can pass an optimized URL, an icon, or a category banner through
// several components. Index the original upload once, independently of size.
const imageKey = (url) => getMediaUrl(url).split(/[?#]/, 1)[0];

export function StorefrontImages({ imageText, categories, children }) {
  const index = useMemo(() => {
    const entries = new Map();
    function add(url, text) {
      if (typeof url === 'string' && url && text) entries.set(imageKey(url), text);
    }
    function addCategory(category) {
      add(category.image, category.imageMedia);
      add(category.icon, category.iconMedia);
      add(category.bannerImage, category.bannerMedia);
      category.children?.forEach(addCategory);
    }
    Object.entries(imageText || {}).forEach(([url, text]) => add(url, text));
    categories?.forEach(addCategory);
    return entries;
  }, [imageText, categories]);
  return <ImageTextContext.Provider value={index}>{children}</ImageTextContext.Provider>;
}

export function useImageTextIndex() {
  const index = useContext(ImageTextContext);
  return (src) => typeof src === 'string' && src ? index.get(imageKey(src)) : undefined;
}

const StorefrontImage = forwardRef(function StorefrontImage({ src, alt = '', title, ...props }, ref) {
  const imageText = useImageTextIndex();
  const text = imageText(src);
  return <img ref={ref} src={src} alt={text?.alt || alt} title={text?.title || title} {...props} />;
});

export default StorefrontImage;
