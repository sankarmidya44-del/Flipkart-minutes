'use client';

import React, { useState } from 'react';

function buildProductFallbackSvg(label: string): string {
  const safe = label.replace(/[<>&"']/g, '').trim().slice(0, 22) || 'Store Item';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#eff6ff"/><stop offset="100%" stop-color="#fef9c3"/></linearGradient></defs><rect width="240" height="240" rx="24" fill="url(#g)"/><text x="50%" y="44%" dominant-baseline="middle" text-anchor="middle" font-size="48">🛍️</text><text x="50%" y="70%" dominant-baseline="middle" text-anchor="middle" font-family="sans-serif" font-size="13" font-weight="800" fill="#1e293b">${safe}</text></svg>`;
  return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
}

interface ProductImageProps {
  src: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
}

export default function ProductImage({
  src,
  alt,
  className = '',
  loading = 'lazy',
}: ProductImageProps) {
  const [failed, setFailed] = useState(false);

  return (
    <img
      src={failed || !src ? buildProductFallbackSvg(alt) : src}
      alt={alt}
      className={className}
      loading={loading}
      onError={() => {
        if (!failed) setFailed(true);
      }}
    />
  );
}
