import { createContext, useContext } from 'react';

export const SeoContext = createContext(null);
export const useStorefrontSeo = () => useContext(SeoContext);
