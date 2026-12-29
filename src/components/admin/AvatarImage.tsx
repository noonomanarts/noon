'use client';

import { useState } from 'react';
import Image, { type ImageProps } from 'next/image';

/** Profile photo that falls back to the person's initial when the file is missing. */
export default function AvatarImage({
  name,
  src,
  className = '',
  ...props
}: Omit<ImageProps, 'alt' | 'onError'> & { name: string }) {
  const [failedSrc, setFailedSrc] = useState<ImageProps['src'] | null>(null);

  if (failedSrc === src) {
    return (
      <span
        role="img"
        aria-label={name}
        style={props.fill ? undefined : { width: props.width, height: props.height }}
        className={`flex shrink-0 items-center justify-center bg-zinc-200 text-sm font-semibold text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200 ${props.fill ? 'size-full' : className}`}
      >
        {(name.trim().charAt(0) || '?').toUpperCase()}
      </span>
    );
  }

  return <Image {...props} src={src} alt={name} className={className} onError={() => setFailedSrc(src)} />;
}
