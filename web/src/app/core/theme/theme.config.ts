import { provideOptimus } from '@openng/optimus-ui/config';
import { AppPreset } from './preset';

export const provideOptimusTheme = () =>
  provideOptimus({
    theme: {
      preset: AppPreset,
      options: {
        darkModeSelector: '.app-dark',
        cssLayer: { name: 'optimus', order: 'theme, base, optimus, components, utilities' },
      },
    },
  });
