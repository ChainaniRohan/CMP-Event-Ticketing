import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { qrService } from '../services/qrService';

interface QRCodeDisplayProps {
  value: string;
  size?: number;
  alt?: string;
}

export function QRCodeDisplay({
  value,
  size = 240,
  alt = 'Event Ticket QR Code',
}: QRCodeDisplayProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setError(null);

    qrService
      .generateQRDataURL(value, size * 2)
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setError('Could not render QR code.');
      });

    return () => {
      active = false;
    };
  }, [value, size]);

  if (error) {
    return (
      <div className="flex h-48 w-48 items-center justify-center rounded-xl border border-rose-200 bg-rose-50 p-4 text-center text-xs text-rose-700">
        {error}
      </div>
    );
  }

  if (!dataUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className="flex items-center justify-center rounded-xl border border-stone-200 bg-white"
      >
        <Loader2 className="h-6 w-6 animate-spin text-burgundy" />
      </div>
    );
  }

  return (
    <div className="inline-block rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
      <img
        src={dataUrl}
        alt={alt}
        width={size}
        height={size}
        className="block h-auto w-full max-w-[220px] rounded-lg sm:max-w-[240px]"
      />
    </div>
  );
}
