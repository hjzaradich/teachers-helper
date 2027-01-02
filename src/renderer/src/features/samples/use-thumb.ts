import { useEffect, useState } from 'react';
import type { Sample } from '../../../../shared/contract/samples';
import { thumbOf } from './sample-thumb';

/** The thumbnail of a sample, to be shown for as long as the caller is on the page. Null until it is there. */
export function useThumb({ id, type }: Pick<Sample, 'id' | 'type'>): { url: string } | 'failed' | null {
  const [shown, setShown] = useState<{ url: string } | 'failed' | null>(null);

  useEffect(() => {
    let gone = false;
    let url: string | undefined;
    thumbOf({ id, type }).then(
      (jpeg) => {
        if (gone) return;
        url = URL.createObjectURL(new Blob([new Uint8Array(jpeg)], { type: 'image/jpeg' }));
        setShown({ url });
      },
      () => {
        if (!gone) setShown('failed');
      },
    );
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, type]);

  return shown;
}
