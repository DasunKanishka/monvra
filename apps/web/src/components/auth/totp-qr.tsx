import { useEffect, useState } from 'react';
import QRCode from 'qrcode';

type TotpQrProps = {
  uri: string;
};

export function TotpQr({ uri }: TotpQrProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void QRCode.toDataURL(uri, { margin: 1, width: 192 }).then((url) => {
      if (!cancelled) {
        setDataUrl(url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [uri]);

  if (!dataUrl) {
    return <p className="text-sm text-muted">Preparing local QR code</p>;
  }

  return (
    <img
      alt="Authenticator QR code"
      className="h-48 w-48 border border-line bg-surface"
      height={192}
      src={dataUrl}
      width={192}
    />
  );
}
