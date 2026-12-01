import QRCode from 'qrcode';

export async function generateQrSvg(url) {
  return QRCode.toString(url, {
    type: 'svg',
    margin: 1,
    color: {
      dark: '#1D1D1F',
      light: '#FFFFFF',
    },
  });
}

export async function downloadQrPng(url, filename) {
  const dataUrl = await QRCode.toDataURL(url, {
    width: 720,
    margin: 2,
    color: {
      dark: '#1D1D1F',
      light: '#FFFFFF',
    },
  });
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function downloadQrSvg(svgMarkup, filename) {
  const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}
