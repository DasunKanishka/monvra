import { useTheme } from '../../theme/theme-provider';

export function BrandLogo() {
  const { theme } = useTheme();
  const src =
    theme === 'dark'
      ? '/brand/monvra-logo-dark.svg'
      : '/brand/monvra-logo-light.svg';

  return (
    <img
      src={src}
      alt="Monvra"
      width={160}
      height={42}
      className="h-10 w-auto min-w-[140px]"
    />
  );
}
