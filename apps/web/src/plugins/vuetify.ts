import { createVuetify } from "vuetify";

export const vuetify = createVuetify({
  icons: { defaultSet: "mdi" },
  theme: {
    defaultTheme: "dark",
    themes: {
      dark: {
        dark: true,
        colors: {
          background: "#0b1220",
          surface: "#131d31",
          "surface-variant": "#1b2740",
          primary: "#34d399",
          secondary: "#22d3ee",
          success: "#34d399",
          warning: "#fbbf24",
          error: "#f87171",
          info: "#22d3ee",
        },
      },
      light: {
        dark: false,
        colors: {
          background: "#f1f5f9",
          surface: "#ffffff",
          "surface-variant": "#e2e8f0",
          primary: "#059669",
          secondary: "#0891b2",
          success: "#059669",
          warning: "#b45309",
          error: "#dc2626",
          info: "#0891b2",
        },
      },
    },
  },
});
