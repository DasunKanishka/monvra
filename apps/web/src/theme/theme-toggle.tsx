import { Button } from '../components/ui/button';
import { useTheme } from './theme-provider';

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();
  const nextTheme = theme === 'dark' ? 'light' : 'dark';

  return (
    <Button
      variant="outline"
      onClick={() => setTheme(nextTheme)}
      aria-label={
        nextTheme === 'dark' ? 'Switch to dark theme' : 'Switch to light theme'
      }
    >
      {theme === 'dark' ? 'Light theme' : 'Dark theme'}
    </Button>
  );
}
