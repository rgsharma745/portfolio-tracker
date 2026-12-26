import { definePreset } from '@openng/optimus-ui-themes';
import AuraBase from '@openng/optimus-ui-themes/aura/base';
import autocomplete from '@openng/optimus-ui-themes/aura/autocomplete';
import button from '@openng/optimus-ui-themes/aura/button';
import checkbox from '@openng/optimus-ui-themes/aura/checkbox';
import datatable from '@openng/optimus-ui-themes/aura/datatable';
import datepicker from '@openng/optimus-ui-themes/aura/datepicker';
import dialog from '@openng/optimus-ui-themes/aura/dialog';
import drawer from '@openng/optimus-ui-themes/aura/drawer';
import fileupload from '@openng/optimus-ui-themes/aura/fileupload';
import iconfield from '@openng/optimus-ui-themes/aura/iconfield';
import inputtext from '@openng/optimus-ui-themes/aura/inputtext';
import message from '@openng/optimus-ui-themes/aura/message';
import paginator from '@openng/optimus-ui-themes/aura/paginator';
import popover from '@openng/optimus-ui-themes/aura/popover';
import select from '@openng/optimus-ui-themes/aura/select';
import selectbutton from '@openng/optimus-ui-themes/aura/selectbutton';
import skeleton from '@openng/optimus-ui-themes/aura/skeleton';
import tabs from '@openng/optimus-ui-themes/aura/tabs';
import tag from '@openng/optimus-ui-themes/aura/tag';
import textarea from '@openng/optimus-ui-themes/aura/textarea';
import toast from '@openng/optimus-ui-themes/aura/toast';
import togglebutton from '@openng/optimus-ui-themes/aura/togglebutton';
import toggleswitch from '@openng/optimus-ui-themes/aura/toggleswitch';

/**
 * Aura with only the components this app uses. The full `@openng/optimus-ui-themes/aura` carries
 * tokens for 90+ components (~130 kB, all in the first download). Using a Optimus UI component
 * that is not listed here leaves it unstyled: add its tokens below.
 */
const Aura = {
  ...AuraBase,
  components: {
    autocomplete,
    button,
    checkbox,
    datatable,
    datepicker,
    dialog,
    drawer,
    fileupload,
    iconfield,
    inputtext,
    message,
    paginator,
    popover,
    select,
    selectbutton,
    skeleton,
    tabs,
    tag,
    textarea,
    toast,
    togglebutton,
    toggleswitch,
  },
};

export const AppPreset = definePreset(Aura, {
  primitive: {
    borderRadius: {
      none: '0',
      xs: '0.25rem',
      sm: '0.5rem',
      md: '0.75rem',
      lg: '1rem',
      xl: '1.5rem',
    },
  },
  semantic: {
    content: { borderRadius: '{border.radius.lg}' },
    // Small controls and tags follow the app's label size, which has a floor on desktop.
    formField: { borderRadius: '{border.radius.sm}', sm: { fontSize: 'var(--app-size-label)' } },
    // ThemeService selects the primary palette. Use the darker stops for AA on light surfaces.
    colorScheme: {
      light: {
        primary: {
          color: '{primary.700}',
          hoverColor: '{primary.800}',
          activeColor: '{primary.900}',
        },
      },
    },
  },
  components: {
    button: {
      text: {
        danger: { color: 'var(--app-down)' },
      },
      // Aura's red 500 under white text is 3.8:1; red 600 is 4.8:1.
      colorScheme: {
        light: {
          root: {
            danger: {
              background: '{red.600}',
              hoverBackground: '{red.700}',
              activeBackground: '{red.800}',
              borderColor: '{red.600}',
              hoverBorderColor: '{red.700}',
              activeBorderColor: '{red.800}',
            },
          },
        },
      },
    },
    tag: { root: { fontSize: 'var(--app-size-label)' } },
    toast: {
      closeButton: { width: '2.75rem', height: '2.75rem' },
      colorScheme: {
        light: {
          success: {
            color: 'var(--app-up)',
            background: 'color-mix(in srgb, var(--app-up) 7%, var(--app-bg))',
          },
        },
        dark: {
          success: {
            color: 'var(--app-up)',
            background: 'color-mix(in srgb, var(--app-up) 14%, var(--app-bg))',
          },
        },
      },
    },
    // Aura's error text (red 600 / 500) is 4.4:1 and 4:1 on its tinted background;
    // its light warning text (yellow 600) is 2.8:1.
    message: {
      colorScheme: {
        light: { error: { color: '{red.700}' }, warn: { color: '{yellow.800}' } },
        dark: { error: { color: '{red.400}' }, info: { color: '{blue.400}' } },
      },
    },
    dialog: { root: { borderRadius: '{border.radius.lg}' } },
    // Unselected segments of a select button (1M/6M/…, India/US): Aura's surface 500 is
    // 3.4:1 on its surface 100 track; 600 meets AA.
    togglebutton: {
      root: { color: 'light-dark({surface.600}, {surface.400})' },
      icon: { color: 'light-dark({surface.600}, {surface.400})' },
    },
    // Tabs sit on the page background with no panel padding, so the content lines up with
    // the cards above; inactive tabs use surface 600 (Aura's muted 500 fails AA on white).
    tabs: {
      tablist: { background: 'transparent' },
      tab: { color: 'light-dark({surface.600}, {surface.400})' },
      tabpanel: { background: 'transparent', padding: '0' },
    },
  },
});
