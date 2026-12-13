import { definePreset } from '@openng/optimus-ui-themes';
import AuraBase from '@openng/optimus-ui-themes/aura/base';
import autocomplete from '@openng/optimus-ui-themes/aura/autocomplete';
import button from '@openng/optimus-ui-themes/aura/button';
import datatable from '@openng/optimus-ui-themes/aura/datatable';
import datepicker from '@openng/optimus-ui-themes/aura/datepicker';
import dialog from '@openng/optimus-ui-themes/aura/dialog';
import drawer from '@openng/optimus-ui-themes/aura/drawer';
import iconfield from '@openng/optimus-ui-themes/aura/iconfield';
import inputtext from '@openng/optimus-ui-themes/aura/inputtext';
import message from '@openng/optimus-ui-themes/aura/message';
import popover from '@openng/optimus-ui-themes/aura/popover';
import select from '@openng/optimus-ui-themes/aura/select';
import selectbutton from '@openng/optimus-ui-themes/aura/selectbutton';
import skeleton from '@openng/optimus-ui-themes/aura/skeleton';
import tabs from '@openng/optimus-ui-themes/aura/tabs';
import tag from '@openng/optimus-ui-themes/aura/tag';
import textarea from '@openng/optimus-ui-themes/aura/textarea';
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
    datatable,
    datepicker,
    dialog,
    drawer,
    iconfield,
    inputtext,
    message,
    popover,
    select,
    selectbutton,
    skeleton,
    tabs,
    tag,
    textarea,
    togglebutton,
    toggleswitch,
  },
};

export const AppPreset = definePreset(Aura, {
  primitive: {
    borderRadius: {
      none: '0',
      xs: '4px',
      sm: '8px',
      md: '12px',
      lg: '16px',
      xl: '24px',
    },
  },
  semantic: {
    content: { borderRadius: '{border.radius.lg}' },
    formField: { borderRadius: '{border.radius.sm}' },
    // Sparked uses Aura's emerald palette. Use the darker stops for AA on light surfaces.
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
    // Holdings tables: roomy rows, a soft header band and a totals bar (UI_SPEC).
    datatable: {
      headerCell: { padding: '0.75rem 1rem' },
      columnTitle: { fontWeight: '600' },
      bodyCell: { padding: '0.75rem 1rem' },
      footerCell: { padding: '0.75rem 1rem' },
      columnFooter: { fontWeight: '600' },
      row: { background: 'light-dark({surface.0}, {surface.900})' },
      colorScheme: {
        light: {
          headerCell: {
            background: '{surface.50}',
            borderColor: '{surface.300}',
            color: '{surface.600}',
          },
          row: { hoverBackground: '{surface.50}' },
          footerCell: { background: '{surface.50}', borderColor: '{surface.300}' },
        },
        dark: {
          headerCell: { background: '{surface.800}', color: '{surface.300}' },
          row: { hoverBackground: '{surface.800}' },
          footerCell: { background: '{surface.800}' },
        },
      },
    },
  },
});
