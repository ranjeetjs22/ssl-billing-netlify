import React, { useState, useEffect } from 'react';
import { cx } from './ui.js';

const LOGO_SRC = '/brand/ssl-logo.png';
const MARK_SRC = '/brand/ssl-mark.png';
const COMPANY = 'Shree Sanwariya Logistics';

/** The full logo. Its name text is light blue, so it always sits on its own black background. */
export const BrandLogo: React.FC<{ className?: string; decorative?: boolean }> = ({ className, decorative }) => (
  <img src={LOGO_SRC} alt={decorative ? '' : COMPANY} draggable={false}
    className={cx('block h-auto rounded-[6px] bg-black select-none', className)} />
);

/** The green S from the logo, for places too small for the full logo. */
export const BrandMark: React.FC<{ className?: string; decorative?: boolean }> = ({ className, decorative }) => (
  <img src={MARK_SRC} alt={decorative ? '' : COMPANY} draggable={false}
    className={cx('block shrink-0 rounded-[6px] bg-black select-none', className)} />
);

/** The logo uploaded in Settings, falling back to the built-in one. */
export const SslLogo: React.FC<{ className?: string; customLogoUrl?: string }> = ({
  className = 'h-10 w-auto',
  customLogoUrl,
}) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [customLogoUrl]);

  const src = customLogoUrl && customLogoUrl.trim() !== '' && !hasError ? customLogoUrl : LOGO_SRC;
  return (
    <img src={src} alt={COMPANY} className={cx(className, 'object-contain rounded-sm')}
      onError={() => setHasError(true)} />
  );
};
