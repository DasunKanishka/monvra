// Bundled fonts for the local feasibility harness.
import font0 from '../node_modules/@fontsource/inter/files/inter-latin-400-normal.woff';
import font1 from '../node_modules/@fontsource/inter/files/inter-latin-ext-400-normal.woff';
import font2 from '../node_modules/@fontsource/inter/files/inter-cyrillic-400-normal.woff';
import font3 from '../node_modules/@fontsource/inter/files/inter-cyrillic-ext-400-normal.woff';
import font4 from '../node_modules/@fontsource/inter/files/inter-greek-400-normal.woff';
import font5 from '../node_modules/@fontsource/inter/files/inter-vietnamese-400-normal.woff';
import font6 from '../assets/fonts/NotoSansSinhala-Regular.ttf';
import font7 from '../assets/fonts/NotoSansTamil-Regular.ttf';
import font8 from '../node_modules/@fontsource/inter/files/inter-latin-600-normal.woff';

const fonts: Record<string, ArrayBuffer> = {
  'inter-latin-400-normal.woff': font0,
  'inter-latin-ext-400-normal.woff': font1,
  'inter-cyrillic-400-normal.woff': font2,
  'inter-cyrillic-ext-400-normal.woff': font3,
  'inter-greek-400-normal.woff': font4,
  'inter-vietnamese-400-normal.woff': font5,
  'NotoSansSinhala-Regular.ttf': font6,
  'NotoSansTamil-Regular.ttf': font7,
  'inter-latin-600-normal.woff': font8,
};

export function bundledFont(path: string): Buffer | undefined {
  const font = fonts[path.split('/').pop() ?? ''];
  return font ? Buffer.from(font) : undefined;
}
